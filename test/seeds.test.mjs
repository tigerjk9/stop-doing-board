import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEED_GROUPS, SEED_TITLES } from '../js/seeds.js';
import { sameTitle } from '../js/board.js';
import { cleanText } from '../js/format.js';

test('목록이 넉넉하고(24장 이상) 무리마다 이름이 있다', () => {
  assert.ok(SEED_TITLES.length >= 24, SEED_TITLES.length);
  for (const g of SEED_GROUPS) {
    assert.ok(g.id && g.name && g.items.length >= 5, g.id);
  }
  assert.equal(new Set(SEED_GROUPS.map((g) => g.id)).size, SEED_GROUPS.length);
});

test('이름이 겹치지 않고(띄어쓰기 무시), 다듬은 모양 그대로, 카드에 들어갈 길이', () => {
  for (let i = 0; i < SEED_TITLES.length; i++) {
    const t = SEED_TITLES[i];
    assert.equal(cleanText(t, 40), t, t);
    assert.ok(t.length <= 16, `${t} 이(가) 길다`);
    for (let j = i + 1; j < SEED_TITLES.length; j++) assert.ok(!sameTitle(t, SEED_TITLES[j]), `${t} 겹침`);
  }
});

test('목록은 이름만: 시간·의무 표시·사람 이름이 없다', () => {
  for (const g of SEED_GROUPS) {
    assert.deepEqual(Object.keys(g).filter((k) => !['id', 'name', 'items', 'note'].includes(k)), []);
    for (const t of g.items) {
      assert.equal(typeof t, 'string');
      assert.ok(!/\d+\s*시간|의무|법정|필수|담당|선생님/.test(t), t);
    }
  }
});

test('교육·훈련 무리에는 의무는 사람이 잠근다는 안내가 붙는다', () => {
  const g = SEED_GROUPS.find((x) => x.id === 'training');
  assert.ok(g.note.includes('직접 잠가'));
});
