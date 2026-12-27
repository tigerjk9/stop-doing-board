import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeMeeting, exportMeeting, importMeeting, loadMeeting, saveMeeting, loadSettings, saveSettings,
  loadReview, saveReview, storageWorks, KEY, SETTINGS_KEY, REVIEW_PREFIX, VERSION,
} from '../js/store.js';
import { castVote, tally } from '../js/votes.js';
import { emptyMeeting, findCard, removeCard } from '../js/board.js';
import { moveRank } from '../js/declaration.js';
import { meetingWith, memStorage } from './helpers.mjs';
import { readFileSync } from 'node:fs';

function sample() {
  let { m, ids } = meetingWith([
    { title: '학예회', hours: 30, at: [0.8, 0.2] },
    { title: '안전교육', hours: 6, mandatory: true, place: 'lighten' },
    { title: '게시판 꾸미기', hours: 4, place: 'stop' },
    { title: '주간학습안내' },
  ]);
  m = castVote(m, 0, 'stop', ids['학예회']).meeting;
  m = castVote(m, 1, 'focus', ids['학예회']).meeting;
  return { m, ids };
}

test('내보내기 → 불러오기 왕복이 같다', () => {
  const { m } = sample();
  const text = exportMeeting(m, new Date('2026-12-20T09:00:00Z'));
  const o = JSON.parse(text);
  assert.equal(o.app, 'stop-doing-board');
  assert.equal(o.v, VERSION);
  const r = importMeeting(text);
  assert.equal(r.ok, true);
  assert.deepEqual(r.meeting, m);
});

test('회의만 있는 꼴(감싸지 않은 JSON)도 받는다', () => {
  const { m } = sample();
  assert.deepEqual(importMeeting(JSON.stringify(m)).meeting, m);
});

test('옛 판 맞추기: 빠진 칸은 기본값, 글자로 적은 시간은 숫자로, id가 없으면 새로', () => {
  const r = importMeeting(JSON.stringify({
    title: '옛 회의',
    cards: [
      { title: '학예회', hours: '30', place: 'board', x: 0.8, y: 0.2 },
      { title: '운동회' },
      { id: 'c7', title: '현장체험학습', hours: 12.5, place: 'stop' },
    ],
  }), '2026-12-20');
  assert.equal(r.ok, true, r.error);
  const m = r.meeting;
  assert.deepEqual([m.people, m.perPerson, m.date, m.v], [6, 3, '2026-12-20', 1]);
  assert.deepEqual(m.cards.map((c) => [c.id, c.hours, c.place]), [['c8', 30, 'board'], ['c9', null, 'tray'], ['c7', 12.5, 'stop']]);
  assert.equal(m.seq, 9);
  assert.equal(m.votes.stop.length, 6);
  assert.equal(m.cards[1].worry, '');
});

test('고칠 수 있는 어긋남은 고친다: 잠긴 카드가 통에 있으면 덜 품 들게 칸으로, 잘못 붙은 스티커는 뗀다', () => {
  const r = importMeeting(JSON.stringify({
    v: 1, people: 2, perPerson: 1,
    cards: [
      { id: 'c1', title: '안전교육', mandatory: true, place: 'stop' },
      { id: 'c2', title: '학예회', place: 'board', x: 0.9, y: 0.1 },
      { id: 'c3', title: '게시판', place: 'tray' },
    ],
    votes: { stop: [['c1', 'c2', 'c2', 'zz'], ['c3', 'c2'], ['c2']], focus: [['c1']] },
  }));
  assert.equal(r.ok, true, r.error);
  const m = r.meeting;
  assert.equal(findCard(m, 'c1').place, 'lighten');
  assert.deepEqual(m.votes.stop, [['c2'], ['c2']], '잠긴 카드·없는 카드·판 밖 카드·중복·3번째 사람은 뺀다');
  assert.deepEqual(m.votes.focus, [['c1'], []]);
  assert.deepEqual(tally(m).c2, { stop: 2, focus: 0 });
});

test('고칠 수 없는 파일은 까닭과 함께 거절', () => {
  const cases = [
    ['', '빈 파일'],
    ['{bad', 'JSON'],
    ['[]', '모양'],
    ['"hi"', '모양'],
    [JSON.stringify({ app: 'other', meeting: {} }), '덜 하기 회의 파일이 아니'],
    [JSON.stringify({ app: 'stop-doing-board', v: 9, meeting: { cards: [] } }), '더 새 판'],
    [JSON.stringify({ v: 2, cards: [] }), '더 새 판'],
    [JSON.stringify({ v: 'x', cards: [] }), '버전'],
    [JSON.stringify({ title: 'x' }), '카드 목록'],
    [JSON.stringify({ cards: [null] }), '1번째 카드'],
    [JSON.stringify({ cards: [{ title: ' ' }] }), '이름이 없'],
    [JSON.stringify({ cards: [{ title: 'a' }, { title: 'A' }] }), '같은 이름'],
    [JSON.stringify({ cards: [{ title: 'a', hours: '많이' }] }), '시간을 읽을 수 없'],
    [JSON.stringify({ cards: [{ title: 'a', hours: -2 }] }), '시간을 읽을 수 없'],
    [JSON.stringify({ cards: [{ title: 'a', place: 'floor' }] }), '자리를 읽을 수 없'],
    [JSON.stringify({ cards: [{ title: 'a', place: 'board', x: 2, y: 0.5 }] }), '위치가 어긋'],
    [JSON.stringify({ cards: [{ title: 'a', place: 'board' }] }), '위치가 어긋'],
    [JSON.stringify({ cards: Array.from({ length: 121 }, (_, i) => ({ title: `일${i}` })) }), '너무 많'],
    ['x'.repeat(600000), '너무 커'],
  ];
  for (const [text, want] of cases) {
    const r = importMeeting(text);
    assert.equal(r.ok, false, text.slice(0, 40));
    assert.ok(r.error.includes(want), `${text.slice(0, 40)} → ${r.error}`);
  }
});

test('이름 칸(담당자 등)은 불러와도 버려진다', () => {
  const r = importMeeting(JSON.stringify({ cards: [{ title: '학예회', owner: '김선생', 담당자: '이선생' }] }));
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.meeting.cards[0]).sort(), ['how', 'hours', 'id', 'mandatory', 'place', 'remedy', 'title', 'worry', 'x', 'y'].sort());
  assert.ok(!JSON.stringify(r.meeting).includes('선생'));
});

test('저장·읽기: 깨진 값이면 새 회의로 열고 broken 표시', () => {
  const st = memStorage();
  const { m } = sample();
  assert.equal(saveMeeting(st, m), true);
  assert.deepEqual(loadMeeting(st).meeting, m);
  st.map.set(KEY, '{broken');
  const r = loadMeeting(st, '2026-12-21');
  assert.equal(r.broken, true);
  assert.deepEqual([r.meeting.cards.length, r.meeting.date], [0, '2026-12-21']);
  assert.equal(loadMeeting(memStorage(), '2026-12-21').broken, false);
});

test('저장이 막힌 브라우저: 던지지 않고 false', () => {
  const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  assert.equal(storageWorks(blocked), false);
  assert.equal(saveMeeting(blocked, sample().m), false);
  assert.equal(loadMeeting(blocked).meeting.cards.length, 0);
  assert.equal(storageWorks(memStorage()), true);
});

test('설정: 소리와 보던 단계', () => {
  const st = memStorage();
  assert.deepEqual(loadSettings(st), { sound: true, step: 'make' });
  saveSettings(st, { sound: false, step: 'board' });
  assert.deepEqual(loadSettings(st), { sound: false, step: 'board' });
  st.map.set(SETTINGS_KEY, JSON.stringify({ sound: 'no', step: 'evil' }));
  assert.deepEqual(loadSettings(st), { sound: true, step: 'make' });
});

test('돌아보기 표시는 선언문 열쇠마다 따로', () => {
  const st = memStorage();
  saveReview(st, 'aaaa1111', { marks: { 0: 'skipped', 1: 'redid', 9: 'reduced', 2: 'wat' }, memo: '3월 회의에서 봄', updatedAt: 5 });
  assert.deepEqual(loadReview(st, 'aaaa1111', 5), { marks: { 0: 'skipped', 1: 'redid' }, memo: '3월 회의에서 봄', updatedAt: 5 });
  assert.deepEqual(loadReview(st, 'bbbb2222', 5).marks, {});
  st.map.set(REVIEW_PREFIX + 'cccc', '{nope');
  assert.deepEqual(loadReview(st, 'cccc', 5).marks, {});
});

test('시험용 견본 회의 파일도 통과한다', () => {
  const text = readFileSync(new URL('./fixtures/sample-meeting.json', import.meta.url), 'utf8');
  const r = importMeeting(text);
  assert.equal(r.ok, true, r.error);
  assert.ok(r.meeting.cards.length >= 20);
});

test('손으로 바꾼 순서: 왕복하고, 없는 카드는 버리고, 옛 판에는 칸이 없다', () => {
  let { m, ids } = meetingWith([{ title: 'a', place: 'stop' }, { title: 'b', place: 'stop' }]);
  assert.equal('order' in importMeeting(exportMeeting(m)).meeting, false);
  m = moveRank(m, 'stop', ids.b, -1);
  assert.deepEqual(importMeeting(exportMeeting(m)).meeting, m);
  assert.deepEqual(removeCard(m, ids.a).order.stop, [ids.b]);
  assert.deepEqual(normalizeMeeting({ ...m, order: { stop: ['zz', ids.a, ids.a, 3], focus: 'x' } }).order, { stop: [ids.a], focus: [] });
});

test('회의 표식(mid): 회의마다 다르고, 파일을 오가도 그대로. 옛 파일은 불러올 때마다 새로 받는다', () => {
  const m = emptyMeeting('2026-12-27');
  assert.match(m.mid, /^[a-z0-9]{8}$/);
  assert.notEqual(m.mid, emptyMeeting('2026-12-27').mid);
  assert.equal(importMeeting(exportMeeting(m)).meeting.mid, m.mid);
  const old = JSON.stringify({ v: 1, cards: [] });
  const [a, b] = [importMeeting(old).meeting.mid, importMeeting(old).meeting.mid];
  assert.ok(a && b && a !== b);
  for (const mid of ['<b>', undefined, null, true, 12, ['abc'], 'a'.repeat(17)]) assert.equal('mid' in normalizeMeeting({ v: 1, cards: [], mid }), false, String(mid));
});
