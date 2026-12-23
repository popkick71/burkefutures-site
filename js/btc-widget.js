/**
 * BFG Trading — compact live BTC price for the site header.
 * Inserts itself to the right of the "BFG Trading / Burke Futures" logo
 * and to the left of the Research link.
 *
 * Source order: see SOURCE_ORDER. All sources display as "BTC/USD".
 *
 * Change the first item in SOURCE_ORDER to switch the default:
 *   coinbase | hyperliquid | pyth | kalshi
 *
 * Visible line: BTC $60,221 -$1,667.00
 * plus a small source label.
 */
(function () {
  if (window.__bfgBtcWidget) return;
  window.__bfgBtcWidget = true;

  var SOURCE_ORDER = ['coinbase', 'hyperliquid', 'pyth', 'kalshi'];

  var KALSHI_ENDPOINT = 'https://bfg-forms.db-e82.workers.dev/api/btc.php';
  var PYTH_TOKEN_ENDPOINT = '/api/pyth-token.php';
  var PYTH_CHANGE_ENDPOINT = '/api/pyth-change.php';
  var KALSHI_REFRESH_MS = 1000;
  var STYLE_ID = 'bfg-btc-widget-css';
  var PYTH_FEED_ID = 1;
  var PYTH_WS = [
    'wss://pyth-lazer-0.dourolabs.app/v1/stream',
    'wss://pyth-lazer-1.dourolabs.app/v1/stream',
    'wss://pyth-lazer-2.dourolabs.app/v1/stream'
  ];
  var PYTH_CHANNELS = ['real_time', 'fixed_rate@200ms', 'fixed_rate@1000ms'];
  var COINBASE_WS = 'wss://ws-feed.exchange.coinbase.com';
  var KRAKEN_WS = 'wss://ws.kraken.com/v2';
  var HL_WS = 'wss://api.hyperliquid.xyz/ws';
  var HL_INFO = 'https://api.hyperliquid.xyz/info';
  var HL_STALE_MS = 2000;

  var CSS = [
    '.bfg-btc-widget{display:flex;flex-direction:column;justify-content:center;margin-left:.85rem;margin-right:auto;padding-left:.85rem;border-left:1px solid #2d4669;min-width:0;flex:0 1 auto;color:#e8e2d4;font-family:var(--sans,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif);line-height:1.15;text-decoration:none;white-space:nowrap}',
    '.bfg-btc-widget .bfg-btc-line{display:flex;align-items:baseline;gap:.4rem;font-size:.82rem;font-weight:600;letter-spacing:.02em;color:#fff}',
    '.bfg-btc-widget .bfg-btc-sym{color:#c7b48a;letter-spacing:.08em;font-size:.78rem}',
    '.bfg-btc-widget .bfg-btc-px{font-variant-numeric:tabular-nums;font-feature-settings:"tnum";transition:color .25s ease}',
    '.bfg-btc-widget .bfg-btc-px.bfg-btc-flash-up{color:#7ee08a}',
    '.bfg-btc-widget .bfg-btc-px.bfg-btc-flash-down{color:#f0a090}',
    '.bfg-btc-widget .bfg-btc-chg{font-weight:700;font-size:.78rem;font-variant-numeric:tabular-nums}',
    '.bfg-btc-widget .bfg-btc-up{color:#7ee08a}',
    '.bfg-btc-widget .bfg-btc-down{color:#f0a090}',
    '.bfg-btc-widget .bfg-btc-flat{color:#c7b48a}',
    '.bfg-btc-widget .bfg-btc-src{margin-top:.12rem;font-size:.62rem;letter-spacing:.12em;text-transform:uppercase;color:#c7b48a;font-weight:600}',
    '.bfg-btc-widget[data-state="loading"] .bfg-btc-px,.bfg-btc-widget[data-state="error"] .bfg-btc-px{color:#c9cfdb}',
    '@media (max-width:720px){.bfg-btc-widget .bfg-btc-src{display:none}.bfg-btc-widget{padding-left:.65rem;margin-left:.55rem}}',
    '@media (max-width:520px){.bfg-btc-widget{display:none}}'
  ].join('');

  var SOURCE_LABEL = {
    coinbase: 'BTC/USD',
    kraken: 'BTC/USD',
    hyperliquid: 'BTC/USD',
    pyth: 'BTC/USD',
    kalshi: 'BTC/USD'
  };

  var state = {
    el: null,
    source: null,
    sourceIndex: 0,
    lastPrice: null,
    lastShown: null,
    prevHour: null,
    prev24h: null,
    kalshiTimer: null,
    ws: null,
    wsHost: 0,
    wsChannel: 0,
    failCount: 0,
    token: null,
    tokenTimer: null,
    flashTimer: null,
    connectTimer: null,
    hlChangeTimer: null,
    hlSnapshotDone: false,
    hlHaveTrade: false,
    hlLastTradeTs: 0,
    stopped: false
  };

  function injectCss() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  function fmtPrice(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function fmtChg(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    var abs = Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
    if (n > 0) return '+$' + abs;
    if (n < 0) return '-$' + abs;
    return '$0.00';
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

  function changeClass(pct) {
    if (typeof pct !== 'number' || !isFinite(pct) || pct === 0) return 'bfg-btc-flat';
    return pct > 0 ? 'bfg-btc-up' : 'bfg-btc-down';
  }

  function sourceName(source) {
    return SOURCE_LABEL[source] || 'live';
  }

  function titleFor(data) {
    var bits;
    if (data && data.source && SOURCE_LABEL[data.source]) {
      bits = ['Live BTC/USD.', 'Research, not advice.'];
    } else {
      bits = ['Live Bitcoin price.', 'Research, not advice.'];
    }
    if (data && data.ts) bits.push('Updated ' + fmtCt(data.ts) + '.');
    if (data && typeof data.change_24h_pct === 'number') {
      bits.push('Change is versus the close 24 hours earlier.');
    }
    return bits.join(' ');
  }

  function setSourceLabel(el, source) {
    var src = el.querySelector('.bfg-btc-src');
    if (!src) return;
    src.textContent = source && SOURCE_LABEL[source] ? SOURCE_LABEL[source] : '…';
  }

  function mount() {
    var brand = document.querySelector('header.site a.brand');
    if (!brand) return null;
    if (document.querySelector('.bfg-btc-widget')) {
      return document.querySelector('.bfg-btc-widget');
    }
    var el = document.createElement('div');
    el.className = 'bfg-btc-widget';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('data-state', 'loading');
    el.innerHTML =
      '<div class="bfg-btc-line">' +
        '<span class="bfg-btc-sym">BTC</span>' +
        '<span class="bfg-btc-px">…</span>' +
        '<span class="bfg-btc-chg bfg-btc-flat" hidden></span>' +
      '</div>' +
      '<div class="bfg-btc-src">…</div>';
    el.title = titleFor(null);
    el.setAttribute('aria-label', 'Bitcoin, live price');
    brand.insertAdjacentElement('afterend', el);
    return el;
  }

  function flashPrice(el, next, prevShown) {
    var px = el.querySelector('.bfg-btc-px');
    if (!px) return;
    px.classList.remove('bfg-btc-flash-up', 'bfg-btc-flash-down');
    if (typeof prevShown !== 'number' || typeof next !== 'number') return;
    var a = Math.round(prevShown);
    var b = Math.round(next);
    if (a === b) return;
    px.classList.add(b > a ? 'bfg-btc-flash-up' : 'bfg-btc-flash-down');
    if (state.flashTimer) clearTimeout(state.flashTimer);
    state.flashTimer = setTimeout(function () {
      px.classList.remove('bfg-btc-flash-up', 'bfg-btc-flash-down');
    }, 450);
  }

  function withComputedChange(data) {
    var out = {};
    var k;
    for (k in data) if (Object.prototype.hasOwnProperty.call(data, k)) out[k] = data[k];
    if (typeof out.prev_hour_close !== 'number' && typeof state.prevHour === 'number') {
      out.prev_hour_close = state.prevHour;
    }
    if (typeof out.prev_24h_close !== 'number' && typeof state.prev24h === 'number') {
      out.prev_24h_close = state.prev24h;
    }
    if (typeof out.price === 'number') {
      if (typeof out.prev_hour_close === 'number' && out.prev_hour_close !== 0) {
        out.change_1h = Math.round((out.price - out.prev_hour_close) * 100) / 100;
        out.change_1h_pct = Math.round(((out.price - out.prev_hour_close) / out.prev_hour_close) * 10000) / 100;
      }
      if (typeof out.change_24h !== 'number' && typeof out.prev_24h_close === 'number') {
        out.change_24h = Math.round((out.price - out.prev_24h_close) * 100) / 100;
      }
      if (typeof out.change_24h !== 'number' && typeof out.change_24h_pct === 'number' && isFinite(out.change_24h_pct)) {
        out.change_24h = Math.round((out.price * out.change_24h_pct / 100) * 100) / 100;
      }
      if (typeof out.change_24h_pct !== 'number' && typeof out.prev_24h_close === 'number' && out.prev_24h_close !== 0) {
        out.change_24h_pct = Math.round(((out.price - out.prev_24h_close) / out.prev_24h_close) * 10000) / 100;
      }
    }
    return out;
  }

  function render(el, data) {
    if (!el || !data || typeof data.price !== 'number') return;
    data = withComputedChange(data);
    var px = el.querySelector('.bfg-btc-px');
    var chg = el.querySelector('.bfg-btc-chg');
    flashPrice(el, data.price, state.lastShown);
    px.textContent = fmtPrice(data.price);
    var chgAmt = data.change_24h;
    if (typeof chgAmt === 'number' && isFinite(chgAmt)) {
      chg.hidden = false;
      chg.className = 'bfg-btc-chg ' + changeClass(chgAmt);
      chg.textContent = fmtChg(chgAmt);
    } else {
      chg.hidden = true;
      chg.textContent = '';
    }
    el.setAttribute('data-state', data.stale ? 'stale' : 'live');
    setSourceLabel(el, data.source);
    el.title = titleFor(data);
    var aria = 'Bitcoin, ' + sourceName(data.source) + ', ' + fmtPrice(data.price);
    if (typeof chgAmt === 'number' && isFinite(chgAmt)) {
      aria += ', ' + fmtChg(chgAmt) + ' over 24 hours';
    }
    if (data.ts) aria += ', updated ' + fmtCt(data.ts);
    el.setAttribute('aria-label', aria);
    state.lastPrice = data.price;
    state.lastShown = data.price;
    if (typeof data.prev_hour_close === 'number') state.prevHour = data.prev_hour_close;
    if (typeof data.prev_24h_close === 'number') state.prev24h = data.prev_24h_close;
    state.source = data.source || state.source;
  }

  function hidden() {
    return typeof document.hidden === 'boolean' && document.hidden;
  }

  function stopKalshi() {
    if (state.kalshiTimer) {
      clearInterval(state.kalshiTimer);
      state.kalshiTimer = null;
    }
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
    if (state.tokenTimer) {
      clearTimeout(state.tokenTimer);
      state.tokenTimer = null;
    }
  }

  function stopHlChange() {
    if (state.hlChangeTimer) {
      clearInterval(state.hlChangeTimer);
      state.hlChangeTimer = null;
    }
  }

  function stopAll() {
    closeWs();
    stopKalshi();
    stopHlChange();
  }

  function currentSource() {
    return SOURCE_ORDER[state.sourceIndex] || 'kalshi';
  }

  function fallback(el) {
    if (state.sourceIndex < SOURCE_ORDER.length - 1) {
      state.sourceIndex += 1;
      state.failCount = 0;
      startSource(el);
      return;
    }
    startKalshi(el);
  }

  function retryOrFallback(el) {
    if (hidden() || state.stopped) return;
    state.failCount += 1;
    if (state.failCount >= 3) {
      fallback(el);
      return;
    }
    var wait = 400 * state.failCount;
    state.connectTimer = setTimeout(function () {
      if (hidden() || state.stopped) return;
      startSource(el);
    }, wait);
  }

  function attachWs(el, ws, onOpen) {
    closeWs();
    state.ws = ws;
    var gotTick = false;
    state.connectTimer = setTimeout(function () {
      if (!gotTick && state.ws === ws) retryOrFallback(el);
    }, 8000);
    ws.onopen = function () {
      try { if (onOpen) onOpen(ws); } catch (e) { retryOrFallback(el); }
    };
    ws.onerror = function () { /* onclose handles it */ };
    ws.onclose = function () {
      if (state.ws === ws) state.ws = null;
      if (hidden() || state.stopped) return;
      retryOrFallback(el);
    };
    return function marked() {
      if (!gotTick) {
        gotTick = true;
        state.failCount = 0;
        if (state.connectTimer) {
          clearTimeout(state.connectTimer);
          state.connectTimer = null;
        }
      }
    };
  }

  function tickKalshi(el) {
    if (hidden() || state.stopped) return;
    var xhr = new XMLHttpRequest();
    xhr.open('GET', KALSHI_ENDPOINT, true);
    xhr.timeout = 8000;
    xhr.onload = function () {
      if (xhr.status !== 200) return;
      try {
        var data = JSON.parse(xhr.responseText);
        if (data && typeof data.price === 'number') {
          data.source = 'kalshi';
          render(el, data);
        }
      } catch (e) { /* keep last good value */ }
    };
    xhr.send();
  }

  function startKalshi(el) {
    closeWs();
    stopKalshi();
    state.source = 'kalshi';
    setSourceLabel(el, 'kalshi');
    tickKalshi(el);
    state.kalshiTimer = setInterval(function () { tickKalshi(el); }, KALSHI_REFRESH_MS);
  }

  function loadJson(url, timeout, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.timeout = timeout || 8000;
    xhr.onload = function () {
      var data = null;
      try { data = JSON.parse(xhr.responseText); } catch (e) { data = null; }
      cb(xhr.status, data);
    };
    xhr.onerror = function () { cb(0, null); };
    xhr.ontimeout = function () { cb(0, null); };
    xhr.send();
  }

  function startCoinbase(el) {
    var ws;
    try { ws = new WebSocket(COINBASE_WS); } catch (e) { fallback(el); return; }
    var marked = attachWs(el, ws, function () {
      ws.send(JSON.stringify({
        type: 'subscribe',
        product_ids: ['BTC-USD'],
        channels: ['ticker']
      }));
    });
    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || (msg.type !== 'ticker' && msg.type !== 'match' && msg.type !== 'last_match')) return;
      var price = Number(msg.price);
      if (!isFinite(price) || price <= 0) return;
      var data = {price: price, source: 'coinbase'};
      if (msg.time) {
        var t = Date.parse(msg.time);
        if (!isNaN(t)) data.ts = Math.floor(t / 1000);
      } else {
        data.ts = Math.floor(Date.now() / 1000);
      }
      var open = Number(msg.open_24h);
      if (isFinite(open) && open > 0) {
        data.prev_24h_close = open;
        data.change_24h = Math.round((price - open) * 100) / 100;
        data.change_24h_pct = Math.round(((price - open) / open) * 10000) / 100;
      }
      marked();
      render(el, data);
    };
  }

  function startKraken(el) {
    var ws;
    try { ws = new WebSocket(KRAKEN_WS); } catch (e) { fallback(el); return; }
    var marked = attachWs(el, ws, function () {
      ws.send(JSON.stringify({
        method: 'subscribe',
        params: {channel: 'ticker', symbol: ['BTC/USD']}
      }));
    });
    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || msg.channel !== 'ticker' || !msg.data || !msg.data[0]) return;
      var d = msg.data[0];
      var price = Number(d.last);
      if (!isFinite(price) || price <= 0) return;
      var data = {price: price, source: 'kraken'};
      if (d.timestamp) {
        var t = Date.parse(d.timestamp);
        if (!isNaN(t)) data.ts = Math.floor(t / 1000);
      } else {
        data.ts = Math.floor(Date.now() / 1000);
      }
      if (typeof d.change_pct === 'number' && isFinite(d.change_pct)) {
        data.change_24h_pct = Math.round(d.change_pct * 100) / 100;
      }
      marked();
      render(el, data);
    };
  }

  function hlTradeTimeMs(d) {
    var t = Number(d && (d.time || d.timestamp));
    if (!isFinite(t) || t <= 0) return 0;
    if (t > 1e14) return Math.floor(t / 1000);
    if (t > 1e11) return Math.floor(t);
    if (t > 1e9) return Math.floor(t * 1000);
    return 0;
  }

  function applyHlTrade(el, trade, marked, fromSnapshot) {
    var price = Number(trade && (trade.px || trade.price));
    if (!isFinite(price) || price <= 0) return false;
    var tms = hlTradeTimeMs(trade);
    if (tms && tms <= state.hlLastTradeTs) return false;
    if (tms) state.hlLastTradeTs = tms;
    state.hlHaveTrade = true;
    var data = {
      price: price,
      source: 'hyperliquid',
      ts: tms ? Math.floor(tms / 1000) : Math.floor(Date.now() / 1000)
    };
    if (marked) marked();
    render(el, data);
    return true;
  }

  function applyHlMid(el, price, tsMs, marked) {
    if (state.hlHaveTrade) return;
    price = Number(price);
    if (!isFinite(price) || price <= 0) return;
    if (marked) marked();
    render(el, {
      price: price,
      source: 'hyperliquid',
      ts: tsMs ? Math.floor(tsMs / 1000) : Math.floor(Date.now() / 1000)
    });
  }

  function fetchHlChange(el) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', HL_INFO, true);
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
          if (!univ[i] || univ[i].name !== 'BTC') continue;
          var prev = Number(ctxs[i] && ctxs[i].prevDayPx);
          if (isFinite(prev) && prev > 0) {
            state.prev24h = prev;
            if (state.lastPrice && state.source === 'hyperliquid') {
              render(el, {price: state.lastPrice, ts: Math.floor(Date.now() / 1000), source: 'hyperliquid'});
            }
          }
          break;
        }
      } catch (e) { /* keep last closes */ }
    };
    xhr.send(JSON.stringify({type: 'metaAndAssetCtxs'}));
  }

  function startHyperliquid(el) {
    stopHlChange();
    state.hlSnapshotDone = false;
    state.hlHaveTrade = false;
    state.hlLastTradeTs = 0;
    fetchHlChange(el);
    state.hlChangeTimer = setInterval(function () {
      if (hidden() || state.stopped || state.source !== 'hyperliquid' && currentSource() !== 'hyperliquid') return;
      fetchHlChange(el);
    }, 60000);
    var ws;
    try { ws = new WebSocket(HL_WS); } catch (e) { fallback(el); return; }
    var marked = attachWs(el, ws, function () {
      ws.send(JSON.stringify({method: 'subscribe', subscription: {type: 'trades', coin: 'BTC'}}));
      ws.send(JSON.stringify({method: 'subscribe', subscription: {type: 'allMids'}}));
      ws.send(JSON.stringify({method: 'subscribe', subscription: {type: 'l2Book', coin: 'BTC'}}));
    });
    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || !msg.channel) return;

      if (msg.channel === 'trades' && msg.data && msg.data.length) {
        var rows = msg.data.slice().sort(function (a, b) {
          return hlTradeTimeMs(a) - hlTradeTimeMs(b);
        });
        var newest = rows[rows.length - 1];
        if (!state.hlSnapshotDone) {
          state.hlSnapshotDone = true;
          var newestTs = hlTradeTimeMs(newest);
          // Use only the latest price from the snapshot. Do not walk
          // through stale earlier trades. If the newest print is old,
          // still show it as the last trade, then wait for live ticks.
          applyHlTrade(el, newest, marked, true);
          return;
        }
        var j;
        for (j = 0; j < rows.length; j++) {
          var ts = hlTradeTimeMs(rows[j]);
          if (ts && ts <= state.hlLastTradeTs) continue;
          applyHlTrade(el, rows[j], marked, false);
        }
        return;
      }

      if (msg.channel === 'allMids') {
        var mids = (msg.data && msg.data.mids) ? msg.data.mids : (msg.data || {});
        applyHlMid(el, mids.BTC || mids.btc, null, marked);
        return;
      }

      if (msg.channel === 'l2Book' && msg.data && msg.data.levels) {
        var bids = msg.data.levels[0] || [];
        var asks = msg.data.levels[1] || [];
        if (bids[0] && asks[0]) {
          var bid = Number(bids[0].px);
          var ask = Number(asks[0].px);
          if (isFinite(bid) && isFinite(ask) && bid > 0 && ask > 0) {
            applyHlMid(el, (bid + ask) / 2, msg.data.time, marked);
          }
        }
      }
    };
  }

  function fetchPythChange(el) {
    loadJson(PYTH_CHANGE_ENDPOINT, 8000, function (status, data) {
      if (status !== 200 || !data) return;
      if (typeof data.prev_hour_close === 'number') state.prevHour = data.prev_hour_close;
      if (typeof data.prev_24h_close === 'number') state.prev24h = data.prev_24h_close;
      if (state.lastPrice && state.source === 'pyth') {
        render(el, {price: state.lastPrice, ts: Math.floor(Date.now() / 1000), source: 'pyth'});
      }
    });
  }

  function parsePythFeed(feed, timestampUs) {
    if (!feed || feed.price == null) return null;
    var expo = typeof feed.exponent === 'number' ? feed.exponent : -8;
    var mant = Number(feed.price);
    if (!isFinite(mant)) return null;
    var price = mant * Math.pow(10, expo);
    if (!isFinite(price) || price <= 0) return null;
    var ts = 0;
    if (feed.feedUpdateTimestamp) ts = Math.floor(Number(feed.feedUpdateTimestamp) / 1e6);
    else if (timestampUs) ts = Math.floor(Number(timestampUs) / 1e6);
    else ts = Math.floor(Date.now() / 1000);
    return {price: price, ts: ts, source: 'pyth'};
  }

  function subscribeMsg(channel) {
    return JSON.stringify({
      type: 'subscribe',
      subscriptionId: 1,
      channel: channel,
      formats: [],
      properties: ['price', 'exponent', 'feedUpdateTimestamp'],
      priceFeedIds: [PYTH_FEED_ID],
      deliveryFormat: 'json',
      parsed: true
    });
  }

  function scheduleTokenRefresh(el, expiresAt) {
    if (state.tokenTimer) clearTimeout(state.tokenTimer);
    var exp = 0;
    if (expiresAt) {
      var parsed = Date.parse(expiresAt);
      if (!isNaN(parsed)) exp = parsed;
    }
    if (!exp) return;
    var wait = exp - Date.now() - 60000;
    if (wait < 5000) wait = 5000;
    state.tokenTimer = setTimeout(function () {
      if (hidden() || state.stopped || currentSource() !== 'pyth') return;
      startPyth(el);
    }, wait);
  }

  function startPyth(el) {
    loadJson(PYTH_TOKEN_ENDPOINT, 8000, function (status, data) {
      if (status !== 200 || !data || !data.access_token) {
        fallback(el);
        return;
      }
      state.token = data.access_token;
      scheduleTokenRefresh(el, data.expires_at);
      fetchPythChange(el);
      var url = PYTH_WS[state.wsHost % PYTH_WS.length];
      var channel = PYTH_CHANNELS[state.wsChannel % PYTH_CHANNELS.length];
      var ws;
      try {
        ws = new WebSocket(url, ['pyth-lazer-auth', state.token]);
      } catch (e) {
        fallback(el);
        return;
      }
      var marked = attachWs(el, ws, function () {
        try { ws.send(subscribeMsg(channel)); } catch (e2) {}
      });
      ws.onmessage = function (ev) {
        var msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (!msg || !msg.type) return;
        if (msg.type === 'subscriptionError' || msg.type === 'error') {
          if (state.wsChannel < PYTH_CHANNELS.length - 1 && ws.readyState === 1) {
            state.wsChannel += 1;
            try { ws.send(subscribeMsg(PYTH_CHANNELS[state.wsChannel])); } catch (e2) {}
          }
          return;
        }
        if (msg.type !== 'streamUpdated' || !msg.parsed || !msg.parsed.priceFeeds) return;
        var feeds = msg.parsed.priceFeeds;
        var i;
        for (i = 0; i < feeds.length; i++) {
          if (feeds[i].priceFeedId !== PYTH_FEED_ID) continue;
          var parsed = parsePythFeed(feeds[i], msg.parsed.timestampUs);
          if (parsed) {
            marked();
            render(el, parsed);
          }
          break;
        }
      };
    });
  }

  function startSource(el) {
    if (hidden() || state.stopped) return;
    stopKalshi();
    var src = currentSource();
    if (src === 'coinbase') startCoinbase(el);
    else if (src === 'kraken') startKraken(el);
    else if (src === 'hyperliquid') startHyperliquid(el);
    else if (src === 'pyth') startPyth(el);
    else startKalshi(el);
  }

  function onVisibility(el) {
    if (hidden()) {
      stopAll();
      return;
    }
    state.failCount = 0;
    startSource(el);
  }

  function start() {
    injectCss();
    var el = mount();
    if (!el) return;
    state.el = el;
    state.sourceIndex = 0;
    startSource(el);
    document.addEventListener('visibilitychange', function () { onVisibility(el); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
