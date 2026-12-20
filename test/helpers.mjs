// 시험용 회의 만들기 도우미
import { emptyMeeting, addCard, moveCard, setMandatory } from '../js/board.js';

export function meetingWith(specs, opts = {}) {
  let m = { ...emptyMeeting('2026-12-20'), title: opts.title ?? '4학년 교육과정 평가회' };
  const ids = {};
  for (const s of specs) {
    const r = addCard(m, { title: s.title, hours: s.hours ?? null });
    m = r.meeting;
    ids[s.title] = r.card.id;
    if (s.mandatory) m = setMandatory(m, r.card.id, true).meeting;
    if (s.at) m = moveCard(m, r.card.id, { place: 'board', x: s.at[0], y: s.at[1] }).meeting;
    if (s.place) m = moveCard(m, r.card.id, { place: s.place }).meeting;
  }
  return { m, ids };
}

export function memStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    map,
  };
}
