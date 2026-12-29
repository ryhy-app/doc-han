// Dùng ngoại tuyến. Mã nguồn: ưu tiên mạng để luôn mới, mất mạng mới lấy bản đã lưu.
// Dữ liệu lớn (data/…?v=N) và bản thu, nét chữ: đã tải thì dùng lại.
const APP = 'doc-han-app', DATA = 'doc-han-data', CDN = 'doc-han-cdn', MAX_CDN = 600;
const SHELL = ['./', 'index.html', 'css/style.css', 'manifest.webmanifest', 'vendor/ts-fsrs.mjs', 'vendor/hanzi-writer.mjs', 'vendor/qrcode.min.js', 'data/explore.txt',
  ...['app', 'ui', 'home', 'explore', 'editor', 'reader', 'practice', 'dictation', 'spell', 'more', 'strokes', 'store', 'dict', 'gloss', 'gloss-yue', 'importer', 'align', 'song', 'analysis', 'claude', 'google', 'llm', 'keylink', 'study', 'media', 'sample'].map(f => `js/${f}.js`)];

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL.map(f => new Request(f, { cache: 'no-cache' }))))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

async function fresh(req) {
  const cache = await caches.open(APP), u = new URL(req.url), key = u.origin + u.pathname; // bỏ ?fbclid=… để không sinh bản trùng
  try {
    // no-cache: hỏi lại máy chủ xem file có đổi không. Không đặt thời hạn theo từng file vì sẽ trộn mã cũ với mã mới.
    const res = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    if (res.ok) await cache.put(key, res.clone());
    return res;
  } catch (err) {
    const old = await cache.match(key) || (req.mode === 'navigate' && await cache.match('./'));
    if (old) return old;
    throw err;
  }
}
async function kept(req, name) {
  const cache = await caches.open(name), hit = await cache.match(req.url);
  if (hit) return hit;
  const res = await fetch(req.url);
  if (res.ok) {
    await cache.put(req.url, res.clone());
    if (name === CDN) { const keys = await cache.keys(); if (keys.length > MAX_CDN) await Promise.all(keys.slice(0, keys.length - MAX_CDN).map(k => cache.delete(k))); }
    else for (const k of await cache.keys()) if (k.url !== req.url && k.url.split('?')[0] === req.url.split('?')[0]) await cache.delete(k); // bỏ phiên bản cũ
  }
  return res;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname === 'cdn.jsdelivr.net') return e.respondWith(kept(e.request, CDN));
  if (u.origin !== location.origin) return;
  e.respondWith(u.pathname.includes('/data/') && u.search ? kept(e.request, DATA) : fresh(e.request));
});
