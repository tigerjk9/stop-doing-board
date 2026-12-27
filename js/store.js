// 덜 하기 회의 — 기기 안 저장(localStorage)과 회의 파일(JSON) 내보내기·불러오기.
// 불러온 파일은 믿지 않는다: 모양을 하나하나 확인하고, 고칠 수 있는 것은 고치고(옛 판의 빠진 칸 채우기),
// 고칠 수 없으면 까닭을 한국어로 알리고 거절한다.
import { emptyMeeting, newMid, emptyLists, PLACES, MAX_CARDS, clamp01, sameTitle } from './board.js';
import { resizeVoting, KINDS, MAX_PEOPLE } from './votes.js';
import { cleanText, cleanNote, parseHours, todayISO } from './format.js';
import { normalizeReview } from './review.js';

export const APP = 'stop-doing-board';
export const VERSION = 1;
export const KEY = 'sdb-meeting-v1';
export const SETTINGS_KEY = 'sdb-settings';
export const REVIEW_PREFIX = 'sdb-review-';
export const MAX_FILE = 500000;

export class ImportError extends Error {}

function fail(msg) { throw new ImportError(msg); }

/**
 * 회의 한 벌을 확인·정리한다. 던지는 오류(ImportError)의 message는 그대로 화면에 보여도 되는 문장이다.
 * 옛 판 맞추기: 버전이 없으면 1로 보고, 빠진 칸(사람 수·장수·스티커·걱정/대책 등)은 기본값으로 채운다.
 * 숫자를 글자로 적은 시간("12")은 숫자로 바꾼다.
 */
export function normalizeMeeting(raw, today = todayISO()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('회의 파일 모양이 아니에요.');
  const v = raw.v ?? 1;
  if (!Number.isInteger(v) || v < 1) fail('회의 파일 버전을 읽을 수 없어요.');
  if (v > VERSION) fail('더 새 판의 덜 하기 회의에서 만든 파일이에요. 앱을 새로 고친 뒤 다시 불러 주세요.');
  if (!Array.isArray(raw.cards)) fail('카드 목록이 없어요.');
  if (raw.cards.length > MAX_CARDS) fail(`카드가 너무 많아요(${MAX_CARDS}장까지).`);

  const base = emptyMeeting(/^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : today);
  if (typeof raw.mid === 'string' && /^[a-z0-9]{1,16}$/.test(raw.mid)) base.mid = raw.mid; else delete base.mid;
  base.title = cleanText(raw.title, 80);
  const ids = new Set();
  const cards = [];
  let seq = 0;
  raw.cards.forEach((c, i) => {
    const at = `${i + 1}번째 카드`;
    if (!c || typeof c !== 'object' || Array.isArray(c)) fail(`${at}의 모양이 어긋나요.`);
    const title = cleanText(c.title, 40);
    if (!title) fail(`${at}에 이름이 없어요.`);
    if (cards.some((x) => sameTitle(x.title, title))) fail(`같은 이름의 카드가 두 장 있어요: ${title}`);
    const hours = c.hours === undefined ? null : parseHours(c.hours);
    if (hours === undefined) fail(`${title} 카드의 시간을 읽을 수 없어요.`);
    let id = typeof c.id === 'string' && /^[\w-]{1,24}$/.test(c.id) && !ids.has(c.id) ? c.id : null;
    const place = c.place === undefined ? 'tray' : c.place;
    if (!PLACES.includes(place)) fail(`${title} 카드의 자리를 읽을 수 없어요.`);
    const onBoard = place === 'board';
    if (onBoard && (!Number.isFinite(c.x) || !Number.isFinite(c.y) || c.x < 0 || c.x > 1 || c.y < 0 || c.y > 1)) fail(`${title} 카드의 판 위 위치가 어긋나요.`);
    const mandatory = c.mandatory === true;
    const card = {
      id, title, hours, mandatory,
      place: place === 'stop' && mandatory ? 'lighten' : place,
      x: onBoard ? clamp01(c.x) : null,
      y: onBoard ? clamp01(c.y) : null,
      how: cleanNote(c.how), worry: cleanNote(c.worry), remedy: cleanNote(c.remedy),
    };
    cards.push(card);
    if (id) ids.add(id);
    const n = id && /^c(\d+)$/.exec(id);
    if (n) seq = Math.max(seq, Number(n[1]));
  });
  for (const c of cards) if (!c.id) { seq += 1; while (ids.has(`c${seq}`)) seq += 1; c.id = `c${seq}`; ids.add(c.id); }
  seq = Math.max(seq, Number.isInteger(raw.seq) ? raw.seq : 0);

  const people = Number.isInteger(raw.people) && raw.people >= 1 && raw.people <= MAX_PEOPLE ? raw.people : 6;
  const perPerson = Number.isInteger(raw.perPerson) && raw.perPerson >= 1 && raw.perPerson <= 10 ? raw.perPerson : 3;
  // 스티커: 사람마다 카드 id 목록. 없는 카드·중복·판 밖 카드·잠긴 카드의 그만 스티커는 떼어 낸다
  const byId = new Map(cards.map((c) => [c.id, c]));
  const votes = {};
  for (const kind of KINDS) {
    const src = raw.votes && Array.isArray(raw.votes[kind]) ? raw.votes[kind] : [];
    votes[kind] = emptyLists(people).map((_, p) => {
      const list = Array.isArray(src[p]) ? src[p] : [];
      const seen = new Set();
      return list.filter((id) => {
        const c = byId.get(id);
        if (!c || seen.has(id) || c.place === 'tray') return false;
        if (kind === 'stop' && c.mandatory) return false;
        seen.add(id);
        return true;
      });
    });
  }
  // 선언문에서 손으로 바꾼 순서(없으면 옛 판). 없는 카드와 겹친 것은 버린다
  const known = (l) => (Array.isArray(l) ? l.filter((id, i) => byId.has(id) && l.indexOf(id) === i) : []);
  const order = { stop: known(raw.order?.stop), focus: known(raw.order?.focus) };
  if (order.stop.length || order.focus.length) base.order = order;
  return resizeVoting({ ...base, seq, cards, people, perPerson, votes }, people, perPerson);
}

/** 회의 파일 글(내보내기) */
export function exportMeeting(m, now = new Date()) {
  return JSON.stringify({ app: APP, v: VERSION, savedAt: now.toISOString(), meeting: m }, null, 2);
}

/** 표식이 없는 옛 회의 파일은 불러올 때 새 표식을 받는다 */
const marked = (m) => (m.mid ? m : { ...m, mid: newMid() });

/**
 * 회의 파일 글 → {ok:true, meeting} | {ok:false, error}
 * 감싼 꼴({app, v, meeting})과 회의만 있는 꼴을 모두 받는다.
 */
export function importMeeting(text, today) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: '빈 파일이에요.' };
  if (text.length > MAX_FILE) return { ok: false, error: '파일이 너무 커요.' };
  let o;
  try { o = JSON.parse(text); } catch { return { ok: false, error: 'JSON 파일이 아니거나 깨졌어요.' }; }
  try {
    if (o && typeof o === 'object' && 'meeting' in o) {
      if (o.app !== undefined && o.app !== APP) return { ok: false, error: '덜 하기 회의 파일이 아니에요.' };
      if (Number.isInteger(o.v) && o.v > VERSION) return { ok: false, error: '더 새 판의 덜 하기 회의에서 만든 파일이에요. 앱을 새로 고친 뒤 다시 불러 주세요.' };
      return { ok: true, meeting: marked(normalizeMeeting(o.meeting, today)) };
    }
    return { ok: true, meeting: marked(normalizeMeeting(o, today)) };
  } catch (e) {
    if (e instanceof ImportError) return { ok: false, error: e.message };
    return { ok: false, error: '파일을 읽지 못했어요.' };
  }
}

function safeGet(storage, key) {
  try { return storage ? storage.getItem(key) : null; } catch { return null; }
}

function safeSet(storage, key, value) {
  try { storage.setItem(key, value); return true; } catch { return false; }
}

/** 저장해 둔 회의. 없거나 깨졌으면 새 회의(broken: 깨진 값이 있었는지) */
export function loadMeeting(storage, today = todayISO()) {
  const text = safeGet(storage, KEY);
  if (!text) return { meeting: emptyMeeting(today), broken: false };
  const r = importMeeting(text, today);
  return r.ok ? { meeting: r.meeting, broken: false } : { meeting: emptyMeeting(today), broken: true };
}

export function saveMeeting(storage, m) {
  return safeSet(storage, KEY, exportMeeting(m));
}

export function loadSettings(storage) {
  const out = { sound: true, step: 'make' };
  try {
    const o = JSON.parse(safeGet(storage, SETTINGS_KEY) || '{}');
    if (o.sound === false) out.sound = false;
    if (['make', 'board', 'decl'].includes(o.step)) out.step = o.step;
  } catch { /* 기본값 */ }
  return out;
}

export function saveSettings(storage, s) {
  return safeSet(storage, SETTINGS_KEY, JSON.stringify({ sound: !!s.sound, step: s.step }));
}

export function loadReview(storage, key, count) {
  try { return normalizeReview(JSON.parse(safeGet(storage, REVIEW_PREFIX + key) || 'null'), count); } catch { return normalizeReview(null); }
}

export function saveReview(storage, key, review) {
  return safeSet(storage, REVIEW_PREFIX + key, JSON.stringify(review));
}

/** 저장이 되는 브라우저인지 */
export function storageWorks(storage) {
  const k = 'sdb-probe';
  if (!safeSet(storage, k, '1')) return false;
  try { storage.removeItem(k); } catch { /* 괜찮다 */ }
  return true;
}
