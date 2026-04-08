// ─── State ───
const state = {
  markets: [],
  analyzed: [],
  filtered: [],
  page: 0,
  pageSize: 48,
  currentView: 'dashboard',
  searchQuery: null,
  llmAvailable: false,
};

const $ = (sel) => document.querySelector(sel);

// ─── Init ───
document.addEventListener('DOMContentLoaded', async () => {
  const status = await fetch('/api/status').then(r => r.json()).catch(() => ({ llmAvailable: false }));
  state.llmAvailable = status.llmAvailable;
  loadMarkets();
  bindEvents();
});

function bindEvents() {
  $('#refreshBtn').addEventListener('click', () => loadMarkets());
  $('#searchBtn').addEventListener('click', doSearch);
  $('#searchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  $('#riskFilter').addEventListener('change', applyFilters);
  $('#dimensionFilter').addEventListener('change', applyFilters);
  $('#sortSelect').addEventListener('change', applyFilters);
  $('#prevPage').addEventListener('click', () => { state.page--; renderGrid(); });
  $('#nextPage').addEventListener('click', () => { state.page++; renderGrid(); });
  $('#backBtn').addEventListener('click', () => showView('dashboard'));
  $('#deepAnalyzeBtn').addEventListener('click', () => {
    const m = state.currentDetailMarket;
    if (m) runDeepAnalysis(m);
  });
}

// ─── Data Loading ───
async function loadMarkets() {
  const grid = $('#marketGrid');
  grid.innerHTML = '<div class="loading">正在从 Polymarket 加载市场数据...</div>';

  try {
    const resp = await fetch('/api/markets?limit=100');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    state.markets = data.markets;
    state.searchQuery = null;
    state.analyzed = await analyzeBatch(state.markets);
    applyFilters();
  } catch (err) {
    grid.innerHTML = `<div class="loading" style="color:var(--critical)">加载失败: ${err.message}</div>`;
  }
}

async function analyzeBatch(markets) {
  const results = [];
  const batchSize = 20;
  for (let i = 0; i < markets.length; i += batchSize) {
    const batch = markets.slice(i, i + batchSize);
    const promises = batch.map(async (m) => {
      try {
        const resp = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(m),
        });
        if (!resp.ok) throw new Error('analyze failed');
        const { analysis, edgeCases } = await resp.json();
        return { ...m, analysis, edgeCases };
      } catch {
        return { ...m, analysis: { riskScore: 0, riskLevel: 'low', gaps: [], gapCount: 0, criticalCount: 0, highCount: 0, mediumCount: 0, dimensions: [] }, edgeCases: [] };
      }
    });
    results.push(...await Promise.all(promises));
  }
  return results;
}

async function doSearch() {
  const query = $('#searchInput').value.trim();
  if (!query) { loadMarkets(); return; }

  const grid = $('#marketGrid');
  grid.innerHTML = '<div class="loading">搜索中...</div>';

  try {
    const resp = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    state.markets = data.markets;
    state.searchQuery = query;
    state.analyzed = await analyzeBatch(state.markets);
    applyFilters();
  } catch (err) {
    grid.innerHTML = `<div class="loading" style="color:var(--critical)">搜索失败: ${err.message}</div>`;
  }
}

// ─── Filtering & Sorting ───
function applyFilters() {
  let items = [...state.analyzed];

  const risk = $('#riskFilter').value;
  if (risk !== 'all') items = items.filter(m => m.analysis.riskLevel === risk);

  const dim = $('#dimensionFilter').value;
  if (dim !== 'all') items = items.filter(m => m.analysis.dimensions?.includes(dim));

  const sort = $('#sortSelect').value;
  if (sort === 'risk') items.sort((a, b) => b.analysis.riskScore - a.analysis.riskScore);
  else if (sort === 'volume') items.sort((a, b) => b.volume24hr - a.volume24hr);
  else if (sort === 'liquidity') items.sort((a, b) => b.liquidity - a.liquidity);

  state.filtered = items;
  state.page = 0;
  renderGrid();
  updateGlobalStats();
}

function updateGlobalStats() {
  const total = state.filtered.length;
  const critical = state.filtered.filter(m => m.analysis.riskLevel === 'critical').length;
  const high = state.filtered.filter(m => m.analysis.riskLevel === 'high').length;
  const avgScore = total > 0 ? Math.round(state.filtered.reduce((s, m) => s + m.analysis.riskScore, 0) / total) : 0;
  const llmBadge = state.llmAvailable ? '<span style="color:var(--low)">AI已启用</span>' : '<span style="color:var(--text-muted)">AI未配置</span>';
  $('#globalStats').innerHTML = `${total} 个市场 · 平均风险 <strong>${avgScore}</strong> · <span style="color:var(--critical)">${critical} Critical</span> · <span style="color:var(--high)">${high} High</span> · ${llmBadge}`;
}

// ─── Render Grid ───
function renderGrid() {
  const grid = $('#marketGrid');
  const start = state.page * state.pageSize;
  const page = state.filtered.slice(start, start + state.pageSize);
  const totalPages = Math.max(1, Math.ceil(state.filtered.length / state.pageSize));

  if (page.length === 0) {
    grid.innerHTML = '<div class="loading">没有匹配的市场</div>';
    $('#pageInfo').textContent = '0 / 0';
    return;
  }

  grid.innerHTML = page.map((m, i) => renderCard(m, start + i)).join('');

  grid.querySelectorAll('.market-card').forEach((card) => {
    card.addEventListener('click', () => {
      showDetail(state.filtered[parseInt(card.dataset.index)]);
    });
  });

  $('#pageInfo').textContent = `${state.page + 1} / ${totalPages}`;
  $('#prevPage').disabled = state.page === 0;
  $('#nextPage').disabled = state.page >= totalPages - 1;
}

function renderCard(m, index) {
  const a = m.analysis;
  const yesPct = m.outcomePrices[0] != null ? (m.outcomePrices[0] * 100).toFixed(1) : '?';
  const noPct = m.outcomePrices[1] != null ? (m.outcomePrices[1] * 100).toFixed(1) : '?';
  const vol = m.volume24hr > 0 ? `$${formatNum(m.volume24hr)}` : '';
  const liq = m.liquidity > 0 ? `$${formatNum(m.liquidity)}` : '';

  const gapTags = a.gaps.slice(0, 4).map(g =>
    `<span class="gap-tag dim-${g.dimension}">${g.dimension}: ${esc(g.ruleName)}</span>`
  ).join('');

  return `
    <div class="market-card" data-index="${index}">
      <div class="risk-indicator ${a.riskLevel}"></div>
      <div class="card-header">
        <div class="question">${esc(m.question)}</div>
        <div class="score-badge ${a.riskLevel}">${a.riskScore}</div>
      </div>
      <div class="card-meta">
        ${m.category ? `<span>${esc(m.category)}</span>` : ''}
        ${vol ? `<span>24h: ${vol}</span>` : ''}
        ${liq ? `<span>流动性: ${liq}</span>` : ''}
      </div>
      <div class="odds-bar">
        <div class="yes-fill" style="width:${yesPct}%"></div>
        <div class="no-fill" style="width:${noPct}%"></div>
      </div>
      <div class="odds-label">
        <span class="yes-pct">Yes ${yesPct}%</span>
        <span class="no-pct">No ${noPct}%</span>
      </div>
      ${gapTags ? `<div class="gap-tags">${gapTags}</div>` : ''}
    </div>`;
}

// ─── Detail View ───
function showDetail(m) {
  state.currentDetailMarket = m;

  // First render with rule-based analysis (instant)
  renderDetail(m, m.analysis, m.edgeCases, 'rules');

  // Show deep analysis button if LLM is available
  if (state.llmAvailable) {
    $('#deepAnalyzeBtn').style.display = '';
    $('#deepAnalyzeBtn').textContent = 'AI 深度分析';
    $('#deepAnalyzeBtn').disabled = false;
  } else {
    $('#deepAnalyzeBtn').style.display = 'none';
  }

  showView('detail');
}

async function runDeepAnalysis(m) {
  const btn = $('#deepAnalyzeBtn');
  const statusEl = $('#deepStatus');
  const streamEl = $('#streamOutput');
  btn.textContent = 'AI 分析中...';
  btn.disabled = true;
  statusEl.style.display = '';
  statusEl.style.color = 'var(--text-secondary)';
  statusEl.textContent = '正在连接 AI...';

  // Show streaming text area
  streamEl.style.display = '';
  streamEl.innerHTML = '';

  const lang = $('#langSelect').value;
  let tokenCount = 0;

  try {
    // Use fetch with ReadableStream for POST-based SSE
    const resp = await fetch('/api/analyze-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...m, _lang: lang }),
    });

    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    if (!resp.body) throw new Error('No streaming support');

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (line.startsWith('event: ')) {
          state._sseEvent = line.slice(7).trim();
        } else if (line.startsWith('data: ')) {
          const data = JSON.parse(line.slice(6));
          const evt = state._sseEvent;

          if (evt === 'token') {
            tokenCount++;
            // Show streaming text — append new token
            streamEl.innerHTML += esc(data.token);
            streamEl.scrollTop = streamEl.scrollHeight;
            statusEl.textContent = `正在生成... ${data.length} 字元`;
          }
          else if (evt === 'result') {
            // Final structured result — render full UI
            streamEl.style.display = 'none';
            statusEl.textContent = `完成 · ${data.analysis?.gaps?.length || 0} 個縫隙 · ${data.edgeCases?.length || 0} 個邊緣場景`;
            statusEl.style.color = 'var(--low)';
            renderDetail(m, data.analysis, data.edgeCases, data.analysisSource);
            btn.textContent = '重新分析';
            btn.disabled = false;
          }
          else if (evt === 'raw') {
            // Could not parse JSON — show raw text
            streamEl.textContent = data.text;
            statusEl.textContent = '分析完成（JSON 解析失败，显示原文）';
            statusEl.style.color = 'var(--medium)';
            btn.textContent = '重新分析';
            btn.disabled = false;
          }
          else if (evt === 'error') {
            throw new Error(data.message);
          }
        }
      }
    }
  } catch (err) {
    console.error('Deep analysis failed:', err);
    statusEl.textContent = '分析失敗: ' + err.message;
    statusEl.style.color = 'var(--critical)';
    btn.textContent = '重試';
    btn.disabled = false;
  }
}

function renderDetail(m, analysis, edgeCases, source) {
  const a = analysis;

  // Question & meta
  $('#detailQuestion').textContent = m.question;
  const badge = $('#detailRiskBadge');
  badge.textContent = a.riskLevel.toUpperCase();
  badge.className = `detail-risk-badge ${a.riskLevel}`;
  const badgeColors = { critical: '--critical', high: '--high', medium: '--medium', low: '--low' };
  const c = badgeColors[a.riskLevel] || '--low';
  badge.style.cssText = `background:var(${c}-bg);color:var(${c})`;

  $('#detailCategory').textContent = m.category || '';
  const vol = m.volume24hr > 0 ? `24h交易量: $${formatNum(m.volume24hr)}` : '';
  const end = m.endDate ? `截止: ${new Date(m.endDate).toLocaleDateString('zh-CN')}` : '';
  $('#detailVolume').textContent = vol;
  $('#detailEndDate').textContent = end;

  // Source indicator
  const srcLabel = source === 'llm' ? 'AI 深度分析' : '规则引擎';
  const srcColor = source === 'llm' ? 'var(--accent)' : 'var(--text-muted)';
  $('#detailAnalysisSource').innerHTML = `<span style="color:${srcColor};font-size:12px">来源: ${srcLabel}</span>`;

  // Odds
  const yesPct = m.outcomePrices[0] != null ? (m.outcomePrices[0] * 100).toFixed(1) : '?';
  const noPct = m.outcomePrices[1] != null ? (m.outcomePrices[1] * 100).toFixed(1) : '?';
  $('#detailOdds').innerHTML = `
    <span class="outcome-pill outcome-yes">Yes ${yesPct}%</span>
    <span class="outcome-pill outcome-no">No ${noPct}%</span>`;

  // Description
  $('#detailDescription').textContent = m.description || '（无结算细则）';

  // Resolution source
  if (a.resolutionSource) {
    $('#detailResSource').innerHTML = `<strong>裁决信息源:</strong> ${esc(a.resolutionSource)}`;
    $('#detailResSource').style.display = '';
  } else {
    $('#detailResSource').style.display = 'none';
  }

  // Score
  const sc = $('#scoreCircle');
  sc.className = `score-circle ${a.riskLevel}`;
  $('#scoreNumber').textContent = a.riskScore;

  $('#scoreBreakdown').innerHTML = `
    <div class="breakdown-item"><span class="breakdown-dot critical"></span> Critical 漏洞: ${a.criticalCount || 0}</div>
    <div class="breakdown-item"><span class="breakdown-dot high"></span> High 风险缝隙: ${a.highCount || 0}</div>
    <div class="breakdown-item"><span class="breakdown-dot medium"></span> Medium 风险缝隙: ${a.mediumCount || 0}</div>
    <div class="breakdown-item"><span class="breakdown-dot low"></span> 涉及维度: ${(a.dimensions || []).join(', ') || '无'}</div>`;

  // Summary (from LLM)
  const summaryEl = $('#analysisSummary');
  if (a.summary) {
    summaryEl.innerHTML = `<div class="analysis-summary">${esc(a.summary)}</div>`;
    summaryEl.style.display = '';
  } else {
    summaryEl.style.display = 'none';
  }

  // Gaps
  $('#gapsList').innerHTML = !a.gaps || a.gaps.length === 0
    ? '<div style="color:var(--text-muted);font-size:14px">未检测到明显语义缝隙</div>'
    : a.gaps.map(g => `
      <div class="gap-item ${g.severity}">
        <div class="gap-header">
          <span class="gap-name">${esc(g.ruleName)}</span>
          <span class="gap-dimension">${g.dimension}</span>
        </div>
        <div class="gap-detail">${esc(g.detail)}</div>
        ${g.metaphor ? `<div class="gap-metaphor">${esc(g.metaphor)}</div>` : ''}
      </div>`).join('');

  // Edge cases
  const cases = edgeCases || [];
  const typeLabels = { Yes_bias: '倾向 Yes', No_bias: '倾向 No', Wild_card: '黑天鹅' };
  const plausLabels = { high: '高概率', medium: '中等', low: '低概率', 'extremely unlikely but possible': '极低但可能' };
  $('#edgeCasesList').innerHTML = cases.length === 0
    ? '<div style="color:var(--text-muted);font-size:14px">无需额外边缘场景测试</div>'
    : cases.map(ec => `
      <div class="edge-case">
        <div class="ec-header">
          <span class="ec-type ${ec.type}">${typeLabels[ec.type] || ec.type}</span>
          <span class="ec-plausibility ${ec.plausibility?.split(' ')[0] || 'medium'}">${plausLabels[ec.plausibility] || ec.plausibility || ''}</span>
          <span class="ec-category">${esc(ec.category)}</span>
        </div>
        ${ec.title ? `<div class="ec-title">${esc(ec.title)}</div>` : ''}
        <div class="ec-desc">${esc(ec.description)}</div>
        ${ec.relatedGap ? `<div class="ec-related">关联: ${esc(ec.relatedGap)}</div>` : ''}
      </div>`).join('');

  // Resolution Breakdown (from LLM)
  const breakdownCard = $('#breakdownCard');
  if (a.resolutionBreakdown) {
    const b = a.resolutionBreakdown;
    $('#breakdownContent').innerHTML = `
      ${b.whatCounts ? `<div class="breakdown-item"><h4>什么算 Yes</h4><p>${esc(b.whatCounts)}</p></div>` : ''}
      ${b.whatExcluded ? `<div class="breakdown-item"><h4>明确排除</h4><p>${esc(b.whatExcluded)}</p></div>` : ''}
      ${b.whatAmbiguous ? `<div class="breakdown-item"><h4>模糊地带</h4><p>${esc(b.whatAmbiguous)}</p></div>` : ''}
      ${b.resolutionAuthority ? `<div class="breakdown-item"><h4>裁决权威</h4><p>${esc(b.resolutionAuthority)}</p></div>` : ''}
      ${b.gapBetweenAssumptionAndReality ? `<div class="breakdown-item"><h4>直觉 vs 现实</h4><p>${esc(b.gapBetweenAssumptionAndReality)}</p></div>` : ''}
    `;
    breakdownCard.style.display = '';
  } else {
    breakdownCard.style.display = 'none';
  }
}

function showView(view) {
  state.currentView = view;
  if (view === 'dashboard') {
    $('#dashboardView').classList.remove('hidden');
    $('#detailView').classList.add('hidden');
  } else {
    $('#dashboardView').classList.add('hidden');
    $('#detailView').classList.remove('hidden');
  }
  window.scrollTo(0, 0);
}

// ─── Helpers ───
function esc(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function formatNum(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return n.toFixed(0);
}
