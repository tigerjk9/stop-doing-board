// 덜 하기 회의 서비스 워커: 앱 껍데기를 미리 담아 두고, 인터넷이 끊겨도 같은 화면을 연다.
// 고칠 때마다 VERSION을 올리면 옛 캐시를 지우고 새로 담는다. 모든 경로는 상대 경로라 어느 주소 아래에 올려도 된다.
const VERSION = 'sdb-2026-12-27-1';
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
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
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
  if (req.mode === 'navigate') {
    // 화면은 먼저 네트워크(새 판), 안 되면 담아 둔 index.html. 선언문 링크의 #d=… 는 주소 해시라 그대로 남는다
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put('./index.html', copy)); }
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true })),
    );
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});
