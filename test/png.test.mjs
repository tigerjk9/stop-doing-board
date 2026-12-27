// 그림(PNG) 자리 셈: 긴 이름은 줄을 나누고, 순서는 선언문을 따른다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutDeclaration } from '../js/png.js';

test('긴 이름이 그림 밖으로 나가지 않게 줄을 나눈다', () => {
  const size = (font) => Number(/(\d+)px/.exec(font)[1]);
  const g = { font: '', measureText(t) { return { width: t.length * size(this.font) }; } };
  const long = '가나다라마바사아자차카타파하'.repeat(3).slice(0, 40);
  const stop = (title) => ({ title, hours: 3, votes: 1, worry: '', remedy: '' });
  const d = {
    title: '긴 회의 이름 '.repeat(10).trim(), date: '2026-12-22', people: 6, stops: [stop(long), stop('둘째')], moreStops: [], focus: [],
    lighten: [{ title: long, hours: 1, mandatory: true, how: '함께' }], returned: 6, unknown: 0,
  };
  const { ops } = layoutDeclaration(g, d);
  const texts = ops.filter((o) => o.k === 't');
  for (const o of texts) {
    const w = o.t.length * size(o.font);
    assert.ok(o.align === 'right' ? o.x - w >= 0 : o.x + w <= 1240, `${o.t} (${o.x}, ${w})`);
  }
  assert.ok(texts.findIndex((o) => o.t === '둘째') > texts.findIndex((o) => long.startsWith(o.t) && o.t.length > 5));
});
