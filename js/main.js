document.addEventListener('DOMContentLoaded', function () {
  var button = document.querySelector('.navtoggle');
  var nav = document.getElementById('mainnav');
  if (!button || !nav) return;
  button.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    button.setAttribute('aria-expanded', String(open));
  });
});

// Form guard (Nov 20, 2026): each on-site form gets a one-time token from /lead.php.
// The server uses it to drop instant, scripted submissions. Visitors see no change.
document.addEventListener('DOMContentLoaded', function () {
  var forms = document.querySelectorAll('form.onsite');
  Array.prototype.forEach.call(forms, function (form) {
    var input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'bfg_tk';
    form.appendChild(input);
    var done = false;
    var waiting = false;
    function finish() {
      done = true;
      if (waiting) {
        waiting = false;
        form.submit();
      }
    }
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', 'https://bfg-forms.db-e82.workers.dev/lead.php?tk=1&r=' + Date.now(), true);
      xhr.onload = function () {
        if (xhr.status === 200) input.value = String(xhr.responseText || '').trim();
        finish();
      };
      xhr.onerror = finish;
      xhr.ontimeout = finish;
      xhr.timeout = 10000;
      xhr.send();
    } catch (e) {
      finish();
    }
    form.addEventListener('submit', function (ev) {
      if (done) return;
      ev.preventDefault();
      waiting = true;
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
