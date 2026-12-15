/* Long-Tail Radar — Solana long-tail token explorer.
 * Data: CoinGecko onchain API (GeckoTerminal), keyless public endpoints.
 * No API key is used or required. No backend. All state lives in the browser.
 * Docs: https://docs.coingecko.com/reference/onchain-api-overview
 */
'use strict';

const API_BASE = 'https://api.geckoterminal.com/api/v2';
const NETWORK = 'solana';
const MIN_GAP_MS = 2500;          // keyless public limit is 30 calls/min; extra headroom for the shared sandbox proxy
const CACHE_TTL_MS = 60 * 1000;
const REFRESH_MS = 60 * 1000;
const WATCH_KEY = 'ltr-watchlist-v1';

/* ---------- tiny utils ---------- */
const $ = (s) => document.querySelector(s);
const fmtUsd = (n, dp) => {
  if (n == null || isNaN(+n)) return '–';
  const v = +n;
  if (v === 0) return '$0';
  if (Math.abs(v) < 0.01) return '$' + v.toFixed(6);
  if (Math.abs(v) < 1000) return '$' + v.toLocaleString('en-US', { maximumFractionDigits: dp ?? 2 });
  return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 0 });
};
const fmtNum = (n) => (n == null || isNaN(+n) ? '–' : (+n).toLocaleString('en-US'));
const fmtPct = (n) => (n == null || isNaN(+n) ? '–' : ((+n > 0 ? '+' : '') + (+n).toFixed(1) + '%'));
const fmtAge = (iso) => {
  if (!iso) return '–';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + 'm ago';
  if (s < 86400) return (s / 3600).toFixed(1) + 'h ago';
  if (s < 86400 * 30) return Math.round(s / 86400) + 'd ago';
  return (s / 86400 / 30).toFixed(1) + 'mo ago';
};
const ageHours = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : Infinity);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const timeAgo = (ts) => fmtAge(new Date(ts).toISOString());
const shortAddr = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');

/* ---------- API client: throttled + cached, keyless ---------- */
const cache = new Map();
let lastCallAt = 0;
let queue = Promise.resolve();

function apiGet(path) {
  const url = API_BASE + path;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return Promise.resolve(hit.data);
  const run = queue.then(async () => {
    const wait = MIN_GAP_MS - (Date.now() - lastCallAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCallAt = Date.now();
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      const err = new Error('CoinGecko API error ' + res.status);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    cache.set(url, { ts: Date.now(), data });
    setApiStatus(true);
    return data;
  });
  queue = run.catch(() => {}); // keep the chain alive after failures
  return run;
}

function setApiStatus(ok, msg) {
  const dot = $('#apiDot');
  const label = $('#apiStatus');
  if (ok) { dot.classList.add('ok'); dot.classList.remove('bad'); label.textContent = msg || 'live'; }
  else { dot.classList.add('bad'); dot.classList.remove('ok'); label.textContent = msg || 'API error'; }
}

function showBanner(msg, isError) {
  const b = $('#banner');
  b.textContent = msg;
  b.classList.remove('hidden');
  b.classList.toggle('error', !!isError);
}
function hideBanner() { $('#banner').classList.add('hidden'); }

function apiGetRetry(path, tries = 3, delay = 3000) {
  return apiGet(path).catch((e) => {
    if (tries <= 1) throw e;
    return new Promise((r) => setTimeout(r, delay)).then(() => apiGetRetry(path, tries - 1, delay * 2));
  });
}

/* ---------- verdict engine (transparent rules, real data only) ---------- */
function verdictFor(a) {
  const reserve = +a.reserve_in_usd || 0;
  const buys = a.transactions?.h24?.buys ?? 0;
  const sells = a.transactions?.h24?.sells ?? 0;
  const ch24 = a.price_change_percentage ? +a.price_change_percentage.h24 : null;
  const ageH = ageHours(a.pool_created_at);
  const reasons = [];
  if (ageH >= 24 && reserve >= 50000 && buys > sells) {
    reasons.push(`Buys (${fmtNum(buys)}) beat sells (${fmtNum(sells)}) in the last 24h.`);
    reasons.push(`Liquidity is ${fmtUsd(reserve)} — deep enough to exit a normal position.`);
    return { key: 'hot', label: 'HEATING UP', reasons };
  }
  if (ageH < 24 || reserve < 10000) {
    if (ageH < 24) reasons.push(`Pool created ${fmtAge(a.pool_created_at)} — brand new.`);
    if (reserve < 10000) reasons.push(`Liquidity is only ${fmtUsd(reserve)} — thin, easy to move and easy to get stuck in.`);
    return { key: 'fresh', label: 'FRESH & THIN', reasons };
  }
  if (ch24 != null && ch24 < 0 && sells > buys) {
    reasons.push(`Price is ${fmtPct(ch24)} over 24h and sells (${fmtNum(sells)}) beat buys (${fmtNum(buys)}).`);
    return { key: 'cool', label: 'COOLING OFF', reasons };
  }
  if (reserve >= 500000 && ageH > 24 * 30) {
    reasons.push(`Liquidity ${fmtUsd(reserve)} and pool age ${fmtAge(a.pool_created_at)} — this one has survived.`);
    return { key: 'steady', label: 'ESTABLISHED', reasons };
  }
  reasons.push('No strong signal either way — read the numbers below before deciding.');
  return { key: 'watch', label: 'WATCH', reasons };
}

/* ---------- state ---------- */
const state = {
  view: 'trending',
  trending: null,   // { data, included }
  trendingAll: [],  // flattened pools for "top" sorting
  newPools: null,
  searchResults: null,
  lastUpdated: null,
};
let watchlist = [];
try { watchlist = JSON.parse(localStorage.getItem(WATCH_KEY) || '[]'); } catch (e) { watchlist = []; }
const isWatched = (addr) => watchlist.some((w) => w.address === addr);
function saveWatchlist() {
  localStorage.setItem(WATCH_KEY, JSON.stringify(watchlist));
  $('#watchCount').textContent = String(watchlist.length);
}
function toggleWatch(poolOrToken) {
  const addr = poolOrToken.address;
  const i = watchlist.findIndex((w) => w.address === addr);
  if (i >= 0) watchlist.splice(i, 1);
  else watchlist.push({
    address: addr,
    name: poolOrToken.name || poolOrToken.symbol || shortAddr(addr),
    symbol: poolOrToken.symbol || '',
    image_url: poolOrToken.image_url || null,
  });
  saveWatchlist();
  if (state.view === 'watchlist') renderWatchlist();
  else renderList();
}

/* ---------- data loading ---------- */
async function loadTrending() {
  if (state.trending) return state.trending;
  const [p1, p2] = await Promise.all([
    apiGet(`/networks/${NETWORK}/trending_pools?page=1&include=base_token,quote_token`),
    apiGet(`/networks/${NETWORK}/new_pools?page=1&include=base_token,quote_token`),
  ]);
  state.trending = p1;
  state.newPools = p2;
  state.trendingAll = [...(p1.data || [])];
  state.lastUpdated = new Date();
  updateHeroStats();
  return p1;
}

function updateHeroStats() {
  const t = state.trending?.data?.length ?? 0;
  const fresh = (state.newPools?.data || []).filter((p) => ageHours(p.attributes.pool_created_at) < 1).length;
  $('#statTrending').textContent = t ? t + '+' : '–';
  $('#statNew').textContent = String(fresh);
  $('#statUpdated').textContent = state.lastUpdated ? state.lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '–';
}

function tokenImage(pool, included) {
  const baseId = pool.relationships?.base_token?.data?.id;
  const inc = (included || []).find((t) => t.id === baseId);
  return inc?.attributes?.image_url || null;
}
function baseSymbol(pool) {
  return (pool.attributes.name || '').split(' / ')[0] || '???';
}

/* ---------- list rendering ---------- */
function applyFilters(pools) {
  const minLiq = +$('#minLiq').value;
  let list = (pools || []).filter((p) => (+p.attributes.reserve_in_usd || 0) >= minLiq);
  const sort = $('#sortBy').value;
  const a = (p) => p.attributes;
  if (sort === 'volume') list.sort((x, y) => (+a(y).volume_usd?.h24 || 0) - (+a(x).volume_usd?.h24 || 0));
  else if (sort === 'liquidity') list.sort((x, y) => (+a(y).reserve_in_usd || 0) - (+a(x).reserve_in_usd || 0));
  else if (sort === 'age') list.sort((x, y) => new Date(a(y).pool_created_at) - new Date(a(x).pool_created_at));
  else list.sort((x, y) => (+a(y).price_change_percentage?.h24 || 0) - (+a(x).price_change_percentage?.h24 || 0));
  return list;
}

function cardHtml(pool, included) {
  const a = pool.attributes;
  const v = verdictFor(a);
  const img = tokenImage(pool, included);
  const sym = baseSymbol(pool);
  const ch = a.price_change_percentage?.h24;
  const chCls = ch == null ? '' : (+ch >= 0 ? 'up' : 'down');
  const icon = img
    ? `<img class="token-icon" src="${esc(img)}" alt="" loading="lazy" onerror="this.outerHTML='<span class=\\'token-icon-fallback\\'>${esc(sym[0] || '?')}</span>'">`
    : `<span class="token-icon-fallback">${esc(sym[0] || '?')}</span>`;
  return `<article class="card" data-pool="${esc(a.address)}" data-token="${esc(pool.relationships?.base_token?.data?.id?.replace(/^solana_/, '') || '')}" tabindex="0">
    <div class="card-top">${icon}
      <div class="card-name">${esc(sym)} <small>/ ${esc(a.name || '')}</small></div>
      <div class="card-price"><strong>${fmtUsd(a.base_token_price_usd, 6)}</strong><span class="${chCls}">${fmtPct(ch)} 24h</span></div>
    </div>
    <div class="card-grid">
      <div>Liquidity <b>${fmtUsd(a.reserve_in_usd)}</b></div>
      <div>24h volume <b>${fmtUsd(a.volume_usd?.h24)}</b></div>
      <div>Market cap <b>${fmtUsd(a.market_cap_usd || a.fdv_usd)}</b></div>
      <div>24h txns <b>${fmtNum((a.transactions?.h24?.buys || 0) + (a.transactions?.h24?.sells || 0))}</b></div>
    </div>
    <div class="card-foot">
      <span class="pill pill-${v.key}">${v.label}</span>
      <span class="pool-age">Pool ${fmtAge(a.pool_created_at)}</span>
      <button class="star ${isWatched(pool.relationships?.base_token?.data?.id?.replace(/^solana_/, '')) ? 'on' : ''}" data-star="${esc(pool.relationships?.base_token?.data?.id?.replace(/^solana_/, ''))}" title="Toggle watchlist" aria-label="Toggle watchlist">★</button>
    </div>
  </article>`;
}

function renderList() {
  const cardsEl = $('#cards');
  const title = $('#listTitle');
  const meta = $('#listMeta');
  let pools = [];
  let included = [];
  if (state.view === 'trending') { pools = state.trending?.data || []; included = state.trending?.included || []; title.textContent = '🔥 Trending on Solana'; }
  else if (state.view === 'new') { pools = state.newPools?.data || []; included = state.newPools?.included || []; title.textContent = '🆕 New pools on Solana'; }
  else if (state.view === 'top') {
    pools = [...(state.trendingAll || [])];
    included = state.trending?.included || [];
    title.textContent = '📈 Top volume 24h';
    $('#sortBy').value = 'volume';
  } else if (state.view === 'search') {
    pools = state.searchResults?.data || [];
    included = state.searchResults?.included || [];
    title.textContent = '🔍 Search results';
  }
  if (state.view === 'watchlist') { renderWatchlist(); return; }
  const filtered = applyFilters(pools);
  meta.textContent = `${filtered.length} shown · ${pools.length} loaded · data by CoinGecko`;
  $('#loadingState').classList.add('hidden');
  $('#emptyState').classList.toggle('hidden', filtered.length > 0);
  cardsEl.innerHTML = filtered.map((p) => cardHtml(p, included)).join('');
}

async function renderWatchlist() {
  const cardsEl = $('#cards');
  $('#listTitle').textContent = '⭐ Watchlist';
  $('#loadingState').classList.add('hidden');
  if (!watchlist.length) {
    $('#emptyState').classList.remove('hidden');
    $('#emptyState').querySelector('.empty-title').textContent = 'Your watchlist is empty.';
    cardsEl.innerHTML = '';
    $('#listMeta').textContent = 'Tap ★ on any token to track it here. Stored only in your browser.';
    return;
  }
  $('#emptyState').classList.add('hidden');
  $('#listMeta').textContent = `${watchlist.length} tracked · stored locally · data by CoinGecko`;
  try {
    const addrs = watchlist.map((w) => w.address).join(',');
    const res = await apiGet(`/networks/${NETWORK}/tokens/multi/${addrs}`);
    const byAddr = {};
    (res.data || []).forEach((t) => { byAddr[t.attributes.address] = t.attributes; });
    cardsEl.innerHTML = watchlist.map((w) => {
      const t = byAddr[w.address];
      const price = t ? fmtUsd(t.price_usd, 6) : '–';
      const vol = t ? fmtUsd(t.volume_usd?.h24) : '–';
      const mc = t ? fmtUsd(t.market_cap_usd || t.fdv_usd) : '–';
      const icon = (t?.image_url || w.image_url)
        ? `<img class="token-icon" src="${esc(t?.image_url || w.image_url)}" alt="" loading="lazy">`
        : `<span class="token-icon-fallback">${esc((w.symbol || '?')[0])}</span>`;
      return `<article class="card" data-token="${esc(w.address)}" tabindex="0">
        <div class="card-top">${icon}
          <div class="card-name">${esc(w.name)} <small>${esc(w.symbol)}</small></div>
          <div class="card-price"><strong>${price}</strong><span>${esc(shortAddr(w.address))}</span></div>
        </div>
        <div class="card-grid">
          <div>24h volume <b>${vol}</b></div>
          <div>Market cap <b>${mc}</b></div>
        </div>
        <div class="card-foot"><span class="pool-age">Tap for full safety check</span>
          <button class="star on" data-star="${esc(w.address)}" title="Remove from watchlist">★</button>
        </div>
      </article>`;
    }).join('');
  } catch (e) {
    cardsEl.innerHTML = watchlist.map((w) => `<article class="card" data-token="${esc(w.address)}"><div class="card-top"><div class="card-name">${esc(w.name)}</div></div><p style="color:var(--muted)">Price refresh failed — tap for detail.</p></article>`).join('');
  }
}

/* ---------- detail view ---------- */
function drawChart(canvas, ohlcv) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, W, H);
  if (!ohlcv || ohlcv.length < 2) {
    ctx.fillStyle = '#93a3b8'; ctx.font = '14px sans-serif';
    ctx.fillText('Not enough price history for a chart yet.', 10, H / 2);
    return;
  }
  const closes = ohlcv.map((r) => +r[4]);
  const min = Math.min(...closes), max = Math.max(...closes);
  const span = (max - min) || 1;
  const px = (i) => (i / (closes.length - 1)) * (W - 8) + 4;
  const py = (v) => H - 8 - ((v - min) / span) * (H - 16);
  const up = closes[closes.length - 1] >= closes[0];
  ctx.strokeStyle = up ? '#14f195' : '#f87171';
  ctx.lineWidth = 2;
  ctx.beginPath();
  closes.forEach((v, i) => { i === 0 ? ctx.moveTo(px(i), py(v)) : ctx.lineTo(px(i), py(v)); });
  ctx.stroke();
  ctx.fillStyle = '#93a3b8'; ctx.font = '11px sans-serif';
  const maxTxt = fmtUsd(max, 6), minTxt = fmtUsd(min, 6);
  ctx.fillStyle = 'rgba(21,31,46,0.85)';
  ctx.fillRect(4, 2, ctx.measureText(maxTxt).width + 8, 15);
  ctx.fillRect(4, H - 17, ctx.measureText(minTxt).width + 8, 15);
  ctx.fillStyle = '#93a3b8';
  ctx.fillText(maxTxt, 8, 13);
  ctx.fillText(minTxt, 8, H - 5);
}

async function showTokenDetail(tokenAddress) {
  hideBanner();
  $('#listView').classList.add('hidden');
  $('#controls').classList.add('hidden');
  $('#hero').classList.add('hidden');
  const dv = $('#detailView');
  dv.classList.remove('hidden');
  const detail = $('#detail');
  detail.innerHTML = '<div class="skeleton"><div class="sk"></div><div class="sk"></div></div>';
  window.scrollTo({ top: 0 });
  try {
    const [tokRes, infoRes] = await Promise.all([
      apiGetRetry(`/networks/${NETWORK}/tokens/${tokenAddress}`),
      apiGetRetry(`/networks/${NETWORK}/tokens/${tokenAddress}/info`).catch(() => null),
    ]);
    const t = tokRes.data.attributes;
    const info = infoRes?.data?.attributes || {};
    const topPoolId = (tokRes.data.relationships?.top_pools?.data?.[0]?.id || '').replace(/^solana_/, '');
    let pools = [], ohlcv = [], trades = [];
    if (topPoolId) {
      const [poolsRes, ohlcvRes, tradesRes] = await Promise.all([
        apiGetRetry(`/networks/${NETWORK}/tokens/${tokenAddress}/pools?page=1&include=base_token`).catch(() => null),
        apiGetRetry(`/networks/${NETWORK}/pools/${topPoolId}/ohlcv/day?aggregate=1&limit=30&currency=usd`).catch(() => null),
        apiGetRetry(`/networks/${NETWORK}/pools/${topPoolId}/trades?page=1`).catch(() => null),
      ]);
      pools = poolsRes?.data || [];
      if (!pools.length && topPoolId) {
        // Fallback: fetch the top pool directly if the token-pools list failed.
        const one = await apiGetRetry(`/networks/${NETWORK}/pools/multi/${topPoolId}`).catch(() => null);
        pools = one?.data || [];
      }
      ohlcv = ohlcvRes?.data?.attributes?.ohlcv_list || [];
      trades = tradesRes?.data || [];
    }
    const mainPool = pools[0]?.attributes || null;
    const v = mainPool ? verdictFor(mainPool) : null;
    const ch24 = mainPool?.price_change_percentage?.h24;
    const icon = t.image_url
      ? `<img class="token-icon" src="${esc(t.image_url)}" alt="">`
      : `<span class="token-icon-fallback">${esc((t.symbol || '?')[0])}</span>`;
    const socials = [];
    if (info.twitter_handle) socials.push(`<a href="https://x.com/${esc(info.twitter_handle)}" target="_blank" rel="noopener">X @${esc(info.twitter_handle)}</a>`);
    if (info.telegram_handle) socials.push(`<a href="https://t.me/${esc(info.telegram_handle)}" target="_blank" rel="noopener">Telegram</a>`);
    if (info.discord_url) socials.push(`<a href="${esc(info.discord_url)}" target="_blank" rel="noopener">Discord</a>`);
    (info.websites || []).slice(0, 2).forEach((w) => socials.push(`<a href="${esc(w)}" target="_blank" rel="noopener">${esc(new URL(w).hostname)}</a>`));

    detail.innerHTML = `
      <div class="detail-head">${icon}
        <div><h2>${esc(t.name)} <small style="color:var(--muted)">(${esc(t.symbol)})</small></h2>
        <div class="addr">${esc(t.address)}</div></div>
        <div style="margin-left:auto;text-align:right">
          <div class="detail-price">${fmtUsd(t.price_usd, 6)} <span class="${ch24 == null ? '' : (+ch24 >= 0 ? 'up' : 'down')}">${fmtPct(ch24)}</span></div>
          <button class="btn btn-ghost" id="detailStar" type="button">${isWatched(t.address) ? '★ Watching' : '☆ Watch'}</button>
        </div>
      </div>
      ${v ? `<div class="verdict-box"><h3>Safety read: <span class="pill pill-${v.key}">${v.label}</span></h3>
        <p>Computed live from CoinGecko onchain data. The rule behind this verdict is listed in "How the safety read works" below.</p>
        <ul>${v.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
        <p><strong>Not available in the free API:</strong> mint / freeze authority and top-holder concentration. We show them as unavailable instead of guessing.</p>
      </div>` : ''}
      <div class="detail-grid">
        <div class="detail-stat"><span>Price (USD)</span><strong>${fmtUsd(t.price_usd, 6)}</strong></div>
        <div class="detail-stat"><span>24h volume</span><strong>${fmtUsd(t.volume_usd?.h24)}</strong></div>
        <div class="detail-stat"><span>Market cap</span><strong>${fmtUsd(t.market_cap_usd || t.fdv_usd)}</strong></div>
        <div class="detail-stat"><span>Fully diluted value</span><strong>${fmtUsd(t.fdv_usd)}</strong></div>
        <div class="detail-stat"><span>Total supply</span><strong>${fmtNum(t.normalized_total_supply)}</strong></div>
        <div class="detail-stat"><span>Liquidity (top pools)</span><strong>${fmtUsd(t.total_reserve_in_usd)}</strong></div>
      </div>
      ${mainPool ? `<div class="chart-wrap"><h3>Price — last 30 days (top pool, CoinGecko onchain OHLCV)</h3><canvas id="priceChart"></canvas></div>` : ''}
      ${info.description ? `<div class="detail-section"><h3>About</h3><p style="color:var(--muted)">${esc(info.description.slice(0, 600))}${info.description.length > 600 ? '…' : ''}</p>
        ${socials.length ? `<div class="links-row">${socials.join('')}</div>` : ''}</div>` : ''}
      ${pools.length ? `<div class="detail-section"><h3>Top pools</h3>
        <table class="pool-table"><thead><tr><th>Pool</th><th>Price</th><th>Liquidity</th><th>24h vol</th><th>24h</th><th>Age</th></tr></thead><tbody>
        ${pools.slice(0, 5).map((p) => { const a = p.attributes; return `<tr><td>${esc(a.name)}</td><td>${fmtUsd(a.base_token_price_usd, 6)}</td><td>${fmtUsd(a.reserve_in_usd)}</td><td>${fmtUsd(a.volume_usd?.h24)}</td><td class="${+a.price_change_percentage?.h24 >= 0 ? 'up' : 'down'}">${fmtPct(a.price_change_percentage?.h24)}</td><td>${fmtAge(a.pool_created_at)}</td></tr>`; }).join('')}
        </tbody></table></div>` : ''}
      ${trades.length ? `<div class="detail-section"><h3>Recent trades (top pool)</h3>
        <table class="trade-table"><thead><tr><th>Time</th><th>Side</th><th>Price (USD)</th><th>Volume</th></tr></thead><tbody>
        ${trades.slice(0, 10).map((tr) => { const a = tr.attributes; const px = a.kind === 'buy' ? a.price_to_in_usd : a.price_from_in_usd; return `<tr><td>${fmtAge(a.block_timestamp)}</td><td class="${a.kind === 'buy' ? 'buy' : 'sell'}">${a.kind}</td><td>${fmtUsd(px, 6)}</td><td>${fmtUsd(a.volume_in_usd)}</td></tr>`; }).join('')}
        </tbody></table></div>` : ''}
      <div class="links-row">
        <button class="btn btn-ghost copy-btn" id="copyAddr" type="button">⧉ Copy address</button>
        <a class="btn btn-ghost" href="https://solscan.io/token/${esc(t.address)}" target="_blank" rel="noopener">Solscan ↗</a>
        <a class="btn btn-ghost" href="https://www.geckoterminal.com/solana/tokens/${esc(t.address)}" target="_blank" rel="noopener">GeckoTerminal ↗</a>
      </div>`;

    const chart = $('#priceChart');
    if (chart) { window.__lastOhlcv = ohlcv; chart.dataset.drawn = '1'; drawChart(chart, ohlcv); }
    $('#detailStar').addEventListener('click', () => {
      toggleWatch({ address: t.address, name: t.name, symbol: t.symbol, image_url: t.image_url });
      $('#detailStar').textContent = isWatched(t.address) ? '★ Watching' : '☆ Watch';
    });
    $('#copyAddr').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(t.address); $('#copyAddr').textContent = '✓ Copied'; }
      catch (e) { $('#copyAddr').textContent = t.address; }
    });
  } catch (e) {
    setApiStatus(false);
    detail.innerHTML = `<div class="banner error">Could not load this token: ${esc(e.message)}. It may be an unknown address, or the CoinGecko API is rate-limited right now — wait a minute and try again.</div>`;
  }
}

/* ---------- search ---------- */
async function runSearch(q) {
  const query = (q || '').trim();
  if (!query) return;
  hideBanner();
  state.view = 'search';
  setActiveTab(null);
  $('#listView').classList.remove('hidden');
  $('#detailView').classList.add('hidden');
  $('#controls').classList.remove('hidden');
  $('#hero').classList.remove('hidden');
  $('#loadingState').classList.remove('hidden');
  $('#cards').innerHTML = '';
  const isAddr = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(query);
  try {
    if (isAddr) { await showTokenDetail(query); return; }
    const res = await apiGet(`/search/pools?query=${encodeURIComponent(query)}&network=${NETWORK}`);
    state.searchResults = res;
    state.lastUpdated = new Date();
    renderList();
  } catch (e) {
    setApiStatus(false);
    $('#loadingState').classList.add('hidden');
    showBanner('Search failed: ' + e.message + ' — the CoinGecko API may be rate-limited. Wait a minute and retry.', true);
  }
}

/* ---------- view switching ---------- */
function setActiveTab(view) {
  document.querySelectorAll('.tab').forEach((t) => {
    const on = t.dataset.view === view;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', String(on));
  });
}
async function switchView(view) {
  state.view = view;
  setActiveTab(view);
  if (view === 'new') $('#minLiq').value = '0'; // new pools are tiny by nature; don't hide them
  $('#listView').classList.remove('hidden');
  $('#detailView').classList.add('hidden');
  if (view === 'watchlist') { renderWatchlist(); return; }
  $('#loadingState').classList.remove('hidden');
  $('#cards').innerHTML = '';
  hideBanner();
  try {
    await loadTrending();
    state.lastUpdated = new Date();
    updateHeroStats();
    renderList();
  } catch (e) {
    setApiStatus(false);
    $('#loadingState').classList.add('hidden');
    showBanner('Could not load CoinGecko data: ' + e.message + '. Check your connection, wait a minute (public API limit is 30 calls/min) and press Refresh.', true);
  }
}
function backToList() {
  $('#detailView').classList.add('hidden');
  $('#listView').classList.remove('hidden');
  $('#controls').classList.remove('hidden');
  $('#hero').classList.remove('hidden');
  renderList();
}

/* ---------- events ---------- */
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchView(t.dataset.view)));
$('#watchlistBtn').addEventListener('click', () => switchView('watchlist'));
$('#brandHome').addEventListener('click', (e) => { e.preventDefault(); backToList(); switchView('trending'); });
$('#minLiq').addEventListener('change', renderList);
$('#sortBy').addEventListener('change', renderList);
$('#refreshBtn').addEventListener('click', async () => {
  cache.clear();
  state.trending = null; state.newPools = null; state.trendingAll = [];
  await switchView(state.view === 'search' ? 'trending' : state.view);
});
$('#backBtn').addEventListener('click', backToList);
$('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch($('#searchInput').value); });
$('#cards').addEventListener('click', (e) => {
  const star = e.target.closest('[data-star]');
  if (star) {
    e.stopPropagation();
    const addr = star.dataset.star;
    const card = star.closest('.card');
    const name = card?.querySelector('.card-name')?.textContent?.trim() || addr;
    toggleWatch({ address: addr, name, symbol: '' });
    star.classList.toggle('on', isWatched(addr));
    return;
  }
  const card = e.target.closest('.card');
  if (card?.dataset.token) showTokenDetail(card.dataset.token);
  else if (card?.dataset.pool) {
    const token = card.dataset.token;
    if (token) showTokenDetail(token);
  }
});
$('#cards').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const card = e.target.closest('.card');
    if (card?.dataset.token) showTokenDetail(card.dataset.token);
  }
});
window.addEventListener('resize', () => {
  const c = $('#priceChart');
  if (c && c.dataset.drawn) drawChart(c, window.__lastOhlcv || []);
});

/* ---------- boot + auto-refresh ---------- */
$('#watchCount').textContent = String(watchlist.length);
switchView('trending');
setInterval(() => {
  if (document.hidden) return;
  if (!$('#detailView').classList.contains('hidden')) return; // never yank the user out of a token page
  if (state.view === 'watchlist') { renderWatchlist(); return; }
  if (state.view === 'search') return;
  cache.clear();
  state.trending = null; state.newPools = null; state.trendingAll = [];
  switchView(state.view).catch(() => {});
}, REFRESH_MS);
