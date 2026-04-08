const fetch = require('node-fetch');

function getConfig() {
  const apiKey = process.env.ANTHROPIC_AUTH_TOKEN || process.env.CLAUDE_API_KEY;
  const baseUrl = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
  const model = process.env.ANTHROPIC_MODEL || process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514';
  return { apiKey, baseUrl, model };
}

function isConfigured() {
  return !!getConfig().apiKey;
}

// ─── Language instructions ───
const LANG_INSTRUCTIONS = {
  'zh-TW': '請用繁體中文撰寫所有分析內容（ruleName、detail、description、summary 欄位都用繁體中文）。',
  'zh-CN': '请用简体中文撰写所有分析内容（ruleName、detail、description、summary 栏位都用简体中文）。',
  'en': 'Write all analysis content in English (ruleName, detail, description, summary fields in English).',
};

function buildPrompt(market, lang = 'zh-TW') {
  const langInstruction = LANG_INSTRUCTIONS[lang] || LANG_INSTRUCTIONS['zh-TW'];
  return `You are an expert analyst of prediction markets. Your job is to deeply dissect a market's resolution criteria, find every semantic gap, explain them with vivid metaphors, and exhaustively list ALL possible black swan scenarios.

**IMPORTANT: ${langInstruction}**

## Market Data

**Title (Question):** ${market.question}

**Description (Resolution Criteria):**
${market.description || '(No description provided)'}

**Category:** ${market.category || 'Unknown'}

## Your Task (3 parts)

### Part 1: Resolution Breakdown (结算细则拆解)
Read the description carefully and explain in plain language:
- What EXACTLY does the market consider a "Yes"? Break down every condition.
- What are the explicit exclusions? What is left ambiguous?
- Who is the resolution authority / source? What happens if they fail?
- What would a normal person ASSUME this market means vs what it ACTUALLY means?

### Part 2: Semantic Gaps with Metaphors (语义缝隙 + 比喻)
Find ALL definitional gaps across these dimensions. For each gap, provide a vivid metaphor/analogy that makes the gap instantly understandable:

- **Who (主语偏差):** Title names a country/organization, but criteria specify a government body, officials, or exclude non-state actors? Proxy forces, mercenaries, AI-driven attacks, NGOs, shell companies?
- **What (动作偏差):** Title implies a broad action, but criteria narrow it to a specific method? Cyber warfare, economic sanctions, verbal declarations, unilateral actions, proxy wars, AI-generated events?
- **When (时间偏差):** Timezones? "Agreement reached" vs "takes effect"? Minimum duration? Temporary vs permanent? Announcement vs implementation?
- **Where (空间偏差):** Territorial waters, airspace, embassies, military bases abroad, underground facilities, space, cyberspace, metaverse?
- **Pattern (漏洞模式):**
  - Authority Deadlock (权威死锁): Single source dependency.
  - Identity Paradox (特修斯之船): Person/org identity shift.
  - Consensus Ambiguity (薛定谔的共识): Undefined "credible" sources.
  - Any NEW patterns you discover specific to this market.

### Part 3: Exhaustive Black Swan Scenarios (穷举黑天鹅)
Generate ALL possible "What if... but..." edge cases you can think of. Be creative, exhaustive, and specific to THIS market. Think like a lawyer and a gambler combined. Include:
- Yes_bias: Intuitive outcome matches title but literal criteria exclude it.
- No_bias: Violates title's spirit but technically satisfies criteria.
- Wild_card: Completely unexpected scenario nobody saw coming.

Aim for at least 6-10 edge cases. More is better.

## Output Format

Respond with ONLY a JSON object (no markdown, no code fences):

{
  "resolutionBreakdown": {
    "whatCounts": "plain language explanation of what qualifies as Yes",
    "whatExcluded": "what is explicitly excluded",
    "whatAmbiguous": "what is left unclear or undefined",
    "resolutionAuthority": "who/what determines the outcome and what happens if they fail",
    "gapBetweenAssumptionAndReality": "what normal people think vs what the rules actually say"
  },
  "gaps": [
    {
      "dimension": "Who|What|When|Where|Pattern",
      "ruleName": "short name for this gap",
      "severity": "critical|high|medium|low",
      "detail": "specific explanation for THIS market",
      "metaphor": "a vivid analogy/metaphor that makes this gap instantly understandable"
    }
  ],
  "edgeCases": [
    {
      "category": "authority|identity|consensus|actor|method|time|duration|geography|legal|technical|political|economic|other",
      "type": "Yes_bias|No_bias|Wild_card",
      "title": "short catchy name for this scenario",
      "description": "detailed What if... scenario specific to this market",
      "plausibility": "high|medium|low|extremely unlikely but possible",
      "relatedGap": "name of the related gap"
    }
  ],
  "resolutionSource": "extracted resolution source or null",
  "riskScore": 0-100,
  "summary": "2-3 sentence overall assessment of this market's vulnerability"
}`;
}

// ─── Streaming LLM call → yields SSE chunks ───

/**
 * Stream LLM response. Calls onToken(text) for each text chunk,
 * then onDone(fullText) when complete, or onError(err).
 */
async function llmStream(market, lang, { onToken, onDone, onError }) {
  const { apiKey, baseUrl, model } = getConfig();
  if (!apiKey) { onError('No API key configured'); return; }

  const endpoint = `${baseUrl.replace(/\/+$/, '')}/v1/messages`;
  const prompt = buildPrompt(market, lang);

  console.log(`[LLM Stream] ${model} @ ${baseUrl} (lang=${lang})`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180000);

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        stream: true,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`API ${resp.status}: ${text.substring(0, 300)}`);
    }

    // Read SSE stream
    let fullText = '';
    const body = resp.body;
    let buffer = '';

    body.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep incomplete line

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6).trim();
        if (data === '[DONE]') { onDone(fullText); return; }

        try {
          const parsed = JSON.parse(data);
          // Anthropic stream: content_block_delta with delta.type="text_delta"
          if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
            fullText += parsed.delta.text;
            onToken(parsed.delta.text, fullText);
          }
          // Some providers use message_delta or message_stop
          if (parsed.type === 'message_stop') {
            onDone(fullText);
          }
        } catch {}
      }
    });

    body.on('end', () => {
      clearTimeout(timeout);
      if (fullText) onDone(fullText);
      else onError('Empty response from LLM');
    });

    body.on('error', (err) => {
      clearTimeout(timeout);
      onError(err.message);
    });

  } catch (err) {
    clearTimeout(timeout);
    if (err.name === 'AbortError') onError('Request timed out (180s)');
    else onError(err.message);
  }
}

// ─── Parse final response ───

function parseResponse(text) {
  let jsonStr = text.trim();
  if (jsonStr.startsWith('```')) {
    jsonStr = jsonStr.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');
  }

  try {
    const parsed = JSON.parse(jsonStr);

    const gaps = (parsed.gaps || []).map(g => ({
      dimension: g.dimension || 'What',
      ruleName: g.ruleName || 'Unknown Gap',
      severity: ['critical', 'high', 'medium', 'low'].includes(g.severity) ? g.severity : 'medium',
      detail: g.detail || '',
      metaphor: g.metaphor || '',
    }));

    const validTypes = ['Yes_bias', 'No_bias', 'Wild_card'];
    const edgeCases = (parsed.edgeCases || []).map(ec => ({
      category: ec.category || 'other',
      type: validTypes.includes(ec.type) ? ec.type : 'Wild_card',
      title: ec.title || '',
      description: ec.description || '',
      plausibility: ec.plausibility || 'medium',
      relatedGap: ec.relatedGap || '',
    }));

    const riskScore = Math.min(100, Math.max(0, parseInt(parsed.riskScore) || 0));
    let riskLevel;
    if (riskScore >= 60) riskLevel = 'critical';
    else if (riskScore >= 35) riskLevel = 'high';
    else if (riskScore >= 15) riskLevel = 'medium';
    else riskLevel = 'low';

    return {
      gaps,
      edgeCases,
      resolutionBreakdown: parsed.resolutionBreakdown || null,
      resolutionSource: parsed.resolutionSource || null,
      riskScore,
      riskLevel,
      summary: parsed.summary || '',
      gapCount: gaps.length,
      criticalCount: gaps.filter(g => g.severity === 'critical').length,
      highCount: gaps.filter(g => g.severity === 'high').length,
      mediumCount: gaps.filter(g => g.severity === 'medium').length,
      dimensions: [...new Set(gaps.map(g => g.dimension))],
      source: 'llm',
    };
  } catch (e) {
    console.error('Parse failed:', e.message);
    return null;
  }
}

// Keep the old non-streaming function for backward compat
async function llmAnalyze(market, lang = 'zh-TW') {
  return new Promise((resolve, reject) => {
    let full = '';
    llmStream(market, lang, {
      onToken: (t) => { full += t; },
      onDone: (text) => { resolve(parseResponse(text)); },
      onError: reject,
    });
  });
}

module.exports = { llmAnalyze, llmStream, isConfigured, getConfig, parseResponse, buildPrompt };
