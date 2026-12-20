// 덜 하기 회의 — 2단계 판: 카드를 끌어 놓기(Pointer Events), 키보드로 옮기기, 칸마다 시간 합, 스티커 투표, 모래시계.
import { $, h, lockIcon } from './dom.js';
import { QUADRANT_INFO, quadrantOf, moveCard, moveToQuadrant, placeOnBoard, nudge, jump, totals, hourglassLevels, findCard, whereLabel, quadrantScales, FOOTPRINT } from './board.js';
import { castVote, tally, remaining, hasVoted, KIND_NAME, moveTopStops } from './votes.js';
import { hoursLabel, aboutHours } from './format.js';
import { Hourglass } from './hourglass.js';
import { playPaper, playSand } from './audio.js';

let ctx;
let hg;
const els = new Map();
const poured = new Set();
let selected = null;
let voteMode = false;
let voter = 0;
let kind = 'stop';
let drag = null;
let suppressClick = false;
let scales = { tl: 1, tr: 1, bl: 1, br: 1 };

const STEP = 0.04;
const ARROWS = { ArrowLeft: [-STEP, 0, 'left'], ArrowRight: [STEP, 0, 'right'], ArrowUp: [0, STEP, 'up'], ArrowDown: [0, -STEP, 'down'] };

function tilt(id) {
  let n = 0;
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) % 997;
  return ((n % 33) - 16) / 10;
}

/**
 * 지금 화면에서 판 위 카드 한 장이 차지하는 크기(판에 대한 비율)를 잰다.
 * 두 줄 이름과 한 줄 표(시간·스티커)가 달린 카드로 잰다. 표가 두 줄로 넘치는 카드는 아래 카드에 표 끝이 조금 가릴 수 있지만
 * 이름 줄은 따로 재어 지키므로 가리지 않는다. 판이 안 보이면 기본값.
 */
function measureFootprint() {
  const board = $('board');
  const W = board.clientWidth;
  const H = board.clientHeight;
  if (!W || !H) return FOOTPRINT;
  let probe = $('card-probe');
  if (!probe) {
    probe = h('div', { class: 'card on-board probe', id: 'card-probe', 'aria-hidden': 'true' },
      h('span', { class: 'c-title' }, '가나다라마바사아자차카타파하 가나다라마바사'),
      h('span', { class: 'c-meta' }, h('span', { class: 'c-hours' }, '12시간'), h('span', { class: 'tag stop-tag' }, '그만 3')));
    board.append(probe);
  }
  const title = probe.querySelector('.c-title');
  let band = 0;
  for (const q of board.querySelectorAll('.quad')) {
    const qr = q.getBoundingClientRect();
    const upper = q.classList.contains('q-tl') || q.classList.contains('q-tr');
    for (const lab of q.querySelectorAll('.q-name, .q-total')) {
      const lr = lab.getBoundingClientRect();
      if (!lr.height) continue;
      band = Math.max(band, upper ? lr.bottom - qr.top : qr.bottom - lr.top);
    }
  }
  const gap = 8;
  // 칸 이름이 두 줄로 넘치면 띠가 두꺼워진다: 그릴 때도 카드를 그 띠 밖으로(style.css의 --band)
  board.style.setProperty('--band', `${Math.ceil(band + 4)}px`);
  return {
    w: probe.offsetWidth / W,
    h: probe.offsetHeight / H,
    title: (title.offsetTop + title.offsetHeight + 2) / H,
    band: (band + 4) / H,
    gap: gap / H,
    edge: 8 / W,
    ratio: W / H,
  };
}

export function init(c) {
  ctx = c;
  hg = new Hourglass($('hourglass'), { reduced: ctx.reduced });
  const view = $('view-board');

  view.addEventListener('click', (e) => {
    const el = e.target.closest('.card');
    if (!el || el.classList.contains('ghost')) return;
    if (suppressClick) { suppressClick = false; return; }
    if (voteMode) { vote(el.dataset.id); return; }
    select(selected === el.dataset.id ? null : el.dataset.id);
  });
  view.addEventListener('keydown', onKey);
  view.addEventListener('pointerdown', onDown);
  view.addEventListener('pointermove', onMove);
  view.addEventListener('pointerup', onUp);
  view.addEventListener('pointercancel', () => endDrag(false));
  view.addEventListener('lostpointercapture', () => { if (drag && drag.moved) endDrag(false); });

  $('vote-toggle').addEventListener('click', () => {
    voteMode = !voteMode;
    if (voteMode) select(null, false);
    render();
    ctx.announce(voteMode ? `스티커를 붙입니다. ${voter + 1}번 차례예요.` : '스티커 붙이기를 마쳤어요.');
  });
  $('voter-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-voter]');
    if (!b) return;
    voter = Number(b.dataset.voter);
    render();
    ctx.announce(`${voter + 1}번 차례예요. 그만 스티커 ${remaining(ctx.meeting, voter, 'stop')}장, 힘 모을 스티커 ${remaining(ctx.meeting, voter, 'focus')}장이 남았어요.`);
  });
  $('kind-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    kind = b.dataset.kind;
    render();
  });
  $('auto-stop').addEventListener('click', autoStop);

  $('card-panel').addEventListener('click', (e) => {
    const b = e.target.closest('.cp-btn');
    if (!b || !selected) return;
    if (b.dataset.q) applyMove(selected, { q: b.dataset.q });
    else applyMove(selected, { place: b.dataset.place });
  });
  $('cp-close').addEventListener('click', () => { const id = selected; select(null); focusCard(id); });
  $('go-decl').addEventListener('click', () => ctx.go('decl', { focus: true }));
  $('tray-add').addEventListener('click', () => { ctx.go('make'); $('custom-title').focus(); });
  // 창 크기가 바뀌면 카드 크기를 다시 재어 칸마다 그리기 배율을 맞춘다
  let raf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { if (!$('view-board').hidden) render(); });
  });
}

/** 단계에 들어올 때: 모래시계 크기 맞추기, 새 카드가 쏟아지는 움직임 */
export function onShow() {
  hg.refresh();
  const fresh = ctx.meeting.cards.filter((c) => c.place === 'tray' && !poured.has(c.id));
  fresh.forEach((c, i) => {
    poured.add(c.id);
    const el = els.get(c.id);
    if (!el || ctx.reduced) return;
    el.style.animationDelay = `${Math.min(i * 45, 1100)}ms`;
    el.classList.add('drop-in');
    el.addEventListener('animationend', () => { el.classList.remove('drop-in'); el.style.animationDelay = ''; }, { once: true });
  });
  if (fresh.length && !ctx.reduced) setTimeout(() => playPaper(), 120);
}

/** 새 회의·회의 파일 불러오기 뒤: 고른 카드·스티커 모드·쏟아짐 기록을 비운다 */
export function reset() {
  selected = null;
  voteMode = false;
  voter = 0;
  kind = 'stop';
  poured.clear();
}

function select(id, announce = true) {
  selected = id;
  render();
  if (id && announce) {
    const c = findCard(ctx.meeting, id);
    ctx.announce(`${c.title} 카드를 골랐어요. 아래 단추로 옮기거나, 판 위라면 화살표로 옮기세요.`);
  }
}

function focusCard(id) {
  const el = id && els.get(id);
  if (el && document.contains(el)) el.focus({ preventScroll: false });
}

function cardLabel(card, t) {
  const bits = [card.title, hoursLabel(card.hours)];
  if (card.mandatory) bits.push('의무');
  bits.push(whereLabel(card));
  if (t.stop) bits.push(`그만 스티커 ${t.stop}`);
  if (t.focus) bits.push(`힘 모을 스티커 ${t.focus}`);
  return bits.join(', ');
}

function cardEl(card, t) {
  let el = els.get(card.id);
  if (!el) {
    el = h('button', { type: 'button', class: 'card', dataset: { id: card.id } });
    els.set(card.id, el);
  }
  el.replaceChildren(
    h('span', { class: 'c-title' }, card.title),
    h('span', { class: 'c-meta' },
      h('span', { class: 'c-hours' }, hoursLabel(card.hours)),
      card.mandatory ? h('span', { class: 'tag lock-tag' }, lockIcon(), '의무') : null,
      t.stop ? h('span', { class: 'tag stop-tag' }, `그만 ${t.stop}`) : null,
      t.focus ? h('span', { class: 'tag focus-tag' }, `힘 ${t.focus}`) : null),
  );
  el.setAttribute('aria-label', cardLabel(card, t));
  el.setAttribute('aria-pressed', selected === card.id ? 'true' : 'false');
  el.dataset.place = card.place;
  const onBoard = card.place === 'board';
  el.classList.toggle('on-board', onBoard);
  el.classList.toggle('locked', card.mandatory);
  el.classList.toggle('voted-stop', voteMode && hasVoted(ctx.meeting, voter, 'stop', card.id));
  el.classList.toggle('voted-focus', voteMode && hasVoted(ctx.meeting, voter, 'focus', card.id));
  el.classList.toggle('cant', voteMode && (!onBoard || (kind === 'stop' && card.mandatory)));
  if (onBoard) {
    el.dataset.q = quadrantOf(card.x, card.y);
    el.style.setProperty('--x', `${(card.x * 100).toFixed(2)}%`);
    el.style.setProperty('--y', `${((1 - card.y) * 100).toFixed(2)}%`);
    el.style.setProperty('--tilt', `${tilt(card.id)}deg`);
    el.style.setProperty('--s', String(scales[el.dataset.q]));
    // 아래쪽에 놓인 카드를 위에 그린다: 어긋나게 쌓인 카드의 이름 줄이 보이게
    el.style.zIndex = String(10 + Math.round((1 - card.y) * 100));
  } else {
    delete el.dataset.q;
    el.style.removeProperty('--x');
    el.style.removeProperty('--y');
    el.style.removeProperty('--tilt');
    el.style.removeProperty('--s');
    el.style.zIndex = '';
  }
  return el;
}

function place(container, list) {
  list.forEach((el, i) => {
    if (container.children[i] !== el) container.insertBefore(el, container.children[i] || null);
  });
  while (container.children.length > list.length) container.lastElementChild.remove();
}

export function render() {
  const m = ctx.meeting;
  if (voter >= m.people) voter = 0;
  if (selected && !findCard(m, selected)) selected = null;
  const t = tally(m);
  const tot = totals(m);
  const active = document.activeElement;
  const focusedId = active && active.classList && active.classList.contains('card') ? active.dataset.id : null;

  // 놓을 카드가 없으면 왼쪽 칸을 접어 판을 넓게 쓴다(끌어다 되돌릴 자리와 카드 더 만들기는 남긴다)
  $('board-grid').classList.toggle('tray-folded', m.cards.length > 0 && !m.cards.some((c) => c.place === 'tray'));
  scales = quadrantScales(m, measureFootprint());
  const keep = new Set(m.cards.map((c) => c.id));
  for (const [id, el] of els) if (!keep.has(id)) { el.remove(); els.delete(id); }
  const groups = { tray: [], board: [], stop: [], lighten: [] };
  for (const c of m.cards) groups[c.place].push(cardEl(c, t[c.id]));
  place($('tray'), groups.tray);
  place($('board-cards'), groups.board);
  place($('bin-cards'), groups.stop);
  place($('lane-cards'), groups.lighten);
  if (focusedId && document.activeElement !== els.get(focusedId)) focusCard(focusedId);

  $('tray-count').textContent = `${groups.tray.length}장`;
  $('tray-empty').hidden = groups.tray.length > 0 || m.cards.length === 0;
  $('bin-count').textContent = groups.stop.length ? `${groups.stop.length}장` : '';
  $('bin-empty').hidden = groups.stop.length > 0;
  $('lane-count').textContent = groups.lighten.length ? `${groups.lighten.length}장` : '';
  $('lane-empty').hidden = groups.lighten.length > 0;

  for (const q of ['tl', 'tr', 'bl', 'br']) {
    const x = tot[q];
    $(`qt-${q}`).textContent = x.count ? `${x.count}장 · ${aboutHours(x.hours)}${x.unknown ? ` · 시간 안 적은 카드 ${x.unknown}` : ''}` : '';
  }
  const warm = tot.all.hours > 0 ? tot.br.hours / tot.all.hours : 0;
  document.querySelector('.q-br').style.setProperty('--warm-a', (0.08 + 0.5 * warm).toFixed(3));

  const lv = hourglassLevels(m);
  hg.set(lv);
  $('returned-num').textContent = aboutHours(lv.returned);
  $('cut-num').textContent = aboutHours(lv.cut);
  $('hourglass').setAttribute('aria-label', `모래시계. 내년에 돌아오는 시간 ${aboutHours(lv.returned)}, 품은 크고 배움은 작은 칸 ${aboutHours(lv.cut)}. 어림값.`);

  renderVoteBar();
  renderPanel();
}

function renderVoteBar() {
  const m = ctx.meeting;
  $('view-board').classList.toggle('vote-mode', voteMode);
  const tog = $('vote-toggle');
  tog.setAttribute('aria-pressed', voteMode ? 'true' : 'false');
  tog.textContent = voteMode ? '스티커 다 붙였어요' : '스티커 붙이기';
  $('vote-controls').hidden = !voteMode;
  const seg = $('voter-seg');
  if (seg.children.length !== m.people) {
    seg.replaceChildren(...Array.from({ length: m.people }, (_, i) => h('button', { type: 'button', class: 'seg-btn', dataset: { voter: i } }, `${i + 1}번`)));
  }
  [...seg.children].forEach((b, i) => {
    const spent = remaining(m, i, 'stop') === 0 && remaining(m, i, 'focus') === 0;
    b.setAttribute('aria-pressed', i === voter ? 'true' : 'false');
    b.classList.toggle('spent', spent);
    b.setAttribute('aria-label', `${i + 1}번${spent ? ', 다 붙임' : ''}`);
  });
  for (const b of $('kind-seg').children) b.setAttribute('aria-pressed', b.dataset.kind === kind ? 'true' : 'false');
  $('left-stop').textContent = `남은 ${remaining(m, voter, 'stop')}`;
  $('left-focus').textContent = `남은 ${remaining(m, voter, 'focus')}`;
  let hint;
  if (!voteMode) {
    hint = m.cards.some((c) => c.place === 'tray')
      ? '카드를 끌어 판에 놓으며 이야기하세요. 다 놓으면 스티커를 붙입니다.'
      : '스티커를 붙이고, 그만둘 일을 그만둠 통에 넣으세요.';
  } else if (remaining(m, voter, 'stop') === 0 && remaining(m, voter, 'focus') === 0) {
    hint = `${voter + 1}번은 스티커를 다 붙였어요. 다음 사람을 고르세요.`;
  } else {
    hint = `${voter + 1}번 차례예요. 판 위 카드를 누르면 ${KIND_NAME[kind]}가 붙고, 다시 누르면 떨어져요.`;
  }
  $('vote-hint').textContent = hint;
}

function renderPanel() {
  const panel = $('card-panel');
  const card = selected && findCard(ctx.meeting, selected);
  if (!card || voteMode) { panel.hidden = true; return; }
  panel.hidden = false;
  $('cp-name').textContent = card.title;
  $('cp-where').textContent = `지금: ${whereLabel(card)}`;
  const q = card.place === 'board' ? quadrantOf(card.x, card.y) : null;
  for (const b of panel.querySelectorAll('.cp-btn')) {
    const cur = b.dataset.q ? b.dataset.q === q : b.dataset.place === card.place;
    b.setAttribute('aria-current', cur ? 'true' : 'false');
  }
  const stopBtn = panel.querySelector('[data-place="stop"]');
  stopBtn.textContent = card.mandatory ? '그만둠 통 (잠김)' : '그만둠 통';
}

function pulseWarm() {
  const q = document.querySelector('.q-br');
  q.classList.remove('pulse');
  void q.offsetWidth;
  q.classList.add('pulse');
}

function applyMove(id, target) {
  const m = ctx.meeting;
  const before = findCard(m, id);
  if (!before) return;
  const fp = target.q || target.place === 'board' ? measureFootprint() : null;
  const r = target.q ? moveToQuadrant(m, id, target.q, fp)
    : target.place === 'board' ? placeOnBoard(m, id, target.x, target.y, fp)
      : moveCard(m, id, target);
  if (r.result === 'missing') return;
  const after = findCard(r.meeting, id);
  const wasBr = before.place === 'board' && quadrantOf(before.x, before.y) === 'br';
  ctx.commit(r.meeting);
  if (r.result === 'locked-redirect') {
    ctx.toast(`의무로 잠근 카드는 그만둠 통에 넣지 않아요. ${after.title} 카드를 '어떻게 덜 품 들게 할까'로 옮겼어요.`, 'warn');
    playPaper();
  } else if (after.place === 'stop' && before.place !== 'stop') {
    playSand();
  } else {
    playPaper();
  }
  const isBr = after.place === 'board' && quadrantOf(after.x, after.y) === 'br';
  if (isBr && !wasBr) pulseWarm();
  const el = els.get(id);
  if (el && !ctx.reduced) { el.classList.remove('settle'); void el.offsetWidth; el.classList.add('settle'); }
  const how = r.fit === 'stacked' ? ' 칸이 차서 이 칸 카드를 줄 맞춰 쌓았어요.'
    : r.fit === 'crowded' ? ' 칸에 카드가 아주 많아 이름이 겹칠 수 있어요.'
      : r.nudged ? ' 다른 카드와 겹치지 않게 옆으로 비켜 놓았어요.' : '';
  ctx.announce(`${after.title} 카드를 옮겼어요: ${whereLabel(after)}.${how}`);
  if (r.fit === 'crowded') ctx.toast(`${QUADRANT_INFO[quadrantOf(after.x, after.y)].name} 칸에 카드가 많아 이름이 겹칠 수 있어요. 비슷한 일을 묶거나 다른 칸과 견주어 보세요.`, 'warn');
}

function vote(id) {
  const m = ctx.meeting;
  const card = findCard(m, id);
  const r = castVote(m, voter, kind, id);
  const who = `${voter + 1}번`;
  if (r.result === 'added' || r.result === 'removed') {
    ctx.commit(r.meeting);
    playPaper();
    const left = remaining(r.meeting, voter, kind);
    ctx.announce(`${who}: ${card.title} 카드에 ${KIND_NAME[kind]}를 ${r.result === 'added' ? '붙였어요' : '뗐어요'}. 남은 ${left}장.`);
  } else if (r.result === 'locked') {
    ctx.toast('의무로 잠근 카드에는 그만 스티커를 붙일 수 없어요. 덜 품 들게 할 방법을 이야기해 보세요.', 'warn');
  } else if (r.result === 'limit') {
    ctx.toast(`${who}은 ${KIND_NAME[kind]}를 다 붙였어요. 붙인 카드를 다시 누르면 떼어 옮길 수 있어요.`, 'warn');
  } else if (r.result === 'not-on-board') {
    ctx.toast('판 위에 놓인 카드에만 스티커를 붙여요.', 'warn');
  }
}

function autoStop() {
  const m = ctx.meeting;
  const r = moveTopStops(m, 5);
  const names = (ids) => ids.map((id) => findCard(m, id).title).join(', ');
  const msgs = [];
  if (r.moved.length) {
    ctx.commit(r.meeting);
    playSand();
    msgs.push(`그만 스티커가 많은 ${r.moved.length}장을 그만둠 통에 넣었어요.`);
  }
  if (r.tie.length) msgs.push(`스티커 수가 같은 카드가 있어 남은 자리는 비워 뒀어요: ${names(r.tie)}. 이야기해서 직접 넣어 주세요.`);
  if (!msgs.length) {
    if (m.cards.filter((c) => c.place === 'stop').length >= 5) msgs.push('그만둠 통에 벌써 다섯 장이 있어요.');
    else msgs.push('판 위 카드에 그만 스티커가 아직 없어요.');
  }
  ctx.toast(msgs.join(' '), r.tie.length ? 'warn' : '');
}

function onKey(e) {
  if (e.key === 'Escape') {
    if (drag) { endDrag(false); return; }
    if (selected) { const id = selected; select(null, false); focusCard(id); ctx.announce('고른 카드를 놓았어요.'); }
    return;
  }
  const el = e.target.closest && e.target.closest('.card');
  if (!el || !ARROWS[e.key]) return;
  e.preventDefault();
  const id = el.dataset.id;
  const card = findCard(ctx.meeting, id);
  if (card.place !== 'board') {
    ctx.announce('판 위 카드만 화살표로 옮겨요. Enter로 고른 뒤 칸 단추를 쓰세요.');
    return;
  }
  const [dx, dy, dir] = ARROWS[e.key];
  const fp = measureFootprint();
  const r = e.shiftKey ? jump(ctx.meeting, id, dir, fp) : nudge(ctx.meeting, id, dx, dy, fp);
  if (r.result !== 'ok') { ctx.announce('판 끝이에요.'); return; }
  const qBefore = quadrantOf(card.x, card.y);
  const after = findCard(r.meeting, id);
  const qAfter = quadrantOf(after.x, after.y);
  ctx.commit(r.meeting);
  if (qAfter !== qBefore) {
    playPaper();
    if (qAfter === 'br') pulseWarm();
    ctx.announce(`${after.title}: ${QUADRANT_INFO[qAfter].name}.`);
  }
}

/* ───────── 끌어 놓기 ───────── */
function zoneAt(x, y) {
  const el = document.elementFromPoint(x, y);
  return el ? el.closest('[data-drop]') : null;
}

function onDown(e) {
  const el = e.target.closest('.card');
  if (!el || voteMode || e.button !== 0 || el.classList.contains('ghost')) return;
  const r = el.getBoundingClientRect();
  drag = { id: el.dataset.id, el, x0: e.clientX, y0: e.clientY, pid: e.pointerId, offX: e.clientX - r.left, offY: e.clientY - r.top, w: r.width, h: r.height, moved: false, ghost: null, over: null };
  try { el.setPointerCapture(e.pointerId); } catch { /* 일부 브라우저 */ }
}

function onMove(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
    drag.moved = true;
    const g = drag.el.cloneNode(true);
    g.classList.remove('on-board', 'drop-in', 'settle');
    g.classList.add('ghost');
    g.removeAttribute('aria-pressed');
    g.style.cssText = `width:${drag.w}px;left:0;top:0;`;
    $('drag-layer').append(g);
    drag.ghost = g;
    drag.el.classList.add('lifting');
  }
  e.preventDefault();
  drag.ghost.style.left = `${e.clientX - drag.offX}px`;
  drag.ghost.style.top = `${e.clientY - drag.offY}px`;
  const zone = zoneAt(e.clientX, e.clientY);
  if (zone !== drag.over) {
    if (drag.over) drag.over.classList.remove('over');
    if (zone && zone.id !== 'board') zone.classList.add('over');
    drag.over = zone;
  }
}

function onUp(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  if (!drag.moved) { drag = null; return; }
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 0);
  endDrag(true, e.clientX, e.clientY);
}

function endDrag(drop, x, y) {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.ghost) d.ghost.remove();
  d.el.classList.remove('lifting');
  if (d.over) d.over.classList.remove('over');
  if (!drop) return;
  const zone = zoneAt(x, y);
  if (!zone) return;
  const where = zone.dataset.drop;
  if (where === 'board') {
    const r = $('board').getBoundingClientRect();
    const cx = x - d.offX + d.w / 2;
    const cy = y - d.offY + d.h / 2;
    applyMove(d.id, { place: 'board', x: (cx - r.left) / r.width, y: 1 - (cy - r.top) / r.height });
  } else {
    applyMove(d.id, { place: where });
  }
}
