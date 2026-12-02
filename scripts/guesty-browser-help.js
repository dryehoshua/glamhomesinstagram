/* Glam Homes browser help v4. Optional Instagram external-browser handoff, user gesture only. */
(function () {
  'use strict';
  if (!/Instagram|FBAN|FBAV|FB_IAB/i.test(navigator.userAgent || '')) return;
  if (document.getElementById('gh-browser-help')) return;
  var es = /^\/es(?:\/|$)/i.test(window.location.pathname);
  var t = es ? {
    title: '¿La página aparece en blanco? Abra el enlace en su navegador y vuelva a cargar la página.', open: 'Abrir en navegador', help: 'Ayuda', copy: 'Copiar enlace', close: 'Cerrar ayuda',
    opening: 'Si no se abre otro navegador, copia el enlace y pégalo en Safari o Chrome.',
    steps: '1. Toca los tres puntos (•••) de Instagram, arriba a la derecha. 2. Elige «Abrir en navegador» o «Abrir en Safari», si aparece. Si no aparece, copia el enlace y pégalo en Safari o Chrome.',
    copied: 'Enlace copiado. Abre Safari o Chrome y pégalo en la barra de direcciones.',
    manual: 'No se pudo copiar automáticamente. Mantén pulsado el enlace, elige «Copiar» y pégalo en Safari o Chrome.',
    label: 'Enlace de esta estancia'
  } : {
    title: 'Seeing a blank page? Open this link in your browser, then reload the page.', open: 'Open in browser', help: 'Help', copy: 'Copy link', close: 'Close help',
    opening: 'If another browser does not open, copy the link and paste it into Safari or Chrome.',
    steps: '1. Tap Instagram’s three dots (•••) at the top right. 2. Choose “Open in browser” or “Open in Safari”, if shown. If neither appears, copy the link and paste it into Safari or Chrome.',
    copied: 'Link copied. Open Safari or Chrome and paste it into the address bar.',
    manual: 'Could not copy automatically. Touch and hold the link, choose “Copy”, then paste it into Safari or Chrome.',
    label: 'Link to this stay'
  };
  function mount() {
    if (document.getElementById('gh-browser-help')) return;
    var style = document.createElement('style');
    style.textContent = '#gh-browser-help{position:relative;z-index:1000;background:#1f3a4d;color:#fff;padding:10px 14px;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:left}' +
      '#gh-browser-help *{box-sizing:border-box}#gh-browser-help .gh-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}' +
      '#gh-browser-help strong{flex:1}#gh-browser-help button,#gh-browser-help a{font:inherit;cursor:pointer;min-height:44px;border:1px solid #fff;border-radius:8px;padding:8px 12px;color:#fff;background:transparent;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}' +
      '#gh-browser-help .gh-close{border:0;font-size:24px;padding:0 10px}#gh-browser-help .gh-open{background:#fff;color:#1f3a4d}#gh-browser-help .gh-help{border:0;text-decoration:underline}' +
      '#gh-browser-help p{margin:10px 0 0}#gh-browser-help [hidden]{display:none!important}' +
      '#gh-browser-help textarea{width:100%;min-height:90px;margin-top:10px;font:16px/1.4 sans-serif;background:#fff;color:#172533;border:1px solid #fff;border-radius:6px;padding:8px}' +
      '#gh-browser-help button:focus-visible,#gh-browser-help a:focus-visible,#gh-browser-help textarea:focus-visible{outline:3px solid #ffd166;outline-offset:2px}';
    var box = document.createElement('section');
    box.id = 'gh-browser-help';
    box.setAttribute('aria-label', t.help);
    box.setAttribute('data-version', '4');
    box.innerHTML = '<div class="gh-row"><strong></strong><button class="gh-close" type="button">×</button></div>' +
      '<div class="gh-row"><a class="gh-open"></a><button class="gh-copy" type="button"></button><button class="gh-help" type="button" aria-expanded="false" aria-controls="gh-browser-steps"></button></div>' +
      '<p id="gh-browser-steps" hidden></p><p class="gh-status" role="status" aria-live="polite"></p><textarea readonly hidden></textarea>';
    box.querySelector('strong').textContent = t.title;
    var help = box.querySelector('.gh-help');
    var external = box.querySelector('.gh-open');
    var copy = box.querySelector('.gh-copy');
    var close = box.querySelector('.gh-close');
    var steps = box.querySelector('#gh-browser-steps');
    var status = box.querySelector('.gh-status');
    var field = box.querySelector('textarea');
    help.textContent = t.help;
    copy.textContent = t.copy;
    close.setAttribute('aria-label', t.close);
    field.setAttribute('aria-label', t.label);
    steps.textContent = t.steps;
    // Only Instagram has this handoff. Keep manual help for Facebook's browser.
    external.hidden = !/Instagram/i.test(navigator.userAgent || '');
    external.textContent = t.open;
    function externalHref() { return 'instagram://extbrowser/?url=' + encodeURIComponent(window.location.href); }
    external.setAttribute('href', externalHref());
    external.addEventListener('click', function () {
      // Update synchronously before the anchor's default navigation so changed dates are retained.
      external.setAttribute('href', externalHref());
      status.textContent = t.opening;
    });
    help.addEventListener('click', function () {
      steps.hidden = !steps.hidden;
      help.setAttribute('aria-expanded', String(!steps.hidden));
    });
    function success() {
      field.hidden = true;
      status.textContent = t.copied;
    }
    function fallback(url) {
      field.hidden = false;
      field.value = url;
      field.focus();
      field.select();
      field.setSelectionRange(0, field.value.length);
      var copied = false;
      try { copied = document.execCommand('copy') === true; } catch (e) { /* Manual copy remains available. */ }
      if (copied) { copy.focus(); success(); }
      else status.textContent = t.manual;
    }
    copy.addEventListener('click', function () {
      // Read at click time: Guesty can change the dates and guests without reloading.
      var url = window.location.href;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(success, function () { fallback(url); });
          return;
        }
      } catch (e) { /* A blocked clipboard must not claim success. */ }
      fallback(url);
    });
    close.addEventListener('click', function () {
      box.parentNode.removeChild(box);
      if (style.parentNode) style.parentNode.removeChild(style);
    });
    document.head.appendChild(style);
    document.body.insertBefore(box, document.body.firstChild);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
