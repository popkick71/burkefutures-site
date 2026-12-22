/**
 * BFG Trading — compact live US Treasury yields for the site header.
 * Inserts itself to the left of the "BFG Trading / Burke Futures" logo.
 * The BTC widget stays to the right of the logo.
 *
 * Visible line: 2Y 4.73% ▲1.0%   10Y 4.96% ▲1.4%
 * plus a small "US YIELDS" label. 2Y is hidden if both tenors
 * do not fit cleanly next to the logo, BTC widget, and nav.
 *
 * Visible text never names a venue. There is no link off-site.
 */
(function () {
  if (window.__bfgYieldWidget) return;
  window.__bfgYieldWidget = true;

  var WS_URL = 'wss://api.hyperliquid.xyz/ws';
  var INFO_URL = 'https://api.hyperliquid.xyz/info';
  var STYLE_ID = 'bfg-yield-widget-css';
  var TENORS = [
    {id: '2Y', coin: 'para:2Y'},
    {id: '10Y', coin: 'para:10Y'}
  ];
  var STALE_MS = 30000;
  var FRESH_TRADE_MS = 10000;
  var CONNECT_WAIT_MS = 8000;
  var CTX_REFRESH_MS = 60000;
  var LABEL_HIDE_PX = 720;
  var WIDGET_HIDE_PX = 520;
  var CROWD_HIDE_BELOW = 1280;

  var CSS = [
    '.bfg-yield-widget{display:flex;flex-direction:column;justify-content:center;margin-right:.85rem;padding-right:.85rem;border-right:1px solid #2d4669;min-width:0;flex:0 0 auto;color:#e8e2d4;font-family:var(--sans,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif);line-height:1.15;text-decoration:none;white-space:nowrap}',
    '.bfg-yield-widget .bfg-yield-line{display:flex;align-items:baseline;gap:.75rem;font-size:.82rem;font-weight:600;letter-spacing:.02em;color:#fff}',
    '.bfg-yield-widget .bfg-yield-item{display:inline-flex;align-items:baseline;gap:.35rem}',
    '.bfg-yield-widget .bfg-yield-sym{color:#c7b48a;letter-spacing:.08em;font-size:.78rem}',
    '.bfg-yield-widget .bfg-yield-px{font-variant-numeric:tabular-nums;font-feature-settings:"tnum";transition:color .25s ease}',
    '.bfg-yield-widget .bfg-yield-px.bfg-yield-flash-up{color:#7ee08a}',
    '.bfg-yield-widget .bfg-yield-px.bfg-yield-flash-down{color:#f0a090}',
    '.bfg-yield-widget .bfg-yield-chg{font-weight:700;font-size:.78rem;font-variant-numeric:tabular-nums}',
    '.bfg-yield-widget .bfg-yield-up{color:#7ee08a}',
    '.bfg-yield-widget .bfg-yield-down{color:#f0a090}',
    '.bfg-yield-widget .bfg-yield-flat{color:#c7b48a}',
    '.bfg-yield-widget .bfg-yield-src{margin-top:.12rem;font-size:.62rem;letter-spacing:.12em;text-transform:uppercase;color:#c7b48a;font-weight:600}',
    '.bfg-yield-widget[data-state="loading"] .bfg-yield-px,.bfg-yield-widget[data-state="error"] .bfg-yield-px{color:#c9cfdb}',
    '.bfg-yield-widget[data-state="stale"] .bfg-yield-src{opacity:.8}',
    '.bfg-yield-widget.is-10y-only .bfg-yield-item[data-tenor="2Y"]{display:none}',
    '@media (min-width:761px){.bfg-yield-widget .bfg-yield-item[data-tenor="2Y"]{display:none}}',
    '.bfg-yield-widget.is-crowded{display:none}',
    '@media (max-width:720px){.bfg-yield-widget .bfg-yield-src{display:none}.bfg-yield-widget{padding-right:.65rem;margin-right:.55rem}}',
    '@media (max-width:520px){.bfg-yield-widget{display:none}}'
  ].join('');

  function emptyTenor() {
    return {
      price: null,
      shown: null,
      prevDay: null,
      ts: null,
      haveTrade: false,
      snapshotDone: false,
      lastTradeTs: 0,
      flashTimer: null
    };
  }

  var state = {
    el: null,
    tenors: {'2Y': emptyTenor(), '10Y': emptyTenor()},
    lastUpdate: 0,
    ws: null,
    failCount: 0,
    connectTimer: null,
    ctxTimer: null,
    staleTimer: null,
    layoutTimer: null,
    stopped: false
  };

  function injectCss() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  function fmtYield(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '…';
    return n.toFixed(2) + '%';
  }

  function fmtPct(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    var abs = Math.abs(n);
    var txt = (abs % 1 === 0 ? abs.toFixed(0) : abs.toFixed(1)) + 'bp';
    if (n > 0) return '▲' + txt;
    if (n < 0) return '▼' + txt;
    return '0bp';
  }

  function changePct(price, prev) {
    if (typeof price !== 'number' || !isFinite(price) || typeof prev !== 'number' || !isFinite(prev) || prev === 0) {
      return null;
    }
    return Math.round((price - prev) * 1000) / 10; // basis points
  }

  function changeClass(pct) {
    if (typeof pct !== 'number' || !isFinite(pct) || pct === 0) return 'bfg-yield-flat';
    return pct > 0 ? 'bfg-yield-up' : 'bfg-yield-down';
  }

  function fmtCt(ts) {
    var d = ts ? new Date(ts * 1000) : new Date();
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(d);
    var map = {};
    parts.forEach(function (p) { map[p.type] = p.value; });
    return map.hour + ':' + map.minute + ':' + map.second + ' CT';
  }

  function hidden() {
    return typeof document.hidden === 'boolean' && document.hidden;
  }

  function titleFor() {
    var bits = ['Live U.S. Treasury yields.', 'Research, not advice.'];
    var latest = 0;
    var i;
    for (i = 0; i < TENORS.length; i++) {
      var t = state.tenors[TENORS[i].id];
      if (t && t.ts && t.ts > latest) latest = t.ts;
    }
    if (latest) bits.push('Updated ' + fmtCt(latest) + '.');
    bits.push('Change is versus the prior day.');
    return bits.join(' ');
  }

  function ariaFor() {
    var parts = ['U.S. Treasury yields'];
    var show2 = state.el && !state.el.classList.contains('is-10y-only');
    var i;
    for (i = 0; i < TENORS.length; i++) {
      var id = TENORS[i].id;
      if (id === '2Y' && !show2) continue;
      var t = state.tenors[id];
      if (!t || typeof t.price !== 'number') continue;
      var bit = (id === '2Y' ? '2-year ' : '10-year ') + fmtYield(t.price);
      var pct = changePct(t.price, t.prevDay);
      if (typeof pct === 'number') bit += ', ' + fmtPct(pct).replace('bp',' basis points') + ' versus the prior day';
      parts.push(bit);
    }
    var latest = 0;
    for (i = 0; i < TENORS.length; i++) {
      var tt = state.tenors[TENORS[i].id];
      if (tt && tt.ts && tt.ts > latest) latest = tt.ts;
    }
    if (latest) parts.push('updated ' + fmtCt(latest));
    return parts.join(', ');
  }

  function mount() {
    var brand = document.querySelector('header.site a.brand');
    if (!brand) return null;
    if (document.querySelector('.bfg-yield-widget')) {
      return document.querySelector('.bfg-yield-widget');
    }
    var el = document.createElement('div');
    el.className = 'bfg-yield-widget';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('data-state', 'loading');
    el.innerHTML =
      '<div class="bfg-yield-line">' +
        '<span class="bfg-yield-item" data-tenor="2Y">' +
          '<span class="bfg-yield-sym">2Y</span>' +
          '<span class="bfg-yield-px">…</span>' +
          '<span class="bfg-yield-chg bfg-yield-flat" hidden></span>' +
        '</span>' +
        '<span class="bfg-yield-item" data-tenor="10Y">' +
          '<span class="bfg-yield-sym">10Y</span>' +
          '<span class="bfg-yield-px">…</span>' +
          '<span class="bfg-yield-chg bfg-yield-flat" hidden></span>' +
        '</span>' +
      '</div>' +
      '<div class="bfg-yield-src">US YIELDS</div>';
    el.title = titleFor();
    el.setAttribute('aria-label', 'U.S. Treasury yields, live');
    brand.insertAdjacentElement('beforebegin', el);
    return el;
  }

  function flashPx(item, next, prevShown) {
    var px = item.querySelector('.bfg-yield-px');
    if (!px) return;
    px.classList.remove('bfg-yield-flash-up', 'bfg-yield-flash-down');
    if (typeof prevShown !== 'number' || typeof next !== 'number') return;
    var a = prevShown.toFixed(2);
    var b = next.toFixed(2);
    if (a === b) return;
    px.classList.add(Number(b) > Number(a) ? 'bfg-yield-flash-up' : 'bfg-yield-flash-down');
    var tenor = item.getAttribute('data-tenor');
    var st = state.tenors[tenor];
    if (st && st.flashTimer) clearTimeout(st.flashTimer);
    var timer = setTimeout(function () {
      px.classList.remove('bfg-yield-flash-up', 'bfg-yield-flash-down');
    }, 450);
    if (st) st.flashTimer = timer;
  }

  function renderTenor(el, id) {
    var item = el.querySelector('.bfg-yield-item[data-tenor="' + id + '"]');
    var st = state.tenors[id];
    if (!item || !st || typeof st.price !== 'number') return;
    var px = item.querySelector('.bfg-yield-px');
    var chg = item.querySelector('.bfg-yield-chg');
    flashPx(item, st.price, st.shown);
    px.textContent = fmtYield(st.price);
    var pct = changePct(st.price, st.prevDay);
    if (typeof pct === 'number' && isFinite(pct)) {
      chg.hidden = false;
      chg.className = 'bfg-yield-chg ' + changeClass(pct);
      chg.textContent = fmtPct(pct);
    } else {
      chg.hidden = true;
      chg.textContent = '';
    }
    st.shown = st.price;
  }

  function hasAnyPrice() {
    return typeof state.tenors['10Y'].price === 'number' || typeof state.tenors['2Y'].price === 'number';
  }

  function render(el, opts) {
    if (!el) return;
    opts = opts || {};
    renderTenor(el, '2Y');
    renderTenor(el, '10Y');
    if (hasAnyPrice()) {
      if (!opts.keepStale) el.setAttribute('data-state', 'live');
      el.title = titleFor();
      el.setAttribute('aria-label', ariaFor());
    }
    scheduleLayout(el);
  }

  function applyPrice(el, id, price, ts, fromTrade) {
    var st = state.tenors[id];
    if (!st) return;
    price = Number(price);
    if (!isFinite(price) || price <= 0) return;
    st.price = price;
    if (ts) st.ts = ts;
    else st.ts = Math.floor(Date.now() / 1000);
    if (fromTrade) st.haveTrade = true;
    state.lastUpdate = Date.now();
    render(el);
  }

  function scheduleLayout(el) {
    if (state.layoutTimer) clearTimeout(state.layoutTimer);
    state.layoutTimer = setTimeout(function () { applyLayout(el); }, 30);
  }

  function visibleHeaderParts(bar) {
    var out = [];
    var i;
    for (i = 0; i < bar.children.length; i++) {
      var node = bar.children[i];
      var style = window.getComputedStyle ? window.getComputedStyle(node) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden')) continue;
      var r = node.getBoundingClientRect();
      if (r.height < 1) continue;
      out.push({node: node, rect: r});
    }
    return out;
  }

  function barOverflows(bar) {
    if (!bar) return false;
    if (bar.scrollWidth > bar.clientWidth + 2) return true;
    var barRect = bar.getBoundingClientRect();
    var parts = visibleHeaderParts(bar);
    var i;
    var j;
    // Use content width (scrollWidth), not the possibly shrunk flex
    // box, so text that paints into a neighbor counts as overflow.
    for (i = 0; i < parts.length; i++) {
      var left = parts[i].rect.left;
      var right = left + parts[i].node.scrollWidth;
      if (right > barRect.right + 2) return true;
      for (j = 0; j < parts.length; j++) {
        if (i === j) continue;
        var other = parts[j].rect;
        if (other.left >= left - 1 && right > other.left + 2 &&
            parts[i].rect.top < other.bottom - 1 && parts[i].rect.bottom > other.top + 1) {
          return true;
        }
      }
    }
    return false;
  }

  function applyLayout(el) {
    if (!el) return;
    var width = window.innerWidth || document.documentElement.clientWidth || 0;
    el.classList.remove('is-crowded');
    if (width <= WIDGET_HIDE_PX) return;
    var bar = el.closest('.hbar') || el.parentElement;
    var navVisible = width > 760;
    // Full nav is visible above 760px; the header wrap is only 1120px
    // wide, so 2Y and 10Y together do not fit cleanly with the logo,
    // BTC widget, and nav. Show 10Y only on those widths.
    if (navVisible) {
      el.classList.add('is-10y-only');
      void el.offsetWidth;
      if (barOverflows(bar) && width < CROWD_HIDE_BELOW) {
        el.classList.add('is-crowded');
      }
    } else {
      el.classList.remove('is-10y-only');
      void el.offsetWidth;
      if (barOverflows(bar)) {
        el.classList.add('is-10y-only');
        void el.offsetWidth;
        if (barOverflows(bar)) el.classList.add('is-crowded');
      }
    }
    el.setAttribute('aria-label', ariaFor());
  }

  function closeWs() {
    if (state.connectTimer) {
      clearTimeout(state.connectTimer);
      state.connectTimer = null;
    }
    if (state.ws) {
      try {
        state.ws.onclose = null;
        state.ws.onerror = null;
        state.ws.onmessage = null;
        state.ws.close();
      } catch (e) {}
      state.ws = null;
    }
  }

  function stopCtx() {
    if (state.ctxTimer) {
      clearInterval(state.ctxTimer);
      state.ctxTimer = null;
    }
  }

  function stopStale() {
    if (state.staleTimer) {
      clearInterval(state.staleTimer);
      state.staleTimer = null;
    }
  }

  function stopAll() {
    closeWs();
    stopCtx();
    stopStale();
  }

  function markStale(el) {
    if (!el || !hasAnyPrice()) return;
    if (Date.now() - state.lastUpdate < STALE_MS) return;
    el.setAttribute('data-state', 'stale');
    el.title = titleFor();
  }

  function startStaleWatch(el) {
    stopStale();
    state.staleTimer = setInterval(function () {
      if (hidden() || state.stopped) return;
      markStale(el);
    }, 2000);
  }

  function tenorFromCoin(coin) {
    if (!coin) return null;
    var i;
    for (i = 0; i < TENORS.length; i++) {
      if (coin === TENORS[i].coin || coin === TENORS[i].id) return TENORS[i].id;
    }
    return null;
  }

  function tradeTimeMs(d) {
    var t = Number(d && (d.time || d.timestamp));
    if (!isFinite(t) || t <= 0) return 0;
    if (t > 1e14) return Math.floor(t / 1000);
    if (t > 1e11) return Math.floor(t);
    if (t > 1e9) return Math.floor(t * 1000);
    return 0;
  }

  function tradeIsFresh(tms) {
    if (!tms) return false;
    return (Date.now() - tms) <= FRESH_TRADE_MS;
  }

  function applyTrade(el, id, trade, fromSnapshot, marked) {
    var st = state.tenors[id];
    if (!st) return;
    var price = Number(trade && (trade.px || trade.price));
    if (!isFinite(price) || price <= 0) return;
    var tms = tradeTimeMs(trade);
    if (tms && tms <= st.lastTradeTs) return;
    if (tms) st.lastTradeTs = tms;
    var ts = tms ? Math.floor(tms / 1000) : Math.floor(Date.now() / 1000);
    var fresh = tradeIsFresh(tms);
    if (fromSnapshot) {
      st.snapshotDone = true;
      // Show the newest snapshot print, but only prefer trades over
      // mids when that print is fresh. After a session close the
      // first batch can be hours old; the mid is the better figure.
      applyPrice(el, id, price, ts, fresh);
    } else if (fresh || st.haveTrade) {
      applyPrice(el, id, price, ts, true);
    } else {
      applyPrice(el, id, price, ts, false);
    }
    if (marked && (fresh || !st.price)) marked();
    else if (marked && hasAnyPrice()) marked();
  }

  function applyMid(el, id, price, tsMs, marked) {
    var st = state.tenors[id];
    if (!st) return;
    if (st.haveTrade) return;
    price = Number(price);
    if (!isFinite(price) || price <= 0) return;
    var ts = tsMs ? Math.floor(Number(tsMs) / (Number(tsMs) > 1e11 ? 1000 : 1)) : Math.floor(Date.now() / 1000);
    applyPrice(el, id, price, ts, false);
    if (marked) marked();
  }

  function applyMidsMap(el, mids, marked) {
    if (!mids) return;
    var i;
    for (i = 0; i < TENORS.length; i++) {
      var coin = TENORS[i].coin;
      var id = TENORS[i].id;
      var raw = mids[coin];
      if (raw == null) raw = mids[id];
      if (raw != null) applyMid(el, id, raw, null, marked);
    }
  }

  function applyBook(el, coin, data, marked) {
    var id = tenorFromCoin(coin || (data && data.coin));
    if (!id || !data || !data.levels) return;
    var bids = data.levels[0] || [];
    var asks = data.levels[1] || [];
    if (!bids[0] || !asks[0]) return;
    var bid = Number(bids[0].px);
    var ask = Number(asks[0].px);
    if (!isFinite(bid) || !isFinite(ask) || bid <= 0 || ask <= 0) return;
    applyMid(el, id, (bid + ask) / 2, data.time, marked);
  }

  function fetchCtxs(el) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', INFO_URL, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 8000;
    xhr.onload = function () {
      if (xhr.status !== 200) return;
      try {
        var data = JSON.parse(xhr.responseText);
        if (!data || !data[0] || !data[1]) return;
        var univ = data[0].universe || [];
        var ctxs = data[1];
        var i;
        for (i = 0; i < univ.length; i++) {
          var name = univ[i] && univ[i].name;
          var id = tenorFromCoin(name);
          if (!id) continue;
          var ctx = ctxs[i] || {};
          var prev = Number(ctx.prevDayPx);
          if (isFinite(prev) && prev > 0) state.tenors[id].prevDay = prev;
          var mid = Number(ctx.midPx || ctx.markPx || ctx.oraclePx);
          if (!state.tenors[id].haveTrade && isFinite(mid) && mid > 0) {
            applyMid(el, id, mid, Date.now(), null);
          } else if (typeof state.tenors[id].price === 'number') {
            render(el, {keepStale: true});
          }
        }
      } catch (e) { /* keep last good values */ }
    };
    xhr.send(JSON.stringify({type: 'metaAndAssetCtxs', dex: 'para'}));
  }

  function startCtx(el) {
    fetchCtxs(el);
    stopCtx();
    state.ctxTimer = setInterval(function () {
      if (hidden() || state.stopped) return;
      fetchCtxs(el);
    }, CTX_REFRESH_MS);
  }

  function retryWs(el) {
    if (hidden() || state.stopped) return;
    state.failCount += 1;
    var wait = Math.min(8000, 400 * state.failCount);
    state.connectTimer = setTimeout(function () {
      if (hidden() || state.stopped) return;
      startWs(el);
    }, wait);
  }

  function startWs(el) {
    closeWs();
    var ws;
    try { ws = new WebSocket(WS_URL); } catch (e) { retryWs(el); return; }
    var gotTick = false;
    state.ws = ws;
    state.connectTimer = setTimeout(function () {
      if (!gotTick && state.ws === ws) {
        // Keep last values; try the socket again.
        retryWs(el);
      }
    }, CONNECT_WAIT_MS);
    function marked() {
      if (!gotTick) {
        gotTick = true;
        state.failCount = 0;
        if (state.connectTimer) {
          clearTimeout(state.connectTimer);
          state.connectTimer = null;
        }
      }
    }
    ws.onopen = function () {
      try {
        var i;
        for (i = 0; i < TENORS.length; i++) {
          var coin = TENORS[i].coin;
          state.tenors[TENORS[i].id].snapshotDone = false;
          ws.send(JSON.stringify({method: 'subscribe', subscription: {type: 'trades', coin: coin}}));
          ws.send(JSON.stringify({method: 'subscribe', subscription: {type: 'l2Book', coin: coin}}));
        }
        ws.send(JSON.stringify({method: 'subscribe', subscription: {type: 'allMids', dex: 'para'}}));
      } catch (e) {
        retryWs(el);
      }
    };
    ws.onerror = function () { /* onclose handles it */ };
    ws.onclose = function () {
      if (state.ws === ws) state.ws = null;
      if (hidden() || state.stopped) return;
      retryWs(el);
    };
    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || !msg.channel) return;

      if (msg.channel === 'trades' && msg.data && msg.data.length) {
        var coin = msg.data[0].coin || (msg.data[0] && msg.data[0].s);
        var id = tenorFromCoin(coin);
        // If the payload has mixed coins, split by coin.
        var byCoin = {};
        var k;
        for (k = 0; k < msg.data.length; k++) {
          var row = msg.data[k];
          var rid = tenorFromCoin(row.coin || row.s) || id;
          if (!rid) continue;
          if (!byCoin[rid]) byCoin[rid] = [];
          byCoin[rid].push(row);
        }
        var rid;
        for (rid in byCoin) {
          if (!Object.prototype.hasOwnProperty.call(byCoin, rid)) continue;
          var rows = byCoin[rid].slice().sort(function (a, b) {
            return tradeTimeMs(a) - tradeTimeMs(b);
          });
          var st = state.tenors[rid];
          if (!st.snapshotDone) {
            applyTrade(el, rid, rows[rows.length - 1], true, marked);
            continue;
          }
          var j;
          for (j = 0; j < rows.length; j++) {
            applyTrade(el, rid, rows[j], false, marked);
          }
        }
        if (hasAnyPrice()) marked();
        return;
      }

      if (msg.channel === 'allMids') {
        var payload = msg.data || {};
        var mids = payload.mids ? payload.mids : payload;
        applyMidsMap(el, mids, marked);
        return;
      }

      if (msg.channel === 'l2Book' && msg.data) {
        applyBook(el, msg.data.coin, msg.data, marked);
      }
    };
  }

  function onVisibility(el) {
    if (hidden()) {
      closeWs();
      stopCtx();
      return;
    }
    state.failCount = 0;
    startCtx(el);
    startWs(el);
  }

  function start() {
    injectCss();
    var el = mount();
    if (!el) return;
    state.el = el;
    startCtx(el);
    startWs(el);
    startStaleWatch(el);
    document.addEventListener('visibilitychange', function () { onVisibility(el); });
    window.addEventListener('resize', function () { scheduleLayout(el); });
    // Recheck after the BTC widget mounts and fills, which widens the header.
    [100, 300, 800, 1600, 3000, 5000].forEach(function (ms) {
      setTimeout(function () { applyLayout(el); }, ms);
    });
    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(function () { scheduleLayout(el); });
      var bar = el.closest('.hbar');
      if (bar) ro.observe(bar);
      ro.observe(el);
      var watchBtc = function () {
        var btc = document.querySelector('.bfg-btc-widget');
        if (btc) ro.observe(btc);
      };
      watchBtc();
      setTimeout(watchBtc, 800);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
