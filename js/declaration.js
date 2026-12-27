// 덜 하기 회의 — 선언문 한 장 만들기: 하지 않을 다섯 · 집중할 셋 · 그만두면 생길 걱정과 대책 (+ 하되 덜 품 들게 할 일).
// 고르는 규칙
//  - 하지 않을 다섯: 그만둠 통에 넣은 카드. 그만 스티커가 많은 순, 같으면 든 시간이 큰 순, 그다음 만든 순. 여섯째부터는 '그 밖에'.
//  - 집중할 셋: 그만둠 통 밖의 카드 가운데 힘 모을 스티커가 한 장이라도 붙은 것. 많은 순, 같으면 배움 쪽으로 높이 놓인 순.
//  - 자르는 자리에서 스티커 수가 같은 카드가 넘치면 tie에 담아 화면에서 알린다(앱이 대신 정하지 않는다).
//  - 사람이 위·아래로 바꾼 순서는 meeting.order에 카드 id로 남고, 스티커 순보다 앞선다. 뒤에 들어온 카드는 그 아래에 붙는다.
import { MAX_CARDS } from './board.js';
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

function byHand(m, kind, list) {
  const ids = m.order?.[kind] || [];
  const at = (c) => { const i = ids.indexOf(c.id); return i < 0 ? ids.length : i; };
  return list.sort((a, b) => at(a) - at(b));
}

/** 선언문에 오를 차례대로 줄 세운 카드. kind: 'stop' 그만둠 통의 카드, 'focus' 힘 모을 스티커를 받은 카드 */
export function ranked(m, kind) {
  if (kind === 'stop') return byHand(m, 'stop', rankByStop(m, m.cards.filter((c) => c.place === 'stop')));
  const t = tally(m);
  const order = new Map(m.cards.map((c, i) => [c.id, i]));
  return byHand(m, 'focus', m.cards
    // 그만둘 일과 '덜 품 들게' 칸의 일은 집중할 일로 세지 않는다(한 카드가 두 목록에 나오지 않게)
    .filter((c) => c.place !== 'stop' && c.place !== 'lighten' && t[c.id].focus > 0)
    .sort((a, b) => t[b.id].focus - t[a.id].focus
      || (b.place === 'board' ? b.y : -1) - (a.place === 'board' ? a.y : -1)
      || order.get(a.id) - order.get(b.id)));
}

/** 선언문 순서에서 한 칸 위(-1)·아래(1)로. 끝이면 받은 회의를 그대로 돌려준다 */
export function moveRank(m, kind, id, dir) {
  const ids = ranked(m, kind).map((c) => c.id);
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return m;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return { ...m, order: { stop: [], focus: [], ...m.order, [kind]: ids } };
}

/** 손으로 바꾼 순서를 지우고 스티커 많은 순으로 */
export function clearRank(m, kind) {
  const order = { stop: [], focus: [], ...m.order, [kind]: [] };
  const { order: _, ...rest } = m;
  return order.stop.length || order.focus.length ? { ...rest, order } : rest;
}

export function buildDeclaration(m) {
  const t = tally(m);
  const stopsAll = ranked(m, 'stop');
  const focusCands = ranked(m, 'focus');
  // 사람이 이미 순서를 정한 동점은 다시 묻지 않는다
  const tie = (kind, list, slots) => {
    const same = tieAt(list, slots, (c) => t[c.id][kind]);
    return same.every((c) => m.order?.[kind]?.includes(c.id)) ? [] : same.map((c) => c.title);
  };
  const stopItem = (c) => ({ id: c.id, title: c.title, hours: c.hours, votes: t[c.id].stop, worry: c.worry || '', remedy: c.remedy || '' });
  const returnedCards = stopsAll;
  return {
    title: m.title || '',
    date: m.date || '',
    people: m.people,
    stops: stopsAll.slice(0, STOP_SLOTS).map(stopItem),
    moreStops: stopsAll.slice(STOP_SLOTS).map(stopItem),
    stopTie: tie('stop', stopsAll, STOP_SLOTS),
    focus: focusCands.slice(0, FOCUS_SLOTS).map((c) => ({ id: c.id, title: c.title, hours: c.hours, votes: t[c.id].focus })),
    // 셋에 들지 못한 카드(화면에서 순서를 바꿀 때만 쓰고, 링크·그림·인쇄에는 담지 않는다)
    moreFocus: focusCands.slice(FOCUS_SLOTS).map((c) => ({ id: c.id, title: c.title, hours: c.hours, votes: t[c.id].focus })),
    focusTie: tie('focus', focusCands, FOCUS_SLOTS),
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

const LIMIT = MAX_CARDS; // 회의에 만들 수 있는 카드 수만큼(그보다 적게 잡으면 보낸 링크가 열리지 않는다)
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
