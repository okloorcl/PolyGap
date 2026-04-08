const fetch = require('node-fetch');

const GAMMA_BASE = 'https://gamma-api.polymarket.com';

/**
 * Fetch active markets sorted by 24h volume
 */
async function fetchActiveMarkets({ limit = 50, offset = 0, tag } = {}) {
  const params = new URLSearchParams({
    active: 'true',
    closed: 'false',
    limit: String(limit),
    offset: String(offset),
    order: 'volume24hr',
    ascending: 'false',
  });
  if (tag) params.set('tag_id', tag);

  const url = `${GAMMA_BASE}/markets?${params}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Gamma API ${resp.status}: ${resp.statusText}`);
  const data = await resp.json();
  return data.map(normalizeMarket);
}

/**
 * Fetch a single market by slug
 */
async function fetchMarketBySlug(slug) {
  const url = `${GAMMA_BASE}/markets/slug/${encodeURIComponent(slug)}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    if (resp.status === 404) return null;
    throw new Error(`Gamma API ${resp.status}: ${resp.statusText}`);
  }
  const data = await resp.json();
  // API may return array or single object
  const raw = Array.isArray(data) ? data[0] : data;
  return raw ? normalizeMarket(raw) : null;
}

/**
 * Search markets by keyword
 */
async function searchMarkets(query) {
  const params = new URLSearchParams({ query });
  const url = `${GAMMA_BASE}/public-search?${params}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Gamma API ${resp.status}: ${resp.statusText}`);
  const data = await resp.json();
  // public-search returns { markets: [...] }
  const markets = data.markets || data || [];
  return markets.map(normalizeMarket);
}

/**
 * Normalize a raw market object into a consistent shape
 */
function normalizeMarket(m) {
  let outcomes = ['Yes', 'No'];
  let outcomePrices = [0.5, 0.5];
  try {
    if (m.outcomes) outcomes = JSON.parse(m.outcomes);
  } catch {}
  try {
    if (m.outcomePrices) outcomePrices = JSON.parse(m.outcomePrices).map(Number);
  } catch {}

  return {
    id: m.id,
    slug: m.slug,
    question: m.question || m.groupItemTitle || '',
    description: m.description || '',
    outcomes,
    outcomePrices,
    volume: Number(m.volume) || 0,
    volume24hr: Number(m.volume24hr) || 0,
    liquidity: Number(m.liquidity) || 0,
    category: m.category || '',
    endDate: m.endDate || null,
    startDate: m.startDate || null,
    image: m.image || '',
    active: m.active,
    closed: m.closed,
    negRisk: m.negRisk || false,
    resolvedBy: m.resolvedBy || '',
  };
}

module.exports = { fetchActiveMarkets, fetchMarketBySlug, searchMarkets };
