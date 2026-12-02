// Isolated experiment: one public villa URL, no customer data or arbitrary redirect.
export const testStayUrl = 'https://theglamhomes.guestybookings.com/en/properties/695fd09d1d66b80031baa14e?checkIn=2026-12-12&checkOut=2026-12-18&minOccupancy=8';
export const externalTestPath = '/test/external-browser';
export const externalBrowserTestHtml = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Glam Homes · Prueba de navegador</title>
<style>body{margin:0;background:#f5f2ec;color:#203c49;font:17px/1.5 system-ui,sans-serif}main{max-width:520px;margin:40px auto;padding:24px}small{letter-spacing:.16em}h1{font-size:29px;line-height:1.2}a,button{display:block;box-sizing:border-box;width:100%;border:1px solid #203c49;border-radius:12px;padding:15px;margin:14px 0;text-align:center;font:inherit;text-decoration:none;color:inherit;background:transparent;cursor:pointer}#external{background:#203c49;color:white}textarea{box-sizing:border-box;width:100%;height:130px;font:16px/1.4 system-ui}p{margin:18px 0}#status{font-size:15px}a:focus-visible,button:focus-visible{outline:3px solid #a47729;outline-offset:3px}</style></head>
<body><main><small>GLAM HOMES · PRUEBA</small><h1>Abre Villa Indigo en tu navegador</h1>
<p>12–18 de diciembre de 2026 · 8 huéspedes</p>
<p>Desde Instagram, toca el botón. Si funciona, la villa se abrirá fuera de Instagram, en Safari o en tu navegador predeterminado.</p>
<a id="external" href="instagram://extbrowser/?url=${encodeURIComponent(testStayUrl)}">Probar navegador externo</a>
<p id="status" role="status" aria-live="polite">Es una prueba: la apertura depende de tu versión de Instagram. No realiza ninguna reserva.</p>
<a href="${testStayUrl.replaceAll('&','&amp;')}">Abrir enlace normal</a>
<button type="button" id="copy">Copiar enlace para Safari</button>
<label for="link" id="manual" hidden>Mantén pulsado el enlace, cópialo y pégalo en Safari.</label>
<textarea id="link" readonly hidden aria-label="Enlace de Villa Indigo"></textarea>
<p>Si vuelves aquí, dinos si se abrió una app de navegador distinta de Instagram y si conserva las fechas y los 8 huéspedes.</p></main>
<script>
const url=${JSON.stringify(testStayUrl)};
const status=document.getElementById('status');
document.getElementById('external').addEventListener('click',()=>{status.textContent='Si sigues aquí o vuelves a Instagram, usa «Copiar enlace para Safari». La página no puede confirmar si se abrió otra app.';});
function manual(){const field=document.getElementById('link');document.getElementById('manual').hidden=false;field.hidden=false;field.value=url;field.focus();field.select();field.setSelectionRange(0,url.length);status.textContent='La copia automática no está disponible. Puedes copiar el enlace mostrado abajo.';}
document.getElementById('copy').addEventListener('click',async()=>{try{if(!navigator.clipboard?.writeText)return manual();await navigator.clipboard.writeText(url);status.textContent='Enlace copiado. Abre Safari y pégalo en la barra de direcciones.';}catch{manual();}});
</script></body></html>`;
