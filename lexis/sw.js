/* LEXIS service worker（手写，无插件）。
 * 边界（隐私）：只缓存同源 GET 静态资源（app shell / JS / CSS / 图片 / 字体 / 图标）。
 * 绝不缓存：跨源请求、/api/ 路径、带 Authorization 头的请求、非 GET 请求。
 * 日记内容只在 localStorage 草稿和服务器里，永远不进 Cache Storage。
 * 更新策略：导航 network-first（有网必拿新 index.html），带哈希的静态资源
 * cache-first；新 SW skipWaiting + clients.claim，旧缓存按版本号清理。 */
const CACHE = 'lexis-shell-v23';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg'];

self.addEventListener('install', (e) => {
  // 逐个预缓存：单个文件 404/失败不能让整个 SW 安装失败（addAll 是全有全无）。
  // 再从 index.html 找出带哈希的 JS/CSS 一起缓存，这样第一次访问后离线也能开
  // （否则资源要等第二次访问、被 SW 控制后才会进缓存）。
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(SHELL.map((u) => cache.add(u)));
    try {
      const html = await (await fetch('./index.html')).text();
      const assets = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
      await Promise.allSettled(assets.map((u) => cache.add(u)));
    } catch { /* 离线安装等情形：运行时缓存兜底 */ }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('lexis-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // API 在别的源，永不碰
  if (url.pathname.includes('/api/')) return;                  // 本地代理/同源部署也永不缓存 API
  if (req.headers.has('Authorization')) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copy)); } return res; })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }
  if (['script', 'style', 'image', 'font', 'manifest'].includes(req.destination)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
  }
});
