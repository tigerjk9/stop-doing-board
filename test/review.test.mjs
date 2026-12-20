import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REVIEW_OPTIONS, emptyReview, normalizeReview, markReview, summarizeReview, isReviewSeason } from '../js/review.js';

test('보기 셋: 정말 안 했어요 / 다시 했어요 / 줄여서 했어요', () => {
  assert.deepEqual(REVIEW_OPTIONS.map((o) => o.label), ['정말 안 했어요', '다시 했어요', '줄여서 했어요']);
});

test('표시하고, 같은 표시를 다시 누르면 지운다', () => {
  let r = emptyReview();
  r = markReview(r, 0, 'skipped', 1);
  r = markReview(r, 1, 'redid', 2);
  r = markReview(r, 1, 'reduced', 3);
  assert.deepEqual(r.marks, { 0: 'skipped', 1: 'reduced' });
  r = markReview(r, 0, 'skipped', 4);
  assert.deepEqual(r.marks, { 1: 'reduced' });
  assert.equal(r.updatedAt, 4);
  assert.deepEqual(markReview(r, 2, 'nope').marks, { 1: 'reduced' });
});

test('요약: 표시 안 한 줄도 센다', () => {
  const r = { marks: { 0: 'skipped', 1: 'skipped', 3: 'redid' }, memo: '', updatedAt: 0 };
  assert.deepEqual(summarizeReview(r, 5), { skipped: 2, redid: 1, reduced: 0, none: 2 });
});

test('normalizeReview: 깨진 값 버리기', () => {
  assert.deepEqual(normalizeReview(null), emptyReview());
  assert.deepEqual(normalizeReview({ marks: { '-1': 'skipped', 1.5: 'redid', 2: 'x', 3: 'redid' }, memo: 5 }, 4).marks, { 3: 'redid' });
  assert.equal(normalizeReview({ memo: 'a'.repeat(900) }).memo.length, 400);
});

test('돌아보기 철: 12월 선언이면 다음 해 3월 1일부터', () => {
  assert.equal(isReviewSeason('2026-12-20', new Date(2027, 1, 28)), false);
  assert.equal(isReviewSeason('2026-12-20', new Date(2027, 2, 1)), true);
  assert.equal(isReviewSeason('2027-02-10', new Date(2027, 2, 2)), true, '2월 선언은 그해 3월');
  assert.equal(isReviewSeason('2026-12-20', new Date(2026, 11, 21)), false);
  assert.equal(isReviewSeason('', new Date()), false);
});
