import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtNum, hoursLabel, aboutHours, parseHours, koDate, cleanText, cleanNote, todayISO } from '../js/format.js';

test('parseHours: 빈 칸은 null, 못 읽으면 undefined', () => {
  assert.equal(parseHours(''), null);
  assert.equal(parseHours('  '), null);
  assert.equal(parseHours(null), null);
  assert.equal(parseHours('12'), 12);
  assert.equal(parseHours('12시간'), 12);
  assert.equal(parseHours(' 1.5 '), 1.5);
  assert.equal(parseHours('1,5'), 1.5);
  assert.equal(parseHours(7), 7);
  for (const bad of ['-3', 'abc', '1e3', '3.4.5', '2001', Infinity, NaN, -1]) assert.equal(parseHours(bad), undefined, String(bad));
});

test('숫자 글자', () => {
  assert.equal(fmtNum(3), '3');
  assert.equal(fmtNum(2.25), '2.3');
  assert.equal(fmtNum(NaN), '0');
  assert.equal(hoursLabel(null), '시간 안 적음');
  assert.equal(hoursLabel(1.5), '1.5시간');
  assert.equal(aboutHours(61.4), '약 61시간');
  assert.equal(aboutHours(7.25), '약 7.3시간');
  assert.equal(aboutHours(0), '약 0시간');
});

test('날짜와 글 다듬기', () => {
  assert.equal(koDate('2026-12-20'), '2026년 12월 20일');
  assert.equal(koDate('x'), '');
  assert.equal(todayISO(new Date(2027, 2, 5)), '2027-03-05');
  assert.equal(cleanText('  학\t예\n회  ', 40), '학 예 회');
  assert.equal(cleanText('가'.repeat(50), 40).length, 40);
  assert.equal(cleanNote('a\r\nb\n\n\n\nc'), 'a\nb\n\nc');
});
