// 덜 하기 회의 — 3월 돌아보기: 선언문 링크를 다음 해 3월에 다시 열어, 그만두기로 한 일을 정말 안 했는지 표시한다.
// 표시는 이 기기에만 남는다(선언문마다 따로).

export const REVIEW_OPTIONS = [
  { id: 'skipped', label: '정말 안 했어요' },
  { id: 'redid', label: '다시 했어요' },
  { id: 'reduced', label: '줄여서 했어요' },
];
const IDS = REVIEW_OPTIONS.map((o) => o.id);

export function emptyReview() {
  return { marks: {}, memo: '', updatedAt: 0 };
}

/** 저장된 값 바로잡기: 모르는 표시는 버린다 */
export function normalizeReview(o, count = 60) {
  const r = emptyReview();
  if (!o || typeof o !== 'object') return r;
  if (o.marks && typeof o.marks === 'object') {
    for (const [k, v] of Object.entries(o.marks)) {
      const i = Number(k);
      if (Number.isInteger(i) && i >= 0 && i < count && IDS.includes(v)) r.marks[i] = v;
    }
  }
  if (typeof o.memo === 'string') r.memo = o.memo.slice(0, 400);
  if (Number.isFinite(o.updatedAt)) r.updatedAt = o.updatedAt;
  return r;
}

/** 같은 표시를 다시 누르면 지운다 */
export function markReview(r, index, id, now = Date.now()) {
  const marks = { ...r.marks };
  if (marks[index] === id || !IDS.includes(id)) delete marks[index];
  else marks[index] = id;
  return { ...r, marks, updatedAt: now };
}

export function summarizeReview(r, count) {
  const out = { skipped: 0, redid: 0, reduced: 0, none: 0 };
  for (let i = 0; i < count; i++) {
    const v = r.marks[i];
    if (v) out[v] += 1;
    else out.none += 1;
  }
  return out;
}

/** 선언한 다음 해 3월 1일부터 돌아보기 철(1·2월에 한 선언이면 그해 3월) */
export function isReviewSeason(dateISO, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(dateISO || ''));
  if (!m) return false;
  const y = Number(m[1]);
  const month = Number(m[2]);
  const start = new Date(month <= 2 ? y : y + 1, 2, 1);
  return now >= start;
}
