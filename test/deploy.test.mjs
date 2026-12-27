// 정적 호스팅 준비와 화면 글 점검: 상대 경로, 서비스 워커 목록, 외부 주소 없음, 손글씨 글꼴 글자, 말투.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { HEADINGS } from '../js/declaration.js';

const root = new URL('../', import.meta.url);
// 푸터의 소개 링크(누를 때만 열린다)와 공유 미리보기 주소 말고는 바깥 주소를 두지 않는다
const ABOUT = ['https://tigerjk9.github.io/', 'https://tigerjk9.github.io/about/'];
const HOME = 'https://stop-doing-board.vercel.app/';
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const jsFiles = readdirSync(new URL('js/', root)).map((x) => `js/${x}`);

test('index.html: 모든 src·href가 상대 경로이고 실제로 있다', () => {
  const html = read('index.html');
  const refs = [...html.matchAll(/\s(?:src|href)="([^"#]+)"/g)].map((m) => m[1]).filter((r) => r !== './' && !ABOUT.includes(r));
  assert.ok(refs.length >= 5);
  for (const r of refs) {
    assert.ok(!/^(?:\/|https?:)/.test(r), `상대 경로가 아님: ${r}`);
    assert.ok(existsSync(new URL(r, root)), `없는 파일: ${r}`);
  }
});

test('sw.js: 앱 껍데기에 js 파일이 모두 있고, 경로는 ./로 시작, VERSION 이름', () => {
  const sw = read('sw.js');
  const shell = [...sw.matchAll(/'(\.\/[^']*)'/g)].map((m) => m[1]);
  for (const f of jsFiles) assert.ok(shell.includes(`./${f}`), `sw.js에 빠짐: ${f}`);
  for (const p of shell) if (p !== './') assert.ok(existsSync(new URL(p, root)), `없는 파일: ${p}`);
  // 화면(HTML)도 담아 둔 것부터 열어야 새 HTML과 옛 JS가 섞이지 않는다
  assert.ok(!/c\.put\('\.\/index\.html'/.test(sw) && read('index.html').includes("addEventListener('controllerchange'"));
  assert.match(sw, /const VERSION = 'sdb-\d{4}-\d{2}-\d{2}-\d+'/);
});

test('manifest: 상대 start_url·scope, 아이콘 파일이 있다', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  assert.equal(m.lang, 'ko');
  for (const i of m.icons) assert.ok(existsSync(new URL(i.src, root)), i.src);
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
});

test('앱 코드에 외부 주소가 없다(CDN·글꼴·분석 없음)', () => {
  for (const f of ['index.html', 'style.css', 'sw.js', ...jsFiles]) {
    const urls = [...read(f).matchAll(/https?:\/\/(?!www\.w3\.org)[^"'\s]*/g)].map((m) => m[0]);
    assert.deepEqual(urls.filter((u) => f !== 'index.html' || (!ABOUT.includes(u) && !u.startsWith(HOME))), [], `${f}에 외부 주소`);
    assert.ok(!/@import|fonts\.googleapis|fonts\.gstatic/.test(read(f)), `${f}에 외부 글꼴`);
  }
});

test('vercel.json·.vercelignore', () => {
  const v = JSON.parse(read('vercel.json'));
  const sw = v.headers.find((x) => x.source === '/sw.js');
  assert.ok(sw.headers.some((x) => x.key === 'Cache-Control' && /no-cache/.test(x.value)));
  const mf = v.headers.find((x) => x.source === '/manifest.webmanifest');
  assert.ok(mf.headers.some((x) => x.key === 'Content-Type' && x.value === 'application/manifest+json'));
  const ignore = read('.vercelignore').split('\n').map((s) => s.trim());
  for (const x of ['test/', 'screenshots/', 'SPINOUT.md', 'package.json', 'tools/']) assert.ok(ignore.includes(x), x);
});

test('손글씨 글꼴에 제목·칸 이름 글자가 다 들어 있다', () => {
  const glyphs = new Set(read('fonts/hand-glyphs.txt'));
  const html = read('index.html');
  const hand = [...html.matchAll(/class="[^"]*\bhand\b[^"]*"[^>]*>([^<]*)/g)].map((m) => m[1]).join('');
  const all = hand + Object.values(HEADINGS).join('') + '약 0123456789시간(어림)';
  const missing = [...new Set(all)].filter((ch) => !/\s/.test(ch) && !glyphs.has(ch));
  assert.deepEqual(missing, []);
  assert.ok(existsSync(new URL('fonts/hand-subset.woff2', root)) && existsSync(new URL('fonts/OFL-Gaegu.txt', root)));
});

/** 화면에 보이는 한국어 글: html 본문과 js의 따옴표 글 */
function uiStrings() {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
  const out = [...html.matchAll(/>([^<]*[가-힣][^<]*)</g), ...html.matchAll(/(?:placeholder|aria-label|content)="([^"]*[가-힣][^"]*)"/g)].map((m) => m[1]);
  for (const f of jsFiles) {
    const src = read(f).replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\*\*[\s\S]*?\*\//g, '');
    out.push(...[...src.matchAll(/(['`])((?:(?!\1).)*[가-힣](?:(?!\1).)*)\1/g)].map((m) => m[2]));
  }
  return out;
}

test('화면 글: 줄표(—, –)·이모지·광고 말투가 없다', () => {
  const strings = uiStrings();
  assert.ok(strings.length > 100, strings.length);
  for (const s of strings) {
    assert.ok(!/[—–]/.test(s), `줄표: ${s}`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(s), `이모지: ${s}`);
    assert.ok(!/혁신|스마트한|손쉽게|간편하게|놀라운|최고의|완벽한|AI/.test(s), `광고 말투: ${s}`);
  }
});

test('사람 이름·담당자 칸이 없다', () => {
  const html = read('index.html');
  assert.ok(!/담당자|작성자|선생님 이름|이름을 적/.test(html));
  for (const f of jsFiles) assert.ok(!/(owner|assignee|담당자)\s*:/.test(read(f)), f);
});

test('공유 미리보기(OG): 절대 주소, 1200×630 그림', () => {
  const html = read('index.html');
  const og = (k) => new RegExp(`(?:property|name)="${k}" content="([^"]+)"`).exec(html)?.[1];
  assert.equal(og('og:url'), HOME);
  assert.equal(og('og:image'), `${HOME}icons/og.png`);
  for (const k of ['og:title', 'og:description', 'og:type', 'og:image:alt', 'og:locale', 'twitter:card']) assert.ok(og(k), k);
  const png = readFileSync(new URL('icons/og.png', root));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
});

test('푸터에 글꼴·라이선스 표시가 없고, 글꼴 전문은 파일로 있다', () => {
  assert.ok(!/SUITE\b(?!-Variable)|Gaegu|OFL|개구쟁이/.test(read('index.html')));
  for (const f of ['fonts/OFL-SUITE.txt', 'fonts/OFL-Gaegu.txt', 'fonts/SUITE-Variable.woff2']) assert.ok(existsSync(new URL(f, root)), f);
});

test('style.css: hover 규칙은 모두 @media (hover: hover) 안에', () => {
  for (const line of read('style.css').split('\n')) if (line.includes(':hover')) assert.match(line, /^@media \(hover: hover\)/, line);
});
