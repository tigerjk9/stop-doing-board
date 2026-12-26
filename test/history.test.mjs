// 되돌리기 기록: 쌓기, 이어 치는 글 묶기, 한도
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHistory, MAX_STEPS, GAP } from '../js/history.js';

test('고치기 전 회의를 쌓고 뒤에서부터 꺼낸다. 한도를 넘으면 오래된 것부터 버린다', () => {
  const h = createHistory();
  assert.equal(h.pop(), null);
  for (let i = 0; i < MAX_STEPS + 5; i++) h.push({ n: i }, { label: `${i}`, step: 'board' });
  assert.equal(h.size, MAX_STEPS);
  assert.deepEqual([h.peek().meeting.n, h.peek().label, h.peek().step], [MAX_STEPS + 4, `${MAX_STEPS + 4}`, 'board']);
  while (h.size > 1) h.pop();
  assert.equal(h.pop().meeting.n, 5);
});

test('같은 칸에 이어 치는 글은 한 묶음, 쉬었다 치거나 다른 칸이면 새 묶음', () => {
  const h = createHistory();
  for (let i = 0; i < 6; i++) h.push({ n: i }, { group: 'worry-c1' }, 1000 + i * 500);
  assert.equal(h.size, 1);
  assert.equal(h.peek().meeting.n, 0, '치기 전 상태로 돌아간다');
  h.push({ n: 6 }, { group: 'remedy-c1' }, 4000);
  h.push({ n: 7 }, { group: 'remedy-c1' }, 4000 + GAP);
  assert.equal(h.size, 3);
  h.pop();
  h.push({ n: 8 }, { group: 'remedy-c1' }, 4100);
  assert.equal(h.size, 3, '되돌린 뒤 치는 글은 앞 묶음에 붙지 않는다');
});
