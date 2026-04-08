/**
 * Semantic Gap Analyzer
 *
 * Architecture: LLM-first with rule-based fallback.
 *
 * When CLAUDE_API_KEY is set:
 *   - List view: uses fast rule-based scoring (no API calls)
 *   - Detail view: calls Claude API for deep, dynamic analysis of any topic
 *
 * When no API key:
 *   - Everything falls back to rule-based heuristics
 */

const { llmAnalyze, isConfigured } = require('./claudeClient');
const { analyzeRuleBased, extractResolutionSource } = require('./ruleEngine');

/**
 * Quick rule-based analysis for list view (fast, no API call)
 */
function analyzeMarket(market) {
  return analyzeRuleBased(market);
}

/**
 * Deep LLM-powered analysis for detail view (calls Claude API)
 * Falls back to rule-based if no API key or on error.
 */
async function analyzeMarketDeep(market, lang = 'zh-TW') {
  const hasApiKey = isConfigured();

  if (hasApiKey) {
    try {
      const llmResult = await llmAnalyze(market, lang);
      if (llmResult) {
        return {
          analysis: { ...llmResult },
          edgeCases: llmResult.edgeCases || [],
          analysisSource: 'llm',
        };
      }
    } catch (err) {
      console.error('LLM analysis failed, falling back to rules:', err.message);
    }
  }

  // Fallback: rule-based
  const analysis = analyzeRuleBased(market);
  const { generateEdgeCases } = require('./edgeCases');
  const edgeCases = generateEdgeCases(market, analysis);
  return {
    analysis,
    edgeCases,
    analysisSource: 'rules',
  };
}

module.exports = { analyzeMarket, analyzeMarketDeep, extractResolutionSource };
