// 덜 하기 회의 — 스티커 투표. 사람은 이름 없이 '1번, 2번'으로만 센다.
// 두 가지 스티커: 그만(stop) · 힘 모을(focus). 사람마다 종류별로 perPerson장, 한 카드에 종류별 한 장.
// 의무로 잠근 카드에는 그만 스티커를 붙일 수 없다. 판 위에 놓인 카드에만 붙인다.
import { findCard, emptyLists, moveCard } from './board.js';

export const KINDS = ['stop', 'focus'];
export const KIND_NAME = { stop: '그만 스티커', focus: '힘 모을 스티커' };
export const MAX_PEOPLE = 30;
export const MAX_PER_PERSON = 10;

export function used(m, person, kind) {
  return (m.votes[kind]?.[person] || []).length;
}

export function remaining(m, person, kind) {
  return Math.max(0, m.perPerson - used(m, person, kind));
}

export function hasVoted(m, person, kind, id) {
  return (m.votes[kind]?.[person] || []).includes(id);
}

/**
 * 스티커 붙이기/떼기(같은 사람이 같은 카드를 다시 누르면 뗀다).
 * @returns {{meeting, result: 'added'|'removed'|'locked'|'limit'|'not-on-board'|'bad-person'|'bad-kind'|'missing'}}
 */
export function castVote(m, person, kind, id) {
  if (!KINDS.includes(kind)) return { meeting: m, result: 'bad-kind' };
  if (!Number.isInteger(person) || person < 0 || person >= m.people) return { meeting: m, result: 'bad-person' };
  const card = findCard(m, id);
  if (!card) return { meeting: m, result: 'missing' };
  const list = m.votes[kind][person] || [];
  const lists = m.votes[kind].slice();
  if (list.includes(id)) {
    lists[person] = list.filter((x) => x !== id);
    return { meeting: { ...m, votes: { ...m.votes, [kind]: lists } }, result: 'removed' };
  }
  if (card.place !== 'board') return { meeting: m, result: 'not-on-board' };
  if (kind === 'stop' && card.mandatory) return { meeting: m, result: 'locked' };
  if (list.length >= m.perPerson) return { meeting: m, result: 'limit' };
  lists[person] = [...list, id];
  return { meeting: { ...m, votes: { ...m.votes, [kind]: lists } }, result: 'added' };
}

/** 카드마다 스티커 수 */
export function tally(m) {
  const out = {};
  for (const c of m.cards) out[c.id] = { stop: 0, focus: 0 };
  for (const kind of KINDS) {
    for (const list of m.votes[kind]) for (const id of list) if (out[id]) out[id][kind] += 1;
  }
  return out;
}

/**
 * 모인 사람 수·사람마다 장수 바꾸기. 줄이면 뒤에 붙인 스티커부터 뗀다.
 * 빈 칸이나 숫자가 아닌 값은 이전 값을 그대로 둔다.
 */
export function resizeVoting(m, people, perPerson) {
  const read = (v, old, max) => (String(v ?? '').trim() === '' || !Number.isFinite(Number(v)) ? old : Math.min(max, Math.max(1, Math.round(Number(v)))));
  const p = read(people, m.people, MAX_PEOPLE);
  const k = read(perPerson, m.perPerson, MAX_PER_PERSON);
  const votes = {};
  for (const kind of KINDS) {
    const lists = emptyLists(p);
    for (let i = 0; i < p; i++) lists[i] = (m.votes[kind][i] || []).slice(0, k);
    votes[kind] = lists;
  }
  return { ...m, people: p, perPerson: k, votes };
}

/** 그만 스티커가 많은 순(같으면 든 시간이 큰 순, 그다음 만든 순) */
export function rankByStop(m, cards) {
  const t = tally(m);
  const order = new Map(m.cards.map((c, i) => [c.id, i]));
  return cards.slice().sort((a, b) =>
    t[b.id].stop - t[a.id].stop || (b.hours ?? -1) - (a.hours ?? -1) || order.get(a.id) - order.get(b.id));
}

/**
 * 판 위에서 그만 스티커가 많은 카드부터 그만둠 통으로(빈자리만큼).
 * 마지막 자리에 스티커 수가 같은 카드가 더 있으면 그 자리는 비우고 tie로 알린다(사람이 이야기해 정하도록).
 * @returns {{meeting, moved: string[], tie: string[]}}
 */
export function moveTopStops(m, slots = 5) {
  const inBin = m.cards.filter((c) => c.place === 'stop').length;
  const free = Math.max(0, slots - inBin);
  const t = tally(m);
  const cands = rankByStop(m, m.cards.filter((c) => c.place === 'board' && !c.mandatory && t[c.id].stop > 0));
  if (!free || !cands.length) return { meeting: m, moved: [], tie: [] };
  let take = cands.slice(0, free);
  let tie = [];
  if (cands.length > free) {
    const edge = t[take[take.length - 1].id].stop;
    if (t[cands[free].id].stop === edge) {
      tie = cands.filter((c) => t[c.id].stop === edge).map((c) => c.id);
      take = take.filter((c) => t[c.id].stop > edge);
    }
  }
  let next = m;
  for (const c of take) next = moveCard(next, c.id, { place: 'stop' }).meeting;
  return { meeting: next, moved: take.map((c) => c.id), tie };
}
