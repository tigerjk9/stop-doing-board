// 덜 하기 회의 — 1단계 카드 만들기: 회의 준비, 흔한 일 목록에서 고르기, 직접 쓰기, 만든 카드(시간·의무 잠금).
import { $, h, lockIcon, setValue } from './dom.js';
import { SEED_GROUPS } from './seeds.js';
import { addCard, removeCard, renameCard, setHours, setMandatory, sameTitle, findCard } from './board.js';
import { resizeVoting } from './votes.js';
import { parseHours, fmtNum } from './format.js';
import { playPaper } from './audio.js';

let ctx;
const rows = new Map();

export function init(c) {
  ctx = c;
  $('meeting-title').addEventListener('input', (e) => ctx.commit({ ...ctx.meeting, title: e.target.value.slice(0, 80) }, { render: false }));
  $('meeting-date').addEventListener('change', (e) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) ctx.commit({ ...ctx.meeting, date: e.target.value }, { render: false });
  });
  for (const id of ['people', 'per-person']) {
    $(id).addEventListener('change', () => {
      const m = ctx.meeting;
      const before = m.votes.stop.flat().length + m.votes.focus.flat().length;
      const next = resizeVoting(m, $('people').value, $('per-person').value);
      const after = next.votes.stop.flat().length + next.votes.focus.flat().length;
      ctx.commit(next);
      if (after < before) ctx.toast(`줄어든 만큼 붙어 있던 스티커 ${before - after}장을 뗐어요.`);
    });
  }

  const groups = $('seed-groups');
  for (const g of SEED_GROUPS) {
    groups.append(h('div', { class: 'seed-group', role: 'group', 'aria-labelledby': `sg-${g.id}` },
      h('h4', { id: `sg-${g.id}` }, g.name),
      g.note ? h('p', { class: 'seed-note' }, g.note) : null,
      h('div', { class: 'chips' }, g.items.map((t) => h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', dataset: { title: t } }, t)))));
  }
  groups.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const r = addCard(ctx.meeting, { title: chip.dataset.title });
    if (r.result === 'duplicate') { flash(r.card.id); ctx.announce(`${r.card.title} 카드는 이미 있어요.`); return; }
    if (r.result === 'full') { ctx.toast('카드는 120장까지 만들 수 있어요.', 'warn'); return; }
    ctx.commit(r.meeting);
    playPaper();
    ctx.announce(`${r.card.title} 카드를 만들었어요. 모두 ${r.meeting.cards.length}장.`);
  });

  $('custom-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const msg = $('custom-msg');
    const title = $('custom-title').value;
    const r = addCard(ctx.meeting, { title, hours: $('custom-hours').value });
    const say = {
      empty: '일 이름을 적어 주세요.',
      duplicate: '같은 이름의 카드가 이미 있어요.',
      'bad-hours': '시간은 숫자로 적어 주세요. 예: 12 또는 1.5',
      full: '카드는 120장까지 만들 수 있어요.',
    };
    if (r.result !== 'ok') {
      msg.textContent = say[r.result];
      if (r.result === 'duplicate') flash(r.card.id);
      (r.result === 'bad-hours' ? $('custom-hours') : $('custom-title')).focus();
      return;
    }
    ctx.commit(r.meeting);
    playPaper();
    msg.textContent = `'${r.card.title}' 카드를 만들었어요.`;
    $('custom-title').value = '';
    $('custom-hours').value = '';
    $('custom-title').focus();
  });

  const deck = $('deck');
  deck.addEventListener('input', (e) => {
    const li = e.target.closest('.deck-card');
    if (!li || !e.target.classList.contains('dc-hours-in')) return;
    const ok = parseHours(e.target.value) !== undefined;
    e.target.setAttribute('aria-invalid', ok ? 'false' : 'true');
    if (ok) {
      ctx.commit(setHours(ctx.meeting, li.dataset.id, e.target.value).meeting, { render: false });
      summary();
    }
  });
  deck.addEventListener('change', (e) => {
    const li = e.target.closest('.deck-card');
    if (!li) return;
    if (e.target.classList.contains('dc-title')) {
      const r = renameCard(ctx.meeting, li.dataset.id, e.target.value);
      if (r.result !== 'ok') {
        ctx.toast(r.result === 'duplicate' ? '같은 이름의 카드가 이미 있어요.' : '카드 이름은 비워 둘 수 없어요.', 'warn');
        e.target.value = findCard(ctx.meeting, li.dataset.id).title;
        return;
      }
      ctx.commit(r.meeting);
    }
    if (e.target.classList.contains('dc-hours-in') && parseHours(e.target.value) === undefined) {
      ctx.toast('시간은 숫자로 적어 주세요. 예: 12 또는 1.5', 'warn');
    }
  });
  deck.addEventListener('click', (e) => {
    const li = e.target.closest('.deck-card');
    if (!li) return;
    const id = li.dataset.id;
    if (e.target.closest('.lock')) {
      const card = findCard(ctx.meeting, id);
      const r = setMandatory(ctx.meeting, id, !card.mandatory);
      ctx.commit(r.meeting);
      const extra = r.removedVotes ? ` 붙어 있던 그만 스티커 ${r.removedVotes}장을 뗐어요.` : '';
      ctx.announce(card.mandatory ? `${card.title}: 의무 잠금을 풀었어요.` : `${card.title}: 의무로 잠갔어요. 그만둠 통에는 들어가지 않아요.${extra}`);
      if (r.redirected) ctx.toast(`${card.title} 카드를 '어떻게 덜 품 들게 할까'로 옮겼어요.`);
    } else if (e.target.closest('.dc-remove')) {
      const order = ctx.meeting.cards.map((c) => c.id);
      const i = order.indexOf(id);
      const title = findCard(ctx.meeting, id).title;
      ctx.commit(removeCard(ctx.meeting, id));
      ctx.announce(`${title} 카드를 뺐어요.`);
      const nextId = order[i + 1] || order[i - 1];
      const nextRow = nextId && rows.get(nextId);
      (nextRow ? nextRow.querySelector('.dc-remove') : $('custom-title')).focus();
    }
  });

  $('go-board').addEventListener('click', () => ctx.go('board', { focus: true }));
}

function flash(id) {
  const li = rows.get(id);
  if (!li) return;
  li.classList.remove('flash');
  void li.offsetWidth;
  li.classList.add('flash');
  li.scrollIntoView({ block: 'nearest', behavior: ctx.reduced ? 'auto' : 'smooth' });
}

function row(card) {
  let li = rows.get(card.id);
  if (!li) {
    li = h('li', { class: 'deck-card', dataset: { id: card.id } },
      h('input', { class: 'dc-title', type: 'text', maxlength: 40, 'aria-label': '카드 이름', autocomplete: 'off' }),
      h('div', { class: 'dc-row' },
        h('label', { class: 'dc-hours' }, h('span', { class: 'sr-only dc-sr' }), '든 시간',
          h('input', { class: 'dc-hours-in', type: 'text', inputmode: 'decimal', maxlength: 6, placeholder: '어림', 'aria-invalid': 'false' }), '시간'),
        h('button', { type: 'button', class: 'lock', 'aria-pressed': 'false' }, lockIcon(), '의무'),
        h('button', { type: 'button', class: 'dc-remove' }, '빼기')));
    rows.set(card.id, li);
  }
  setValue(li.querySelector('.dc-title'), card.title);
  const hin = li.querySelector('.dc-hours-in');
  if (document.activeElement !== hin) setValue(hin, card.hours == null ? '' : fmtNum(card.hours));
  li.querySelector('.dc-sr').textContent = `${card.title} `;
  const lock = li.querySelector('.lock');
  lock.setAttribute('aria-pressed', card.mandatory ? 'true' : 'false');
  lock.setAttribute('aria-label', `${card.title} 의무로 잠그기`);
  li.querySelector('.dc-remove').setAttribute('aria-label', `${card.title} 카드 빼기`);
  li.classList.toggle('locked', card.mandatory);
  return li;
}

function summary() {
  const m = ctx.meeting;
  const n = m.cards.length;
  const withHours = m.cards.filter((c) => c.hours != null).length;
  const locked = m.cards.filter((c) => c.mandatory).length;
  $('deck-count').textContent = n ? `${n}장` : '';
  $('deck-summary').textContent = n ? `시간을 적은 카드 ${withHours}장 · 의무로 잠근 카드 ${locked}장` : '';
}

export function render() {
  const m = ctx.meeting;
  setValue($('meeting-title'), m.title);
  setValue($('meeting-date'), m.date);
  setValue($('people'), m.people);
  setValue($('per-person'), m.perPerson);
  for (const chip of document.querySelectorAll('#seed-groups .chip')) {
    chip.setAttribute('aria-pressed', m.cards.some((c) => sameTitle(c.title, chip.dataset.title)) ? 'true' : 'false');
  }
  const deck = $('deck');
  const keep = new Set(m.cards.map((c) => c.id));
  for (const [id, li] of rows) if (!keep.has(id)) { li.remove(); rows.delete(id); }
  const focused = document.activeElement;
  m.cards.forEach((c, i) => {
    const li = row(c);
    if (deck.children[i] !== li) deck.insertBefore(li, deck.children[i] || null);
  });
  if (focused && focused !== document.activeElement && document.contains(focused)) focused.focus();
  $('deck-empty').hidden = m.cards.length > 0;
  $('go-board').disabled = m.cards.length === 0;
  summary();
}
