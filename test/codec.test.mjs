import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packDeclaration, unpackDeclaration, readDeclarationHash, shareUrl, toBase64Url, fromBase64Url, hashKey, canCompress, PREFIX } from '../js/codec.js';

const decl = {
  title: '4학년 교육과정 평가회 — "따옴표" & 기호 #해시 ?물음',
  date: '2026-12-20',
  people: 6,
  stops: [
    { title: '현장체험학습 사전 조사지', hours: 12, votes: 5, worry: '안전 점검이 빠질까 걱정\n둘째 줄', remedy: '답사 사진 공유로 대신' },
    { title: '학년 소식지', hours: null, votes: 3, worry: '', remedy: '' },
  ],
  moreStops: [],
  focus: [{ title: '프로젝트 수업 함께 짜기', hours: 30.5, votes: 4 }],
  lighten: [{ title: '학교폭력 예방교육', hours: 8, mandatory: true, how: '자료 함께 쓰기 😀' }],
  stopTie: [], focusTie: [],
};

test('Node에서도 CompressionStream이 있다', () => {
  assert.equal(canCompress(), true);
});

test('base64url 왕복(모든 바이트, 패딩 없음)', () => {
  const bytes = new Uint8Array(300).map((_, i) => (i * 37) % 256);
  const s = toBase64Url(bytes);
  assert.ok(/^[A-Za-z0-9_-]+$/.test(s));
  assert.deepEqual(fromBase64Url(s), bytes);
  assert.throws(() => fromBase64Url('ab+c'));
});

test('선언문 → 링크 조각 → 선언문(한국어·줄바꿈·기호·이모지 그대로)', async () => {
  const token = await packDeclaration(decl);
  assert.ok(token.startsWith(PREFIX));
  assert.ok(/^z1\.[A-Za-z0-9_-]+$/.test(token), '주소에 그대로 넣을 수 있는 글자만');
  const back = await unpackDeclaration(token);
  assert.equal(back.title, decl.title);
  assert.deepEqual(back.stops.map((x) => [x.title, x.hours, x.votes, x.worry, x.remedy]), decl.stops.map((x) => [x.title, x.hours, x.votes, x.worry, x.remedy]));
  assert.equal(back.focus[0].hours, 30.5);
  assert.equal(back.lighten[0].how, '자료 함께 쓰기 😀');
  assert.equal(back.returned, 12);
  assert.equal(back.unknown, 1);
});

test('압축이 실제로 줄인다(같은 말이 많은 선언문)', async () => {
  const big = { ...decl, stops: Array.from({ length: 5 }, (_, i) => ({ title: `현장체험학습 사전 조사지 ${i}`, hours: 10, votes: 2, worry: '아이들 안전 점검이 빠질까 걱정입니다. '.repeat(4), remedy: '답사 사진을 학년 방에 함께 올립니다. '.repeat(4) })) };
  const token = await packDeclaration(big);
  const raw = toBase64Url(new TextEncoder().encode(JSON.stringify(big)));
  assert.ok(token.length < raw.length / 2, `${token.length} vs ${raw.length}`);
});

test('깨진 조각은 null(던지지 않음)', async () => {
  const token = await packDeclaration(decl);
  for (const bad of [null, '', 'z1.', 'v1.abc', 'z1.@@@', 'z1.AAAA', token.slice(0, -6), `z1.${'A'.repeat(30000)}`]) {
    assert.equal(await unpackDeclaration(bad), null, String(bad).slice(0, 20));
  }
});

test('압축은 되지만 모양이 틀린 JSON도 null', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, hello: 'world' }));
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const out = new Uint8Array(await new Response(s).arrayBuffer());
  assert.equal(await unpackDeclaration(PREFIX + toBase64Url(out)), null);
});

test('부풀리기 폭탄(아주 크게 풀리는 조각)은 null', async () => {
  const bytes = new TextEncoder().encode(`{"v":1,"t":"${'가'.repeat(150000)}"}`);
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const out = new Uint8Array(await new Response(s).arrayBuffer());
  const token = PREFIX + toBase64Url(out);
  assert.ok(token.length < 24000);
  assert.equal(await unpackDeclaration(token), null);
});

test('해시 읽기·나눔 주소', async () => {
  const token = await packDeclaration(decl);
  const url = shareUrl('https://example.org/app/?x=1#old', token);
  assert.equal(url, `https://example.org/app/?x=1#d=${token}`);
  assert.equal(readDeclarationHash(`#d=${token}`), token);
  assert.equal(readDeclarationHash(`#foo=1&d=${token}`), token);
  assert.equal(readDeclarationHash('#t=abc'), null);
  assert.equal(readDeclarationHash(null), null);
  assert.equal(readDeclarationHash('#d=%E0%A4%A'), null);
});

test('hashKey: 같은 글은 같은 열쇠, 다르면 다르게', () => {
  assert.equal(hashKey('z1.abc'), hashKey('z1.abc'));
  assert.notEqual(hashKey('z1.abc'), hashKey('z1.abd'));
  assert.match(hashKey('가나다'), /^[0-9a-f]{8}$/);
});
