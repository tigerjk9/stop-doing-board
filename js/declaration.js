// 덜 하기 회의 — 선언문 한 장 만들기: 하지 않을 다섯 · 집중할 셋 · 그만두면 생길 걱정과 대책 (+ 하되 덜 품 들게 할 일).
// 고르는 규칙
//  - 하지 않을 다섯: 그만둠 통에 넣은 카드. 그만 스티커가 많은 순, 같으면 든 시간이 큰 순, 그다음 만든 순. 여섯째부터는 '그 밖에'.
//  - 집중할 셋: 그만둠 통 밖의 카드 가운데 힘 모을 스티커가 한 장이라도 붙은 것. 많은 순, 같으면 배움 쪽으로 높이 놓인 순.
//  - 자르는 자리에서 스티커 수가 같은 카드가 넘치면 tie에 담아 화면에서 알린다(앱이 대신 정하지 않는다).
import { tally, rankByStop } from './votes.js';
import { cleanText, cleanNote } from './format.js';

export const STOP_SLOTS = 5;
export const FOCUS_SLOTS = 3;

export const HEADINGS = {
  title: '덜 하기 선언',
  stops: '하지 않을 다섯',
  focus: '집중할 셋',
  worries: '그만두면 생길 걱정과 대책',
  lighten: '하되 덜 품 들게 할 일',
  returned: '내년에 돌아오는 시간',
  review: '3월 돌아보기',
};

function tieAt(list, slots, score) {
  if (list.length <= slots) return [];
  const edge = score(list[slots - 1]);
  if (score(list[slots]) !== edge) return [];
  return list.filter((c) => score(c) === edge);
}

export function buildDeclaration(m) {
  const t = tally(m);
  const order = new Map(m.cards.map((c, i) => [c.id, i]));
  const stopsAll = rankByStop(m, m.cards.filter((c) => c.place === 'stop'));
  const focusCands = m.cards
    // 그만둘 일과 '덜 품 들게' 칸의 일은 집중할 일로 세지 않는다(한 카드가 두 목록에 나오지 않게)
    .filter((c) => c.place !== 'stop' && c.place !== 'lighten' && t[c.id].focus > 0)
    .sort((a, b) => t[b.id].focus - t[a.id].focus
      || (b.place === 'board' ? b.y : -1) - (a.place === 'board' ? a.y : -1)
      || order.get(a.id) - order.get(b.id));
  const stopItem = (c) => ({ id: c.id, title: c.title, hours: c.hours, votes: t[c.id].stop, worry: c.worry || '', remedy: c.remedy || '' });
  const returnedCards = stopsAll;
  return {
    title: m.title || '',
    date: m.date || '',
    people: m.people,
    stops: stopsAll.slice(0, STOP_SLOTS).map(stopItem),
    moreStops: stopsAll.slice(STOP_SLOTS).map(stopItem),
    stopTie: tieAt(stopsAll, STOP_SLOTS, (c) => t[c.id].stop).map((c) => c.title),
    focus: focusCands.slice(0, FOCUS_SLOTS).map((c) => ({ id: c.id, title: c.title, hours: c.hours, votes: t[c.id].focus })),
    focusTie: tieAt(focusCands, FOCUS_SLOTS, (c) => t[c.id].focus).map((c) => c.title),
    lighten: m.cards.filter((c) => c.place === 'lighten').map((c) => ({ id: c.id, title: c.title, hours: c.hours, mandatory: !!c.mandatory, how: c.how || '' })),
    returned: Math.round(returnedCards.reduce((s, c) => s + (c.hours ?? 0), 0) * 10) / 10,
    unknown: returnedCards.filter((c) => c.hours == null).length,
  };
}

export function isEmptyDeclaration(d) {
  return !d.stops.length && !d.focus.length && !d.lighten.length;
}

/** 링크에 담을 꼴(짧은 열쇠). 그만둔 일은 순위대로 모두 담는다 */
export function toCompact(d) {
  return {
    v: 1,
    t: d.title,
    d: d.date,
    n: d.people,
    s: [...d.stops, ...d.moreStops].map((x) => [x.title, x.hours, x.votes, x.worry, x.remedy]),
    f: d.focus.map((x) => [x.title, x.hours, x.votes]),
    l: d.lighten.map((x) => [x.title, x.hours, x.mandatory ? 1 : 0, x.how]),
  };
}

const LIMIT = 60;
const hoursOk = (h) => h === null || (typeof h === 'number' && Number.isFinite(h) && h >= 0 && h <= 2000);
const intOk = (v) => Number.isInteger(v) && v >= 0 && v <= 300;
const strOk = (s, max) => typeof s === 'string' && s.length <= max;

/** 링크에서 꺼낸 꼴 → 선언문. 어긋나면 null */
export function fromCompact(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return null;
  if (!strOk(o.t, 80) || !strOk(o.d, 10) || !Number.isInteger(o.n) || o.n < 1 || o.n > 30) return null;
  for (const k of ['s', 'f', 'l']) if (!Array.isArray(o[k]) || o[k].length > LIMIT) return null;
  const okRow = (r, n) => Array.isArray(r) && r.length === n && strOk(r[0], 40) && r[0].trim() && hoursOk(r[1]);
  if (!o.s.every((r) => okRow(r, 5) && intOk(r[2]) && strOk(r[3], 240) && strOk(r[4], 240))) return null;
  if (!o.f.every((r) => okRow(r, 3) && intOk(r[2]))) return null;
  if (!o.l.every((r) => okRow(r, 4) && (r[2] === 0 || r[2] === 1) && strOk(r[3], 240))) return null;
  if (o.d && !/^\d{4}-\d{2}-\d{2}$/.test(o.d)) return null;
  const stops = o.s.map((r) => ({ title: cleanText(r[0], 40), hours: r[1], votes: r[2], worry: cleanNote(r[3]), remedy: cleanNote(r[4]) }));
  const d = {
    title: cleanText(o.t, 80),
    date: o.d,
    people: o.n,
    stops: stops.slice(0, STOP_SLOTS),
    moreStops: stops.slice(STOP_SLOTS),
    stopTie: [],
    focus: o.f.map((r) => ({ title: cleanText(r[0], 40), hours: r[1], votes: r[2] })),
    focusTie: [],
    lighten: o.l.map((r) => ({ title: cleanText(r[0], 40), hours: r[1], mandatory: r[2] === 1, how: cleanNote(r[3]) })),
  };
  d.returned = Math.round(stops.reduce((s, x) => s + (x.hours ?? 0), 0) * 10) / 10;
  d.unknown = stops.filter((x) => x.hours == null).length;
  return isEmptyDeclaration(d) ? null : d;
}

/** 선언문 파일 이름: 덜하기선언-2026-12-20-4학년-교육과정-평가회.json */
export function declarationFileName(d, ext) {
  const slug = cleanText(d.title, 30).replace(/[\\/:*?"<>|#%&{}$!'`@+=]/g, '').replace(/\s+/g, '-');
  return `덜하기선언-${d.date || '날짜없음'}${slug ? `-${slug}` : ''}.${ext}`;
}

/** 선언문을 글로(복사·나눔용) */
export function declarationText(d) {
  const L = [];
  const h = (x) => (x == null ? '시간 안 적음' : `${Math.round(x * 10) / 10}시간`);
  L.push(`${HEADINGS.title}${d.title ? ` · ${d.title}` : ''}`);
  if (d.date) L.push(d.date);
  L.push('', `[${HEADINGS.stops}]`);
  d.stops.forEach((x, i) => L.push(`${i + 1}. ${x.title} (${h(x.hours)}, 어림)`));
  if (d.moreStops.length) L.push(`그 밖에: ${d.moreStops.map((x) => x.title).join(', ')}`);
  L.push('', `[${HEADINGS.focus}]`);
  d.focus.forEach((x, i) => L.push(`${i + 1}. ${x.title}`));
  L.push('', `[${HEADINGS.worries}]`);
  [...d.stops, ...d.moreStops].forEach((x) => L.push(`- ${x.title}: 걱정 ${x.worry || '(안 적음)'} / 대책 ${x.remedy || '(안 적음)'}`));
  if (d.lighten.length) {
    L.push('', `[${HEADINGS.lighten}]`);
    d.lighten.forEach((x) => L.push(`- ${x.title}${x.mandatory ? ' (의무)' : ''}: ${x.how || '(방법 안 적음)'}`));
  }
  L.push('', `${HEADINGS.returned}: 약 ${Math.round(d.returned)}시간 (회의에서 적은 어림값)`);
  return L.join('\n');
}
