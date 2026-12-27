// 덜 하기 회의 — 판(2×2)과 카드 자리. 화면과 떨어진 순수 함수만 둔다(시험하기 쉽게).
// x: 든 품(0 작다 → 1 크다), y: 아이 배움에 닿은 정도(0 낮다 → 1 높다). 가운데(0.5)는 '크다/높다' 쪽으로 친다.
import { cleanText, cleanNote, parseHours } from './format.js';

export const PLACES = ['tray', 'board', 'stop', 'lighten'];
export const QUADRANTS = ['tl', 'tr', 'bl', 'br'];
export const MAX_CARDS = 120;
export const EDGE = 0.04;

export const QUADRANT_INFO = {
  tl: { name: '품은 작고 배움은 큰 일', short: '품 작고 배움 큼', center: [0.25, 0.75] },
  tr: { name: '품도 크고 배움도 큰 일', short: '품 크고 배움 큼', center: [0.75, 0.75] },
  bl: { name: '품도 작고 배움도 작은 일', short: '품 작고 배움 작음', center: [0.25, 0.25] },
  br: { name: '품은 크고 배움은 작은 일', short: '품 크고 배움 작음', center: [0.75, 0.25] },
};

export const PLACE_NAME = {
  tray: '아직 놓지 않은 카드',
  stop: '그만둠 통',
  lighten: '어떻게 덜 품 들게 할까',
};

export function quadrantOf(x, y) {
  const right = x >= 0.5;
  const top = y >= 0.5;
  if (top) return right ? 'tr' : 'tl';
  return right ? 'br' : 'bl';
}

export function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(1 - EDGE, Math.max(EDGE, n));
}

/** 카드가 놓인 자리 이름(판이면 칸 이름) */
export function whereLabel(card) {
  if (card.place === 'board') return QUADRANT_INFO[quadrantOf(card.x, card.y)].name;
  return PLACE_NAME[card.place] || '';
}

export function newMid() {
  return Array.from({ length: 8 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
}

/** mid: 회의를 가리는 표식. 만든 링크가 어느 회의의 것인지 알아보는 데만 쓴다(옛 저장에는 없고, 없는 대로 둔다) */
export function emptyMeeting(date) {
  return { v: 1, mid: newMid(), title: '', date, people: 6, perPerson: 3, seq: 0, cards: [], votes: { stop: emptyLists(6), focus: emptyLists(6) } };
}

export function emptyLists(n) {
  return Array.from({ length: n }, () => []);
}

export function findCard(m, id) {
  return m.cards.find((c) => c.id === id) || null;
}

function replaceCard(m, id, patch) {
  return { ...m, cards: m.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

/** 같은 이름 카드(띄어쓰기·대소문자 무시) */
export function sameTitle(a, b) {
  const k = (s) => cleanText(s).replace(/\s+/g, '').toLowerCase();
  return k(a) === k(b);
}

/**
 * 카드 만들기. 이름이 비었거나 이미 있으면 그대로 돌려주고 이유를 알린다.
 * @returns {{meeting, card?, result: 'ok'|'empty'|'duplicate'|'full'|'bad-hours'}}
 */
export function addCard(m, { title, hours = null, mandatory = false } = {}) {
  const t = cleanText(title, 40);
  if (!t) return { meeting: m, result: 'empty' };
  const dup = m.cards.find((c) => sameTitle(c.title, t));
  if (dup) return { meeting: m, card: dup, result: 'duplicate' };
  if (m.cards.length >= MAX_CARDS) return { meeting: m, result: 'full' };
  const h = parseHours(hours);
  if (h === undefined) return { meeting: m, result: 'bad-hours' };
  const seq = (m.seq || 0) + 1;
  const card = { id: `c${seq}`, title: t, hours: h, mandatory: !!mandatory, place: 'tray', x: null, y: null, how: '', worry: '', remedy: '' };
  return { meeting: { ...m, seq, cards: [...m.cards, card] }, card, result: 'ok' };
}

export function removeCard(m, id) {
  const drop = (l) => (l || []).filter((x) => x !== id);
  return {
    ...m,
    ...(m.order ? { order: { stop: drop(m.order.stop), focus: drop(m.order.focus) } } : null),
    cards: m.cards.filter((c) => c.id !== id),
    votes: { stop: m.votes.stop.map((l) => l.filter((x) => x !== id)), focus: m.votes.focus.map((l) => l.filter((x) => x !== id)) },
  };
}

export function renameCard(m, id, title) {
  const t = cleanText(title, 40);
  if (!t) return { meeting: m, result: 'empty' };
  if (m.cards.some((c) => c.id !== id && sameTitle(c.title, t))) return { meeting: m, result: 'duplicate' };
  return { meeting: replaceCard(m, id, { title: t }), result: 'ok' };
}

export function setHours(m, id, input) {
  const h = parseHours(input);
  if (h === undefined) return { meeting: m, result: 'bad-hours' };
  return { meeting: replaceCard(m, id, { hours: h }), result: 'ok' };
}

export function setNote(m, id, field, text) {
  if (!['how', 'worry', 'remedy'].includes(field)) return m;
  return replaceCard(m, id, { [field]: cleanNote(text) });
}

function dropVotes(m, id, kinds) {
  const votes = { ...m.votes };
  for (const k of kinds) votes[k] = votes[k].map((l) => l.filter((x) => x !== id));
  return { ...m, votes };
}

/**
 * '의무' 잠금. 잠그면 그만 스티커가 떨어지고, 그만둠 통에 있었다면 '덜 품 들게' 칸으로 옮긴다.
 * 무엇이 의무인지는 앱이 정하지 않는다. 사람이 누른 대로만 바꾼다.
 */
export function setMandatory(m, id, on) {
  const card = findCard(m, id);
  if (!card) return { meeting: m, result: 'missing', redirected: false, removedVotes: 0 };
  let next = replaceCard(m, id, { mandatory: !!on });
  let redirected = false;
  let removedVotes = 0;
  if (on) {
    removedVotes = m.votes.stop.reduce((n, l) => n + l.filter((x) => x === id).length, 0);
    next = dropVotes(next, id, ['stop']);
    if (card.place === 'stop') {
      next = replaceCard(next, id, { place: 'lighten', x: null, y: null });
      redirected = true;
    }
  }
  return { meeting: next, result: 'ok', redirected, removedVotes };
}

/**
 * 카드 옮기기. target: {place:'board', x, y} | {place:'stop'|'lighten'|'tray'}
 * - 의무로 잠근 카드를 그만둠 통에 넣으면 '덜 품 들게' 칸으로 간다(result 'locked-redirect').
 * - 놓는 곳(tray)으로 되돌리면 그 카드에 붙은 스티커를 떼어 사람에게 돌려준다.
 */
export function moveCard(m, id, target) {
  const card = findCard(m, id);
  if (!card || !target || !PLACES.includes(target.place)) return { meeting: m, result: 'missing' };
  if (target.place === 'board') {
    return { meeting: replaceCard(m, id, { place: 'board', x: clamp01(target.x), y: clamp01(target.y) }), result: 'ok' };
  }
  if (target.place === 'stop' && card.mandatory) {
    return { meeting: replaceCard(m, id, { place: 'lighten', x: null, y: null }), result: 'locked-redirect' };
  }
  // 판 밖으로 나가면 판 위 자리는 지운다(저장·불러오기와 같은 모양)
  let next = replaceCard(m, id, { place: target.place, x: null, y: null });
  if (target.place === 'tray') next = dropVotes(next, id, ['stop', 'focus']);
  return { meeting: next, result: 'ok' };
}

/**
 * 판 위 카드 한 장이 차지하는 크기(판 너비·높이에 대한 비율).
 * 화면은 실제 카드와 판을 재어 넘기고, 시험과 견본은 이 기본값(노트북 화면의 판 700×620px쯤)을 쓴다.
 * w·h: 카드 너비·높이, title: 카드 위쪽에서 이름이 끝나는 곳까지, band: 칸 이름 띠 높이,
 * gap: 카드 사이 띄움, lap: 어긋나게 쌓을 때 이름 줄 아래 띄움, edge: 칸 가장자리 띄움, ratio: 판 너비÷높이(거리 잴 때 씀).
 * min: 이보다 작게는 그리지 않는 배율(글자가 너무 작아지지 않게). dims: 카드마다 잰 {h, title}(이름이 한 줄이면 더 촘촘히 쌓는다).
 */
export const FOOTPRINT = { w: 0.23, h: 0.14, title: 0.095, band: 0.09, gap: 0.013, lap: 0.007, edge: 0.012, ratio: 1.12 };

function footprint(fp) {
  const f = { ...FOOTPRINT };
  for (const k of Object.keys(FOOTPRINT)) {
    const v = Number(fp && fp[k]);
    if (Number.isFinite(v) && v >= 0 && v < 1) f[k] = v;
  }
  if (fp && Number.isFinite(Number(fp.ratio)) && fp.ratio > 0) f.ratio = Number(fp.ratio);
  f.title = Math.min(f.title, f.h);
  f.dims = (fp && fp.dims) || {};
  f.scales = SCALES.filter((s) => s >= ((fp && fp.min) || 0));
  if (!f.scales.length) f.scales = [1];
  return f;
}

/** 배율 s로 그린 그 카드의 높이와 이름 줄. 잰 값이 없으면 넉넉한 기본값 */
function dim(f, id, s) {
  const d = f.dims[id];
  return d ? { h: d.h * s, title: d.title * s } : { h: f.h, title: f.title };
}

/** 칸 안에서 카드 한가운데가 올 수 있는 범위. 카드가 칸 밖이나 칸 이름 띠 위로 삐져나가지 않게 한다 */
export function quadrantBounds(q, fp) {
  const f = footprint(fp);
  const [cx, cy] = QUADRANT_INFO[q].center;
  const left = cx < 0.5 ? 0 : 0.5;
  const bottom = cy < 0.5 ? 0 : 0.5;
  const upper = bottom === 0.5; // 위 칸은 이름 띠가 위에, 아래 칸은 아래에 있다
  const x0 = left + f.w / 2 + f.edge;
  const x1 = left + 0.5 - f.w / 2 - f.edge;
  const y0 = bottom + f.h / 2 + (upper ? f.edge : f.band);
  const y1 = bottom + 0.5 - f.h / 2 - (upper ? f.band : f.edge);
  // 카드가 칸보다 크면(아주 좁은 화면) 칸 가운데 한 자리만 남긴다
  const fit = (a, b) => (a <= b ? [a, b] : [(a + b) / 2, (a + b) / 2]);
  const [bx0, bx1] = fit(x0, x1);
  const [by0, by1] = fit(y0, y1);
  return { x0: bx0, x1: bx1, y0: by0, y1: by1 };
}

const inside = (v, a, b) => Math.min(b, Math.max(a, v));

/** 칸에 카드가 많으면 그 칸 카드를 조금 작게 그린다(이름이 가려지지 않게). 이보다 작게는 줄이지 않는다 */
export const SCALES = [1, 0.9, 0.8, 0.72];

function scaled(f, s) {
  return { ...f, w: f.w * s, h: f.h * s, title: f.title * s };
}

/** 이 크기로 칸에 이름이 다 보이게 놓을 수 있는 카드 수(이름 줄만큼 어긋나게 쌓을 때) */
export function quadrantCapacity(q, fp, s = 1) {
  const f = scaled(footprint(fp), s);
  const b = quadrantBounds(q, f);
  const cols = Math.floor((b.x1 - b.x0) / (f.w + f.gap) + 1e-9) + 1;
  const rows = Math.floor((b.y1 - b.y0) / (f.title + f.gap) + 1e-9) + 1;
  return cols * rows;
}

/** 카드 n장이 놓인 칸의 그리기 배율 */
export function scaleFor(n, q, fp) {
  const { scales } = footprint(fp);
  for (const s of scales) if (quadrantCapacity(q, fp, s) >= n) return s;
  return scales[scales.length - 1];
}

/** 그릴 자리: 저장한 자리는 두고, 그릴 때만 칸 안쪽(이름 띠와 가운데 선을 넘지 않게)으로 당긴다 */
export function drawnSpot(card, q, fp, s = 1) {
  const f = scaled(footprint(fp), s);
  const b = quadrantBounds(q, { ...f, h: dim(f, card.id, s).h });
  return { x: inside(card.x, b.x0, b.x1), y: inside(card.y, b.y0, b.y1) };
}

/** 배율 s로 그렸을 때 이름 줄이 다른 카드에 가려지는 카드 id. 아래에 놓인 카드를 위에 그린다 */
function hiddenNames(list, q, base, s) {
  const f = scaled(base, s);
  const ps = list.map((c) => ({ id: c.id, ...drawnSpot(c, q, base, s), ...dim(f, c.id, s) })).sort((a, b) => b.y - a.y);
  const out = [];
  ps.forEach((u, i) => {
    const end = u.y + u.h / 2 - u.title; // 이름 줄이 끝나는 높이
    if (ps.slice(i + 1).some((l) => Math.abs(u.x - l.x) < f.w && l.y + l.h / 2 > end - f.lap / 2 && l.y - l.h / 2 < u.y + u.h / 2)) out.push(u.id);
  });
  return out;
}

const cardsIn = (m, q) => m.cards.filter((c) => c.place === 'board' && quadrantOf(c.x, c.y) === q);

/**
 * 칸마다 그리기 배율 {tl, tr, bl, br}. 카드가 놓인 모양을 보고, 이름 줄이 서로 겹치지 않는 가장 큰 배율을 고른다
 * (불러온 회의나 카드를 뺀 뒤에도 맞게 그리려고 저장된 자리로 다시 잰다).
 */
export function quadrantScales(m, fp) {
  const base = footprint(fp);
  const last = base.scales[base.scales.length - 1];
  return Object.fromEntries(QUADRANTS.map((q) => {
    const list = cardsIn(m, q);
    return [q, base.scales.find((s) => !hiddenNames(list, q, base, s).length) ?? last];
  }));
}

/** 가장 작게 그려도 이름 줄이 가려지는 카드가 그 칸에 있는가 */
export function hasHidden(m, q, fp) {
  const base = footprint(fp);
  return hiddenNames(cardsIn(m, q), q, base, base.scales[base.scales.length - 1]).length > 0;
}

/**
 * 가장 작게 그려도 이름 줄이 가려지는 칸만 다시 늘어놓은 모양. 카드가 속한 칸은 바꾸지 않는다.
 * 그리는 데만 쓰고 회의에는 넣지 않는다. 고칠 것이 없으면 받은 회의를 그대로 돌려준다.
 */
export function tidyBoard(m, fp) {
  const spots = {};
  for (const q of QUADRANTS) if (hasHidden(m, q, fp)) Object.assign(spots, arrangeQuadrant(cardsIn(m, q), q, fp).spots);
  if (!Object.keys(spots).length) return m;
  return { ...m, cards: m.cards.map((c) => (spots[c.id] ? { ...c, ...spots[c.id] } : c)) };
}

/** 화면에 보이는 자리로 셈한 결과(next)에서 옮긴 카드만 받고, 나머지는 사람이 놓은 자리(m) 그대로 둔다 */
export function onlyMoved(m, next, id) {
  return { ...next, cards: next.cards.map((c) => (c.id === id ? c : findCard(m, c.id))) };
}

/** 두 카드가 겹치나(카드 전체) */
function covers(a, b, f) {
  return Math.abs(a.x - b.x) < f.w + f.gap - 1e-9 && Math.abs(a.y - b.y) < f.h + f.gap - 1e-9;
}
/** 두 카드의 이름 줄이 겹치나. 아래에 놓인 카드를 위에 그리므로(화면이 그렇게 쌓는다) 이름 줄만 비켜 있으면 둘 다 읽힌다 */
function coversTitle(a, b, f) {
  return Math.abs(a.x - b.x) < f.w + f.gap - 1e-9 && Math.abs(a.y - b.y) < f.title + f.gap - 1e-9;
}

/** 칸 왼쪽 위 구석부터 줄 맞춘 자리들 */
function lattice(b, dx, dy) {
  const out = [];
  for (let x = b.x0; x <= b.x1 + 1e-9; x += dx) for (let y = b.y1; y >= b.y0 - 1e-9; y -= dy) out.push({ x, y });
  return out;
}

/**
 * 판에 놓을 자리 찾기. 놓은 자리가 비었으면 그대로(칸 안쪽으로만 당긴다),
 * 다른 카드와 겹치면 같은 칸 안의 가장 가까운 빈자리로 비켜 놓는다.
 * 빈자리가 없으면 이름 줄이 보이게 어긋나게 쌓고, 칸에 카드가 많으면 그 칸 카드를 조금 작게 그린다(scale).
 * @returns {{x, y, q, scale, fit: 'free'|'stacked'|'crowded', moved: boolean}}
 */
export function findSpot(m, id, x, y, fp) {
  const base = footprint(fp);
  const q = quadrantOf(clamp01(x), clamp01(y));
  const mates = m.cards.filter((c) => c.id !== id && c.place === 'board' && Number.isFinite(c.x) && Number.isFinite(c.y) && quadrantOf(c.x, c.y) === q);
  const scale = scaleFor(mates.length + 1, q, base);
  const f = scaled(base, scale);
  const b = quadrantBounds(q, f);
  const want = { x: inside(clamp01(x), b.x0, b.x1), y: inside(clamp01(y), b.y0, b.y1) };
  const others = mates.map((c) => ({ x: inside(c.x, b.x0, b.x1), y: inside(c.y, b.y0, b.y1) }));
  const r4 = (v) => Math.round(v * 10000) / 10000;
  const out = (p, fit) => ({ x: r4(p.x), y: r4(p.y), q, scale, fit, moved: Math.abs(p.x - clamp01(x)) > 1e-6 || Math.abs(p.y - clamp01(y)) > 1e-6 });
  if (!others.some((o) => covers(want, o, f))) return out(want, 'free');

  // 후보: 칸 안을 판의 0.5%마다 훑은 자리 + 구석부터 줄 맞춘 자리(빈틈없이 채우려고)
  const step = 0.005;
  const cands = [];
  for (let cx = b.x0; cx <= b.x1 + 1e-9; cx += step) for (let cy = b.y0; cy <= b.y1 + 1e-9; cy += step) cands.push({ x: cx, y: cy });
  cands.push(...lattice(b, f.w + f.gap, f.h + f.gap), ...lattice(b, f.w + f.gap, f.title + f.gap));
  const dist = (p) => Math.hypot((p.x - want.x) * f.ratio, p.y - want.y);
  const nearest = (ok) => {
    let best = null;
    let bd = Infinity;
    for (const p of cands) {
      if (!ok(p)) continue;
      const d = dist(p);
      if (d < bd) { best = p; bd = d; }
    }
    return best;
  };
  const free = nearest((p) => !others.some((o) => covers(p, o, f)));
  if (free) return out(free, 'free');
  // 빈자리가 없으면 이름 줄만 비켜 어긋나게 얹는다(아래 카드를 위에 그리므로 둘 다 이름이 보인다)
  const stacked = nearest((p) => !others.some((o) => coversTitle(p, o, f)));
  if (stacked) return out(stacked, 'stacked');
  return { ...out(want, 'full'), moved: true };
}

/**
 * 칸이 꽉 찼을 때: 그 칸 카드를 세로줄 몇 개로 다시 늘어놓는다. 왼쪽·오른쪽, 위·아래 차례는 지금 자리를 따른다.
 * 카드 사이는 카드 높이만큼 벌리되, 모자라면 이름 줄만큼까지 좁혀 어긋나게 쌓는다. 칸은 바꾸지 않는다.
 * @param list [{id, x, y}] 칸 안 카드(새 카드 포함)
 * @returns {{spots: {[id]: {x, y}}, scale, fit: 'stacked'|'crowded'}}
 */
export function arrangeQuadrant(list, q, fp) {
  const base = footprint(fp);
  const n = list.length;
  const r4 = (v) => Math.round(v * 10000) / 10000;
  const byX = list.slice().sort((u, v) => u.x - v.x || v.y - u.y);
  const layouts = base.scales.map((scale) => {
    const f = scaled(base, scale);
    const b = quadrantBounds(q, f);
    const cols = Math.max(1, Math.min(n, Math.floor((b.x1 - b.x0) / (f.w + f.gap) + 1e-9) + 1));
    const top = b.y1 + f.h / 2;
    const room = b.y1 - b.y0 + f.h;
    const spots = {};
    let ok = true;
    for (let k = 0; k < cols; k++) {
      const col = byX.slice(Math.floor((k * n) / cols), Math.floor(((k + 1) * n) / cols)).sort((u, v) => v.y - u.y);
      const ds = col.map((c) => dim(f, c.id, scale));
      const need = ds.reduce((sum, d, i) => sum + (i < ds.length - 1 ? d.title + f.lap : d.h), 0);
      if (need > room + 1e-9) ok = false;
      const slack = (room - need) / Math.max(1, col.length - 1);
      let edge = top;
      col.forEach((c, i) => {
        // 세로줄이 하나면 품의 많고 적음(가로 자리)은 그대로 둔다
        const x = cols > 1 ? b.x0 + (k * (b.x1 - b.x0)) / (cols - 1) : inside(c.x, b.x0, b.x1);
        spots[c.id] = { x: r4(x), y: r4(Math.max(edge - ds[i].h / 2, top - room + ds[i].h / 2)) };
        edge -= Math.max(0, Math.min(ds[i].title + f.lap + slack, ds[i].h + f.gap));
      });
    }
    return { spots, scale, fit: ok ? 'stacked' : 'crowded' };
  });
  return layouts.find((l) => l.fit === 'stacked') || layouts[layouts.length - 1];
}

/**
 * 판 위 한 점에 놓기. 겹치면 같은 칸의 빈자리로 비켜 놓고(nudged),
 * 빈자리가 없으면 그 칸 카드를 줄 맞춰 어긋나게 쌓는다(fit 'stacked', 다른 카드도 칸 안에서 자리를 옮긴다).
 */
export function placeOnBoard(m, id, x, y, fp) {
  const card = findCard(m, id);
  if (!card) return { meeting: m, result: 'missing' };
  const s = findSpot(m, id, x, y, fp);
  const asked = { x: clamp01(x), y: clamp01(y) };
  if (s.fit !== 'full') {
    const r = moveCard(m, id, { place: 'board', x: s.x, y: s.y });
    return { ...r, fit: s.fit, scale: s.scale, nudged: Math.hypot(s.x - asked.x, s.y - asked.y) > 0.02 };
  }
  const mates = m.cards
    .filter((c) => c.id !== id && c.place === 'board' && quadrantOf(c.x, c.y) === s.q)
    .map((c) => ({ id: c.id, x: c.x, y: c.y }));
  const a = arrangeQuadrant([...mates, { id, x: s.x, y: s.y }], s.q, fp);
  let next = moveCard(m, id, { place: 'board', ...a.spots[id] });
  if (next.result !== 'ok') return { ...next, fit: a.fit, scale: a.scale, nudged: true };
  next = next.meeting;
  next = { ...next, cards: next.cards.map((c) => (a.spots[c.id] && c.id !== id ? { ...c, ...a.spots[c.id] } : c)) };
  return { meeting: next, result: 'ok', fit: a.fit, scale: a.scale, nudged: true };
}

/** 칸 단추로 옮길 때: 칸 왼쪽 위 구석부터 빈자리를 채운다 */
export function spotInQuadrant(m, q, exceptId = null, fp) {
  const b = quadrantBounds(q, fp);
  const s = findSpot(m, exceptId, b.x0, b.y1, fp);
  return { x: s.x, y: s.y };
}

export function moveToQuadrant(m, id, q, fp) {
  if (!QUADRANTS.includes(q)) return { meeting: m, result: 'missing' };
  const card = findCard(m, id);
  if (card && card.place === 'board' && quadrantOf(card.x, card.y) === q) return { meeting: m, result: 'ok' };
  // 칸 왼쪽 위 구석을 겨냥해 놓는다: 빈자리를 찾고, 없으면 끌어 놓을 때처럼 쌓는다
  const b = quadrantBounds(q, fp);
  return placeOnBoard(m, id, b.x0, b.y1, fp);
}

/**
 * 화살표로 조금씩. 판 밖 카드는 움직이지 않는다.
 * 카드가 칸 가운데 선에 걸치지 않게 칸 안쪽에서 멈추고, 칸 끝에서 한 번 더 누르면 옆 칸 안쪽 끝으로 넘어간다.
 */
export function nudge(m, id, dx, dy, fp) {
  const card = findCard(m, id);
  if (!card || card.place !== 'board') return { meeting: m, result: 'not-on-board' };
  const q0 = quadrantOf(card.x, card.y);
  const b0 = quadrantBounds(q0, fp);
  const x = inside(card.x + dx, b0.x0, b0.x1);
  const y = inside(card.y + dy, b0.y0, b0.y1);
  if (Math.abs(x - card.x) > 1e-6 || Math.abs(y - card.y) > 1e-6) return moveCard(m, id, { place: 'board', x, y });
  const right = card.x >= 0.5;
  const top = card.y >= 0.5;
  let q1 = null;
  if (dx < 0 && right) q1 = top ? 'tl' : 'bl';
  else if (dx > 0 && !right) q1 = top ? 'tr' : 'br';
  else if (dy > 0 && !top) q1 = right ? 'tr' : 'tl';
  else if (dy < 0 && top) q1 = right ? 'br' : 'bl';
  if (!q1) return { meeting: m, result: 'edge' };
  const b1 = quadrantBounds(q1, fp);
  const nx = dx < 0 ? b1.x1 : dx > 0 ? b1.x0 : inside(card.x, b1.x0, b1.x1);
  const ny = dy < 0 ? b1.y1 : dy > 0 ? b1.y0 : inside(card.y, b1.y0, b1.y1);
  return moveCard(m, id, { place: 'board', x: nx, y: ny });
}

/** 옆 칸으로 건너가기(Shift+화살표): 칸 안의 상대 위치는 지킨다 */
export function jump(m, id, dir, fp) {
  const card = findCard(m, id);
  if (!card || card.place !== 'board') return { meeting: m, result: 'not-on-board' };
  let { x, y } = card;
  if (dir === 'left' && x >= 0.5) x -= 0.5;
  else if (dir === 'right' && x < 0.5) x += 0.5;
  else if (dir === 'up' && y < 0.5) y += 0.5;
  else if (dir === 'down' && y >= 0.5) y -= 0.5;
  else return { meeting: m, result: 'edge' };
  return placeOnBoard(m, id, x, y, fp);
}

/** 칸·자리마다 카드 수와 시간 합(안 적은 카드는 합에서 빼고 따로 센다) */
export function totals(m) {
  const blank = () => ({ count: 0, hours: 0, unknown: 0 });
  const out = { tl: blank(), tr: blank(), bl: blank(), br: blank(), tray: blank(), stop: blank(), lighten: blank(), board: blank(), all: blank() };
  for (const c of m.cards) {
    const keys = ['all', c.place];
    if (c.place === 'board') keys.push(quadrantOf(c.x, c.y));
    for (const k of keys) {
      out[k].count += 1;
      if (c.hours == null) out[k].unknown += 1;
      else out[k].hours += c.hours;
    }
  }
  for (const k of Object.keys(out)) out[k].hours = Math.round(out[k].hours * 10) / 10;
  return out;
}

/** 모래시계: 아래칸은 '품 크고 배움 작은 칸'의 시간, 위칸은 그만둠 통의 시간(돌아오는 시간) */
export function hourglassLevels(m) {
  const t = totals(m);
  return { cut: t.br.hours, returned: t.stop.hours, capacity: t.all.hours };
}
