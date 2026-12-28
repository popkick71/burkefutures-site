document.addEventListener('DOMContentLoaded', function () {
  var button = document.querySelector('.navtoggle');
  var nav = document.getElementById('mainnav');
  if (!button || !nav) return;
  button.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    button.setAttribute('aria-expanded', String(open));
  });
});

// Form guard: each on-site form gets a signed timestamp from /lead.php.
// The Worker also verifies the Cloudflare Turnstile response.
document.addEventListener('DOMContentLoaded', function () {
  var forms = document.querySelectorAll('form.onsite');
  Array.prototype.forEach.call(forms, function (form) {
    var input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'bfg_tk';
    form.appendChild(input);
    var done = false;
    var receivedAt = 0;
    var pending = false;
    var status = document.createElement('p');
    status.className = 'form-help';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.hidden = true;
    form.appendChild(status);

    function show(message) {
      status.textContent = message;
      status.hidden = !message;
    }
    function loadToken() {
      done = false;
      input.value = '';
      try {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', 'https://bfg-forms.db-390.workers.dev/lead.php?tk=1&r=' + Date.now(), true);
        xhr.onload = function () {
          if (xhr.status === 200) {
            input.value = String(xhr.responseText || '').trim();
            receivedAt = Date.now();
          }
          done = true;
        };
        xhr.onerror = xhr.ontimeout = function () { done = true; };
        xhr.timeout = 10000;
        xhr.send();
      } catch (e) {
        done = true;
      }
    }
    function turnstileToken() {
      var el = form.querySelector('[name="cf-turnstile-response"]');
      return el ? el.value : '';
    }
    function ready() {
      return done && input.value && (Date.now() - receivedAt >= 3500) && turnstileToken();
    }
    loadToken();

    form.addEventListener('submit', function (ev) {
      if (pending) {
        ev.preventDefault();
        return;
      }
      if (done && input.value && Date.now() - receivedAt > 23 * 60 * 60 * 1000) loadToken();
      if (ready()) {
        show('');
        return;
      }
      ev.preventDefault();
      pending = true;
      show('Verifying your submission…');
      var started = Date.now();
      var timer = setInterval(function () {
        if (ready()) {
          clearInterval(timer);
          pending = false;
          show('');
          form.submit();
        } else if (Date.now() - started > 15000) {
          clearInterval(timer);
          pending = false;
          if (done && !input.value) loadToken();
          show('The security check has not completed. Please complete the check and try again, or email db@burkefutures.com.');
        }
      }, 200);
    });

    window.addEventListener('pageshow', function (ev) {
      if (!ev.persisted) return;
      loadToken();
      try {
        if (window.turnstile) {
          var widget = form.querySelector('.cf-turnstile');
          if (widget) window.turnstile.reset(widget);
        }
      } catch (e) {}
    });
  });
});


// Crop trailing empty space in the header logo SVG so the gap from the
// wordmark to the BTC divider matches the gap from the yields divider
// to the globe. The inline viewBox is wider than the ink.
(function () {
  var svg = document.querySelector('header.site a.brand svg');
  if (!svg || !svg.getBBox) return;
  function tighten() {
    try {
      var box = svg.getBBox();
      var right = box.x + box.width;
      if (!(right > 1 && right < 260)) return;
      svg.setAttribute('viewBox', '0 0 ' + right + ' 52');
    } catch (e) {}
  }
  tighten();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      tighten();
      try { window.dispatchEvent(new Event('resize')); } catch (e) {}
    }).catch(function () {});
  }
})();

// Live BTC nav widget (Pyth BTC/USD stream, Kalshi fallback via /api/btc.php).
(function () {
  if (document.querySelector('script[src*="btc-widget.js"]')) return;
  var s = document.createElement('script');
  s.src = '/js/btc-widget.js?v=btcdol';
  s.defer = true;
  document.head.appendChild(s);
})();

// Live US yields nav widget (2Y / 10Y). Visible label is "US YIELDS".
(function () {
  if (document.querySelector('script[src*="yield-widget.js"]')) return;
  var s = document.createElement('script');
  s.src = '/js/yield-widget.js?v=yw1';
  s.defer = true;
  document.head.appendChild(s);
})();
