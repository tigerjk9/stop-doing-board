import { test } from 'node:test';
import assert from 'node:assert/strict';
import { castVote, remaining, tally, resizeVoting, rankByStop, moveTopStops, hasVoted } from '../js/votes.js';
import { findCard } from '../js/board.js';
import { meetingWith } from './helpers.mjs';

const board = (n) => Array.from({ length: n }, (_, i) => ({ title: `일${i + 1}`, hours: (i + 1) * 2, at: [0.8, 0.2] }));

test('사람마다 종류별 3장, 넷째 장은 limit', () => {
  let { m, ids } = meetingWith(board(4));
  for (const t of ['일1', '일2', '일3']) {
    const r = castVote(m, 0, 'stop', ids[t]);
    assert.equal(r.result, 'added');
    m = r.meeting;
  }
  assert.equal(remaining(m, 0, 'stop'), 0);
  assert.equal(castVote(m, 0, 'stop', ids['일4']).result, 'limit');
  assert.equal(castVote(m, 0, 'focus', ids['일4']).result, 'added', '종류가 다르면 따로 센다');
  assert.equal(castVote(m, 1, 'stop', ids['일4']).result, 'added', '사람이 다르면 따로 센다');
});

test('같은 카드를 다시 누르면 뗀다(한 카드에 종류별 한 장)', () => {
  let { m, ids } = meetingWith(board(1));
  m = castVote(m, 2, 'stop', ids['일1']).meeting;
  assert.equal(hasVoted(m, 2, 'stop', ids['일1']), true);
  const r = castVote(m, 2, 'stop', ids['일1']);
  assert.equal(r.result, 'removed');
  assert.equal(tally(r.meeting)[ids['일1']].stop, 0);
});

test('의무로 잠근 카드에는 그만 스티커를 붙일 수 없다, 힘 모을 스티커는 된다', () => {
  const { m, ids } = meetingWith([{ title: '학교폭력 예방교육', hours: 8, mandatory: true, at: [0.8, 0.2] }]);
  assert.equal(castVote(m, 0, 'stop', ids['학교폭력 예방교육']).result, 'locked');
  assert.equal(castVote(m, 0, 'focus', ids['학교폭력 예방교육']).result, 'added');
});

test('판 밖 카드·없는 사람·없는 카드·모르는 종류', () => {
  const { m, ids } = meetingWith([{ title: 'a' }, { title: 'b', at: [0.2, 0.2] }]);
  assert.equal(castVote(m, 0, 'stop', ids.a).result, 'not-on-board');
  assert.equal(castVote(m, 6, 'stop', ids.b).result, 'bad-person', '6명이면 0~5번');
  assert.equal(castVote(m, -1, 'stop', ids.b).result, 'bad-person');
  assert.equal(castVote(m, 1.5, 'stop', ids.b).result, 'bad-person');
  assert.equal(castVote(m, 0, 'stop', 'zz').result, 'missing');
  assert.equal(castVote(m, 0, 'like', ids.b).result, 'bad-kind');
});

test('tally: 여러 사람의 스티커를 카드마다 센다', () => {
  let { m, ids } = meetingWith(board(2));
  for (let p = 0; p < 5; p++) m = castVote(m, p, 'stop', ids['일1']).meeting;
  m = castVote(m, 0, 'focus', ids['일2']).meeting;
  assert.deepEqual(tally(m), { [ids['일1']]: { stop: 5, focus: 0 }, [ids['일2']]: { stop: 0, focus: 1 } });
});

test('resizeVoting: 사람을 줄이면 그 사람 스티커가 빠지고, 장수를 줄이면 뒤에 붙인 것부터 뗀다', () => {
  let { m, ids } = meetingWith(board(3));
  for (const t of ['일1', '일2', '일3']) m = castVote(m, 0, 'stop', ids[t]).meeting;
  m = castVote(m, 5, 'stop', ids['일1']).meeting;
  let r = resizeVoting(m, 4, 2);
  assert.equal(r.people, 4);
  assert.equal(r.votes.stop.length, 4);
  assert.deepEqual(r.votes.stop[0], [ids['일1'], ids['일2']]);
  assert.equal(tally(r)[ids['일1']].stop, 1, '6번 사람 스티커는 빠짐');
  r = resizeVoting(r, 8, 3);
  assert.equal(r.votes.focus.length, 8);
  assert.deepEqual(r.votes.stop[7], []);
  assert.equal(resizeVoting(m, 0, 0).people, 1, '최소 1명 1장');
  assert.equal(resizeVoting(m, 99, 99).perPerson, 10);
  for (const bad of ['', '  ', 'x', undefined, NaN]) assert.deepEqual(resizeVoting(m, bad, bad), m, `빈 칸·글자(${bad})는 이전 값 그대로`);
});

test('rankByStop: 스티커 많은 순 → 시간 큰 순 → 만든 순', () => {
  let { m, ids } = meetingWith([
    { title: 'a', hours: 5, at: [0.8, 0.2] }, { title: 'b', hours: 9, at: [0.8, 0.2] },
    { title: 'c', hours: 9, at: [0.8, 0.2] }, { title: 'd', at: [0.8, 0.2] },
  ]);
  m = castVote(m, 0, 'stop', ids.a).meeting;
  m = castVote(m, 1, 'stop', ids.a).meeting;
  assert.deepEqual(rankByStop(m, m.cards).map((c) => c.title), ['a', 'b', 'c', 'd']);
});

test('moveTopStops: 빈자리만큼 옮기고, 마지막 자리 동점이면 비워 두고 알린다', () => {
  let { m, ids } = meetingWith([...board(7), { title: '의무 일', hours: 50, mandatory: true, at: [0.8, 0.2] }]);
  // 일1:3표, 일2:3표, 일3:2표, 일4:2표, 일5:1표, 일6:1표, 일7:1표
  const plan = { 일1: 3, 일2: 3, 일3: 2, 일4: 2, 일5: 1, 일6: 1, 일7: 1 };
  let k = 0;
  for (const [t, n] of Object.entries(plan)) {
    for (let i = 0; i < n; i++) {
      const r0 = castVote(m, k++ % 6, 'stop', ids[t]);
      assert.equal(r0.result, 'added');
      m = r0.meeting;
    }
  }
  m = castVote(m, 3, 'focus', ids['의무 일']).meeting;
  const r = moveTopStops(m, 5);
  // 같은 표면 든 시간이 큰 쪽이 앞: 일2(4시간) > 일1(2시간), 일4(8시간) > 일3(6시간)
  assert.deepEqual(r.moved.map((id) => findCard(r.meeting, id).title), ['일2', '일1', '일4', '일3']);
  assert.deepEqual(r.tie.map((id) => findCard(m, id).title).sort(), ['일5', '일6', '일7']);
  assert.equal(findCard(r.meeting, ids['의무 일']).place, 'board', '의무 카드는 옮기지 않는다');
  const again = moveTopStops(r.meeting, 5);
  assert.deepEqual(again.moved, [], '빈자리 1, 동점 3이면 옮기지 않는다');
  assert.equal(again.tie.length, 3);
});

test('moveTopStops: 스티커가 없으면 아무것도 옮기지 않는다', () => {
  const { m } = meetingWith(board(3));
  assert.deepEqual(moveTopStops(m, 5), { meeting: m, moved: [], tie: [] });
});
