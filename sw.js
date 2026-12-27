// 덜 하기 회의 서비스 워커: 앱 껍데기를 미리 담아 두고, 인터넷이 끊겨도 같은 화면을 연다.
// 고칠 때마다 VERSION을 올리면 옛 캐시를 지우고 새로 담는다. 모든 경로는 상대 경로라 어느 주소 아래에 올려도 된다.
const VERSION = 'sdb-2026-12-27-3';
const SHELL = [
  './',
  './index.html',
  './style.css',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/profile-caricature.jpg',
  './fonts/hand-subset.woff2',
  './fonts/SUITE-Variable.woff2',
  './js/main.js',
  './js/app.js',
  './js/dom.js',
  './js/history.js',
  './js/format.js',
  './js/seeds.js',
  './js/board.js',
  './js/votes.js',
  './js/declaration.js',
  './js/review.js',
  './js/codec.js',
  './js/store.js',
  './js/audio.js',
  './js/hourglass.js',
  './js/png.js',
  './js/view-make.js',
  './js/view-board.js',
  './js/view-decl.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sdb-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const mine = (r) => caches.open(VERSION).then((c) => c.match(r, { ignoreSearch: true }));
  if (req.mode === 'navigate') {
    // 화면도 담아 둔 것부터: HTML과 JS가 늘 같은 판이다. 새 판은 새 워커가 다 담은 뒤 index.html의 스크립트가 한 번 다시 읽어 연다.
    // 선언문 링크의 #d=… 는 주소 해시라 그대로 남는다
    const home = ['./', './index.html'].some((p) => new URL(p, self.location.href).pathname === url.pathname);
    event.respondWith(
      home ? mine('./index.html').then((hit) => hit || fetch(req)) : fetch(req).catch(() => mine('./index.html')),
    );
    return;
  }
  event.respondWith(
    mine(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});
