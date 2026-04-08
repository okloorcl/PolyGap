const express = require('express');
const path = require('path');
const { fetchActiveMarkets, fetchMarketBySlug, searchMarkets } = require('./src/polymarket');
const { analyzeMarket } = require('./src/analyzer');
const { generateEdgeCases } = require('./src/edgeCases');
const { isConfigured, llmStream, parseResponse } = require('./src/claudeClient');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '2mb' }));

// --- API Routes ---

app.get('/api/markets', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;
    const tag = req.query.tag || undefined;
    const markets = await fetchActiveMarkets({ limit, offset, tag });
    res.json({ markets, count: markets.length });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch markets' });
  }
});

app.get('/api/search', async (req, res) => {
  try {
    const query = req.query.q;
    if (!query) return res.status(400).json({ error: 'Missing q' });
    const markets = await searchMarkets(query);
    res.json({ markets, count: markets.length });
  } catch (err) {
    res.status(500).json({ error: 'Search failed' });
  }
});

app.get('/api/markets/:slug', async (req, res) => {
  try {
    const market = await fetchMarketBySlug(req.params.slug);
    if (!market) return res.status(404).json({ error: 'Market not found' });
    const analysis = analyzeMarket(market);
    const edgeCases = generateEdgeCases(market, analysis);
    res.json({ market, analysis, edgeCases });
  } catch (err) {
    res.status(500).json({ error: 'Analysis failed' });
  }
});

app.post('/api/analyze', async (req, res) => {
  try {
    const market = req.body;
    if (!market?.question) return res.status(400).json({ error: 'Market data required' });
    const analysis = analyzeMarket(market);
    const edgeCases = generateEdgeCases(market, analysis);
    res.json({ analysis, edgeCases });
  } catch (err) {
    res.status(500).json({ error: 'Analysis failed' });
  }
});

// ─── SSE Streaming Deep Analysis ───

app.post('/api/analyze-stream', async (req, res) => {
  const market = req.body;
  if (!market?.question) return res.status(400).json({ error: 'Market data required' });

  const lang = market._lang || 'zh-TW';

  // Set SSE headers
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const sse = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  sse('start', { message: 'Connected' });

  await llmStream(market, lang, {
    onToken(token, fullText) {
      sse('token', { token, length: fullText.length });
    },
    onDone(fullText) {
      console.log(`[LLM Stream] Done, ${fullText.length} chars`);
      const parsed = parseResponse(fullText);
      if (parsed) {
        sse('result', { analysis: parsed, edgeCases: parsed.edgeCases || [], analysisSource: 'llm' });
      } else {
        sse('raw', { text: fullText });
      }
      sse('done', { status: 'complete' });
      res.end();
    },
    onError(err) {
      console.error('[LLM Stream] Error:', err);
      sse('error', { message: err });
      res.end();
    },
  });
});

// Keep old non-streaming endpoint as fallback
app.post('/api/analyze-deep', async (req, res) => {
  try {
    const market = req.body;
    if (!market?.question) return res.status(400).json({ error: 'Market data required' });
    const { analyzeMarketDeep } = require('./src/analyzer');
    const lang = market._lang || 'zh-TW';
    const result = await analyzeMarketDeep(market, lang);
    res.json({
      analysis: result.analysis,
      edgeCases: result.edgeCases,
      analysisSource: result.analysisSource,
      hasApiKey: isConfigured(),
    });
  } catch (err) {
    res.status(500).json({ error: 'Deep analysis failed: ' + err.message });
  }
});

app.get('/api/status', (req, res) => {
  res.json({ llmAvailable: isConfigured(), apiKeySet: isConfigured() });
});

app.listen(PORT, () => {
  const llmStatus = isConfigured() ? 'ENABLED (LLM API)' : 'DISABLED (rule-based only)';
  console.log(`\n  PM Sentinel running at http://localhost:${PORT}`);
  console.log(`  Deep analysis: ${llmStatus}\n`);
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} in use, trying ${PORT + 1}...`);
    app.listen(PORT + 1, () => {
      console.log(`\n  PM Sentinel running at http://localhost:${PORT + 1}\n`);
    });
  } else throw err;
});
