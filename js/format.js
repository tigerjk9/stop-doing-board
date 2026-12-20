// 덜 하기 회의 — 숫자와 시간 글자. 화면에 나오는 숫자는 모두 사람이 적은 값에서 나온다.

/** 소수 첫째 자리까지, 끝의 .0은 뺀다 */
export function fmtNum(n) {
  if (!Number.isFinite(n)) return '0';
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** 카드 한 장의 시간: 적은 그대로 */
export function hoursLabel(h) {
  return h == null ? '시간 안 적음' : `${fmtNum(h)}시간`;
}

/** 합계: 어림이므로 10시간이 넘으면 정수로 */
export function aboutHours(total) {
  const t = Number.isFinite(total) ? total : 0;
  const v = t >= 10 ? Math.round(t) : Math.round(t * 10) / 10;
  return `약 ${fmtNum(v)}시간`;
}

export const MAX_HOURS = 2000;

/**
 * 입력 칸 글을 시간으로. 빈 칸은 null(안 적음), 읽을 수 없으면 undefined.
 * '12', '1.5', '12시간', ' 3 ' 을 받는다.
 */
export function parseHours(input) {
  if (input == null) return null;
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 && input <= MAX_HOURS ? Math.round(input * 10) / 10 : undefined;
  const s = String(input).trim().replace(/\s*(시간|h|H)$/, '').replace(',', '.');
  if (!s) return null;
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n) || n > MAX_HOURS) return undefined;
  return Math.round(n * 10) / 10;
}

/** 오늘 날짜 YYYY-MM-DD (기기 시간) */
export function todayISO(d = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 2026-12-20 → 2026년 12월 20일 */
export function koDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${Number(m[1])}년 ${Number(m[2])}월 ${Number(m[3])}일` : '';
}

/** 글자 다듬기: 줄바꿈·연속 공백 정리, 길이 자르기 */
export function cleanText(s, max = 60) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** 여러 줄 글(걱정·대책·어떻게): 줄바꿈은 살린다 */
export function cleanNote(s, max = 240) {
  return String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}
