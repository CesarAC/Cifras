/* Cifras sem internet: guarda o app, as fontes, o Firebase e os sons neste navegador.
   A página vem sempre da rede quando há conexão; a cópia guardada só entra sem rede (ou se a rede demorar).
   Os dados das cifras não passam por aqui: quem os guarda é o próprio Firestore. */
const CACHE = 'cifras-v1';
const ROOT = new URL('./', self.location).href;
// a mesma versão de FB_SDK no index.html
const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';
const FONTS = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,200..800&family=Instrument+Sans:ital,wdth,wght@0,75..100,400..700;1,75..100,400..700&display=swap';
const NOTES = ['A1', 'A2', 'A3', 'A4', 'A5', 'C2', 'C3', 'C4', 'C5', 'C6', 'Ds1', 'Ds2', 'Ds3', 'Ds4', 'Ds5', 'Fs1', 'Fs2', 'Fs3', 'Fs4', 'Fs5'];
const SOUNDS = NOTES.map(n => ROOT + 'audio/piano/' + n + '.mp3').concat(['forte', 'fraco'].map(n => ROOT + 'audio/metronomo/' + n + '.wav'));
const isPage = u => u.origin + u.pathname === ROOT || u.origin + u.pathname === ROOT + 'index.html';
const isFixed = u => u.href.startsWith(FB) || u.host === 'fonts.gstatic.com' || u.href.startsWith(ROOT + 'audio/');

async function keep(c, url) {
  if (await c.match(url)) return;
  const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (r.ok) await c.put(url, r);
}
// fontes: a folha de estilo e os arquivos que ela cita (só o alfabeto latino)
async function keepFonts(c) {
  const r = await fetch(FONTS, { mode: 'cors', credentials: 'omit' }); if (!r.ok) return;
  await c.put(FONTS, r.clone());
  const css = await r.text(), urls = new Set();
  css.split('/*').forEach(b => { if (/^ latin(-ext)? \*\//.test(b)) for (const m of b.matchAll(/url\((https:[^)]+)\)/g)) urls.add(m[1]); });
  await Promise.allSettled([...urls].map(u => keep(c, u)));
}
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  const p = await fetch(ROOT, { cache: 'no-cache' }); if (!p.ok) throw new Error('página');
  await c.put(ROOT, p);
  await Promise.allSettled([keepFonts(c), ...['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => keep(c, FB + f))]);
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('cifras-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
// os sons são maiores: a página pede depois de abrir, para não atrasar a carga
self.addEventListener('message', e => { if (e.data === 'sons') e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SOUNDS.map(u => keep(c, u))))); });

async function page(req) {
  const c = await caches.open(CACHE);
  const net = fetch(req, { cache: 'no-cache' }).then(async r => { if (r.ok) await c.put(ROOT, r.clone()); return r; });
  net.catch(() => {});
  const old = await c.match(ROOT);
  if (!old) return net;
  // rede lenta: depois de 4 s abre a cópia; a versão nova fica guardada para a próxima vez
  return Promise.race([net.then(r => (r.status >= 500 ? old : r), () => old), new Promise(res => setTimeout(() => res(old), 4000))]);
}
async function fixed(req) {
  const c = await caches.open(CACHE), hit = await c.match(req.url);
  if (hit) return hit;
  const r = await fetch(req); if (r.ok && r.status === 200) c.put(req.url, r.clone());
  return r;
}
async function fonts(req) {
  const c = await caches.open(CACHE), hit = await c.match(req.url);
  const net = fetch(req).then(r => { if (r.ok) c.put(req.url, r.clone()); return r; });
  if (hit) { net.catch(() => {}); return hit; }
  return net;
}
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || r.headers.has('range')) return;
  const u = new URL(r.url);
  if (r.mode === 'navigate') { if (isPage(u)) e.respondWith(page(r)); return; }
  if (isFixed(u)) e.respondWith(fixed(r));
  else if (u.host === 'fonts.googleapis.com') e.respondWith(fonts(r));
});
