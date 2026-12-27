// 덜 하기 회의 — 3단계 선언문(고쳐 쓰기)과 나눠 받은 선언문(읽기 전용 + 3월 돌아보기).
import { $, h, arrowIcon } from './dom.js';
import { buildDeclaration, isEmptyDeclaration, declarationFileName, toCompact, moveRank, clearRank, ranked, HEADINGS } from './declaration.js';
import { setNote } from './board.js';
import { packDeclaration, shareUrl, canCompress, hashKey, MAX_TOKEN } from './codec.js';
import { declarationPNG } from './png.js';
import { REVIEW_OPTIONS, markReview, summarizeReview, isReviewSeason } from './review.js';
import { loadReview, saveReview, APP } from './store.js';
import { hoursLabel, aboutHours, koDate } from './format.js';

let ctx;

export function init(c) {
  ctx = c;
  $('btn-print').addEventListener('click', () => window.print());
  $('btn-print-shared').addEventListener('click', () => window.print());
  $('btn-png').addEventListener('click', downloadPNG);
  $('btn-share').addEventListener('click', share);
  $('btn-decl-json').addEventListener('click', () => downloadDeclJSON());
  $('btn-review').addEventListener('click', () => {
    if (!shared) return;
    shared.reviewing = !shared.reviewing;
    renderShared();
    ctx.announce(shared.reviewing ? '3월 돌아보기를 열었어요. 그만두기로 한 일마다 표시해 주세요.' : '돌아보기를 닫았어요.');
  });
}

/* ───────── 선언문 종이 ───────── */
function textOrBlank(text, blank) {
  return h('p', { class: `say${text ? '' : ' blank'}` }, text || blank);
}

/**
 * @param {object} d 선언문
 * @param {{editable?: boolean, review?: {state, onMark, onMemo}}} opt
 */
export function sheet(d, opt = {}) {
  const { editable = false, review = null } = opt;
  const P = editable ? 'e' : 's';
  const allStops = [...d.stops, ...d.moreStops];
  const meta = [d.title, koDate(d.date), `모인 사람 ${d.people}명`].filter(Boolean).join(' · ');

  const reviewRow = (i, title) => {
    if (!review) return null;
    return h('div', { class: 'rv', role: 'group', 'aria-label': `${title} 돌아보기` },
      REVIEW_OPTIONS.map((o) => h('button', {
        type: 'button', class: 'rv-btn', dataset: { mark: o.id, index: i },
        'aria-pressed': review.state.marks[i] === o.id ? 'true' : 'false',
        onclick: () => review.onMark(i, o.id),
      }, o.label)));
  };

  // 순서 바꾸기(고쳐 쓰는 선언문에서만). 다섯째·여섯째처럼 자르는 자리도 넘나든다
  const mover = (kind, x, i, total) => (!editable || total < 2 ? null : h('span', { class: 'mv' }, [[-1, '위로'], [1, '아래로']].map(([dir, name]) => h('button', {
    type: 'button', class: 'mv-btn', dataset: { mv: `${kind}-${x.id}-${dir}` }, title: name,
    'aria-label': `${x.title} ${name}`, 'aria-disabled': i + dir < 0 || i + dir >= total ? 'true' : 'false',
    onclick: () => reorder(kind, x, dir),
  }, arrowIcon(dir < 0)))));
  const nStop = allStops.length;
  const nFocus = d.focus.length + (d.moreFocus || []).length;
  const reviewed = (i) => (review ? h('p', { class: 'say print-only rv-said' }, REVIEW_OPTIONS.find((o) => o.id === review.state.marks[i])?.label || '아직 표시 안 함') : null);

  const stopsList = d.stops.length
    ? h('ol', { class: 'ds-list' }, d.stops.map((s, i) => h('li', {},
      h('span', { class: 'ds-item' }, s.title),
      h('span', { class: 'ds-hours' }, hoursLabel(s.hours)),
      s.votes ? h('span', { class: 'ds-votes' }, `그만 스티커 ${s.votes}`) : null,
      mover('stop', s, i, nStop),
      reviewRow(i, s.title), reviewed(i))))
    : h('p', { class: 'ds-empty' }, editable ? '아직 그만둠 통에 넣은 카드가 없어요. 판에서 카드를 그만둠 통으로 옮기면 여기에 나와요.' : '그만두기로 한 일이 없어요.');

  const more = d.moreStops.length
    ? (review || editable
      ? h('div', { class: 'ds-more' }, h('p', {}, '그 밖에 그만둘 일'), h('ol', { class: 'ds-list', start: d.stops.length + 1, style: `counter-reset: ds ${d.stops.length}` },
        d.moreStops.map((s, j) => h('li', {}, h('span', { class: 'ds-item' }, s.title), h('span', { class: 'ds-hours' }, hoursLabel(s.hours)), mover('stop', s, d.stops.length + j, nStop), reviewRow(d.stops.length + j, s.title), reviewed(d.stops.length + j)))))
      : h('p', { class: 'ds-more' }, `그 밖에 그만둘 일: ${d.moreStops.map((s) => `${s.title} (${hoursLabel(s.hours)})`).join(', ')}`))
    : null;

  const focusList = d.focus.length
    ? h('ol', { class: 'ds-list' }, d.focus.map((f, i) => h('li', {},
      h('span', { class: 'ds-item' }, f.title),
      h('span', { class: 'ds-hours' }, hoursLabel(f.hours)),
      f.votes ? h('span', { class: 'ds-votes' }, `힘 모을 스티커 ${f.votes}`) : null,
      mover('focus', f, i, nFocus))))
    : h('p', { class: 'ds-empty' }, editable ? '힘 모을 스티커가 붙은 카드가 아직 없어요. 판에서 스티커를 붙이면 많이 받은 셋이 여기에 나와요.' : '집중할 일을 적지 않았어요.');

  // 셋에 들지 못한 카드는 화면에서만 보인다. 위로 올리면 셋에 든다
  const others = editable && nFocus > d.focus.length
    ? h('details', { class: 'ds-others', open: d.focusTie.length > 0 || othersOpen, ontoggle: (e) => { othersOpen = e.target.open; } },
      h('summary', {}, `힘 모을 스티커를 받은 다른 일 ${d.moreFocus.length}`),
      h('ol', { class: 'ds-list', style: `counter-reset: ds ${d.focus.length}` }, d.moreFocus.map((f, j) => h('li', {},
        h('span', { class: 'ds-item' }, f.title), h('span', { class: 'ds-hours' }, `스티커 ${f.votes}`), mover('focus', f, d.focus.length + j, nFocus)))))
    : null;

  const noteField = (s, field, label) => {
    const val = s[field];
    if (!editable) return h('div', { class: 'wr-field' }, h('span', {}, label), textOrBlank(val, '적지 않음'));
    const id = `n-${s.id}-${field}`;
    const say = h('p', { class: 'say print-only' }, val || '');
    return h('div', { class: 'wr-field' },
      h('label', { for: id }, h('span', {}, label)),
      h('textarea', {
        id, rows: 2, maxlength: 240, dataset: { id: s.id, field },
        placeholder: field === 'worry' ? '그만두면 무엇이 걱정되나요?' : field === 'remedy' ? '그 걱정은 어떻게 메울까요?' : '어떻게 하면 품이 덜 들까요?',
        oninput: (e) => { say.textContent = e.target.value; ctx.commit(setNote(ctx.meeting, s.id, field, e.target.value), { render: false, label: `${s.title} ${label}`, group: `${field}-${s.id}` }); },
        value: val,
      }),
      say);
  };

  const worries = allStops.length
    ? h('section', { class: 'ds-sec ds-worries', 'aria-labelledby': `${P}-ds-h-worries` },
      h('h3', { class: 'hand', id: `${P}-ds-h-worries` }, HEADINGS.worries),
      h('div', { class: 'wr-grid' }, allStops.map((s) => h('div', { class: 'wr' },
        h('h4', {}, s.title),
        noteField(s, 'worry', '걱정'),
        noteField(s, 'remedy', '대책')))))
    : null;

  const lighten = d.lighten.length
    ? h('section', { class: 'ds-sec ds-lighten', 'aria-labelledby': `${P}-ds-h-lighten` },
      h('h3', { class: 'hand', id: `${P}-ds-h-lighten` }, HEADINGS.lighten),
      h('ul', {}, d.lighten.map((l) => h('li', { class: 'ln' },
        h('span', { class: 'ln-title' }, l.title, l.mandatory ? h('span', { class: 'tag lock-tag' }, '의무') : null, h('span', { class: 'ds-hours' }, hoursLabel(l.hours))),
        editable ? noteField(l, 'how', '어떻게') : textOrBlank(l.how, '방법은 아직 적지 않았어요.')))))
    : null;

  const fine = ['시간은 회의에서 어림으로 적은 값입니다.', '의무 여부는 학년이 직접 표시했습니다.'];
  if (d.unknown) fine.push(`시간을 적지 않은 카드 ${d.unknown}장은 합계에서 빠졌습니다.`);

  const memo = review
    ? h('label', { class: 'rv-memo' }, h('span', {}, '돌아보며 한 줄'),
      h('textarea', { rows: 3, maxlength: 400, value: review.state.memo, placeholder: '예: 그리기 대회는 안 했지만 게시판 전시는 했다', oninput: (e) => { e.target.nextElementSibling.textContent = e.target.value; review.onMemo(e.target.value); } }),
      h('p', { class: 'say print-only' }, review.state.memo))
    : null;

  return h('article', { class: 'decl-sheet', id: editable ? 'decl' : 'decl-shared', 'aria-labelledby': editable ? 'ds-title' : 'ds-title-shared' },
    h('header', { class: 'ds-head' },
      h('h2', { class: 'hand ds-title', id: editable ? 'ds-title' : 'ds-title-shared' }, HEADINGS.title),
      h('p', { class: 'ds-meta' }, meta)),
    h('div', { class: 'ds-cols' },
      h('section', { class: 'ds-sec ds-stops', 'aria-labelledby': `${P}-ds-h-stops` }, h('h3', { class: 'hand', id: `${P}-ds-h-stops` }, HEADINGS.stops), stopsList, more),
      h('section', { class: 'ds-sec ds-focus', 'aria-labelledby': `${P}-ds-h-focus` }, h('h3', { class: 'hand', id: `${P}-ds-h-focus` }, HEADINGS.focus), focusList, others)),
    worries,
    lighten,
    h('footer', { class: 'ds-foot' },
      h('p', { class: 'ds-return' }, h('span', {}, HEADINGS.returned), h('strong', { class: 'hand', id: editable ? 'decl-returned' : 'shared-returned' }, aboutHours(d.returned)), h('span', {}, '(어림)')),
      h('p', { class: 'ds-fine' }, fine.join(' '))),
    memo);
}

/* ───────── 3단계: 고쳐 쓰는 선언문 ───────── */
let othersOpen = false;

function reorder(kind, x, dir) {
  const next = moveRank(ctx.meeting, kind, x.id, dir);
  if (next === ctx.meeting) { ctx.announce(dir < 0 ? '맨 위예요.' : '맨 아래예요.'); return; }
  ctx.commit(next, { label: `${x.title} 순서 바꾸기` });
  document.querySelector(`[data-mv="${kind}-${x.id}-${dir}"]`)?.focus();
  ctx.announce(`${x.title}: ${ranked(next, kind).findIndex((c) => c.id === x.id) + 1}번째로 옮겼어요.`);
}

/** 만든 링크: 담은 내용과 화면 상자. 다시 그려도(순서 바꾸기, 단계 오가기) 남는다 */
let link = null;
const STALE = h('p', { class: 'note share-stale' }, "선언문을 고쳤어요. 아까 복사한 링크에는 고치기 전 내용이 담겨 있으니 '링크 복사'를 다시 눌러 주세요.");

/** 다른 회의로 바뀔 때 링크를 거두거나(null) 되돌릴 때 다시 놓는다. 앞의 것을 돌려준다 */
export function swapLink(next) {
  const was = link;
  was?.box.remove();
  STALE.remove();
  link = next;
  return was;
}

/** 링크를 만든 뒤 내용이 달라졌으면 옛 링크 상자를 치우고 다시 복사하라고 알린다. 되돌려 같아지면 상자가 돌아온다 */
export function markStale(d = link && buildDeclaration(ctx.meeting)) {
  const want = !link || isEmptyDeclaration(d) ? null : JSON.stringify(toCompact(d)) === link.text ? link.box : STALE;
  for (const el of [link?.box, STALE]) if (el && el !== want) el.remove();
  if (want && !want.isConnected) $('decl-notes').append(want);
}

export function render() {
  const d = buildDeclaration(ctx.meeting);
  const notes = $('decl-notes');
  const list = [];
  if (isEmptyDeclaration(d)) list.push('아직 정한 것이 없어요. 판에서 카드를 그만둠 통에 넣거나 힘 모을 스티커를 붙이면 선언문이 채워집니다.');
  if (d.stopTie.length) list.push(`다섯째 자리에 그만 스티커 수가 같은 카드가 있어요: ${d.stopTie.join(', ')}. 다섯에 들 카드를 함께 정해 세모 단추로 순서를 바꿔 주세요. 지금은 든 시간이 큰 쪽을 앞에 두었어요.`);
  if (d.focusTie.length) list.push(`셋째 자리에 힘 모을 스티커 수가 같은 카드가 있어요: ${d.focusTie.join(', ')}. 셋에 들 카드를 함께 정해 세모 단추로 순서를 바꿔 주세요. 지금은 판에서 배움 쪽으로 더 높이 놓인 카드를 앞에 두었어요.`);
  if (d.stops.length && d.stops.length < 5) list.push(`그만둘 일이 ${d.stops.length}가지예요. 다섯을 꼭 채우지 않아도 됩니다.`);
  if (d.focus.length && d.focus.length < 3) list.push(`집중할 일이 ${d.focus.length}가지예요. 셋을 꼭 채우지 않아도 됩니다. '덜 품 들게' 칸의 일은 집중할 일로 세지 않아요.`);
  notes.replaceChildren(...list.map((t) => h('p', { class: 'note' }, t)));
  for (const [kind, name] of [['stop', '하지 않을 일'], ['focus', '집중할 일']]) {
    if (!ctx.meeting.order?.[kind].length || ranked(ctx.meeting, kind).length < 2) continue;
    notes.append(h('p', { class: 'note' }, `${name}의 순서를 직접 바꿨어요. `, h('button', {
      type: 'button', class: 'note-btn', onclick: () => { ctx.commit(clearRank(ctx.meeting, kind), { label: `${name} 순서 되돌리기` }); $('decl-notes').focus(); },
    }, '스티커 많은 순으로')));
  }
  markStale(d);
  const host = $('decl-host');
  const active = document.activeElement;
  const keep = active && active.tagName === 'TEXTAREA' && host.contains(active) ? active.id : null;
  host.replaceChildren(sheet(d, { editable: true }));
  if (keep && $(keep)) $(keep).focus();
  const empty = isEmptyDeclaration(d);
  for (const id of ['btn-png', 'btn-share', 'btn-decl-json', 'btn-print']) $(id).disabled = empty;
}

async function downloadPNG() {
  const d = buildDeclaration(ctx.meeting);
  const btn = $('btn-png');
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true'); // disabled로 두면 받은 뒤 초점을 잃는다
  const label = btn.textContent;
  btn.textContent = '그림 만드는 중…';
  try {
    const blob = await declarationPNG(d);
    ctx.download(declarationFileName(d, 'png'), blob);
    ctx.toast('선언문 그림을 내려받았어요.');
  } catch {
    ctx.toast('그림을 만들지 못했어요. 인쇄에서 PDF로 저장해 주세요.', 'warn');
  } finally {
    btn.textContent = label;
    btn.removeAttribute('aria-busy');
  }
}

export function declFileText(d) {
  return JSON.stringify({ app: APP, kind: 'declaration', v: 1, declaration: toCompact(d) }, null, 2);
}

function downloadDeclJSON(d = buildDeclaration(ctx.meeting)) {
  ctx.download(declarationFileName(d, 'json'), new Blob([declFileText(d)], { type: 'application/json' }));
}

async function share() {
  const d = buildDeclaration(ctx.meeting);
  if (isEmptyDeclaration(d)) return;
  if (!canCompress()) {
    downloadDeclJSON(d);
    ctx.toast('이 브라우저는 링크에 담을 수 없어 선언문 파일을 내려받았어요. 받는 사람은 회의 파일 메뉴의 선언문 파일 열기로 엽니다.', 'warn');
    return;
  }
  const token = await packDeclaration(d).catch(() => '');
  if (!token || token.length > MAX_TOKEN) {
    downloadDeclJSON(d);
    ctx.toast("내용이 많아 링크에 다 담을 수 없어 선언문 파일을 내려받았어요. 받는 사람은 '회의 파일'의 선언문 파일 열기로 엽니다.", 'warn');
    return;
  }
  const url = shareUrl(location.href, token);
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch { /* 아래에서 칸에 보여 준다 */ }
  const notes = $('decl-notes');
  link?.box.remove();
  const input = h('input', { type: 'text', readonly: true, value: url, 'aria-label': '선언문 링크', class: 'share-input' });
  const box = h('div', { class: 'note share-box' },
    h('p', { style: 'margin:0 0 6px' }, copied ? '링크를 복사했어요. 받는 사람은 읽기만 할 수 있고, 다음 해 3월에 같은 링크로 돌아볼 수 있어요.' : '이 링크를 복사해 보내세요.'),
    input,
    url.length > 6000 ? h('p', { style: 'margin:6px 0 0' }, `링크가 길어요(${url.length}자). 메신저에 따라 잘릴 수 있으니 선언문 파일도 함께 보내 주세요.`) : null);
  link = { text: JSON.stringify(toCompact(d)), box };
  input.style.width = '100%';
  markStale();
  if (!copied) { input.focus(); input.select(); }
  ctx.toast(copied ? '링크를 복사했어요.' : '링크를 아래 칸에서 복사해 주세요.');
}

/* ───────── 나눠 받은 선언문 ───────── */
let shared = null;

/** 링크나 파일로 받은 선언문 보여 주기 */
export function showShared(d, now = new Date()) {
  const key = hashKey(JSON.stringify(toCompact(d)));
  const count = d.stops.length + d.moreStops.length;
  shared = { d, key, count, state: loadReview(ctx.storage, key, count), reviewing: isReviewSeason(d.date, now) && count > 0 };
  $('btn-review').hidden = count === 0;
  renderShared();
}

function renderShared() {
  const { d, key, count, reviewing } = shared;
  const tog = $('btn-review');
  tog.setAttribute('aria-pressed', reviewing ? 'true' : 'false');
  const review = reviewing ? {
    state: shared.state,
    onMark: (i, id) => {
      shared.state = markReview(shared.state, i, id);
      saveReview(ctx.storage, key, shared.state);
      const focusSel = `.rv-btn[data-index="${i}"][data-mark="${id}"]`;
      renderShared();
      document.querySelector(focusSel)?.focus();
    },
    onMemo: (text) => {
      shared.state = { ...shared.state, memo: text.slice(0, 400), updatedAt: Date.now() };
      saveReview(ctx.storage, key, shared.state);
    },
  } : null;
  const host = $('shared-host');
  const active = document.activeElement;
  const memoFocused = active && active.tagName === 'TEXTAREA' && host.contains(active);
  host.replaceChildren(sheet(d, { editable: false, review }));
  if (memoFocused) host.querySelector('.rv-memo textarea')?.focus();
  const box = $('review-summary');
  if (reviewing) {
    const s = summarizeReview(shared.state, count);
    box.hidden = false;
    box.textContent = `그만두기로 한 ${count}가지 가운데 정말 안 한 일 ${s.skipped} · 다시 한 일 ${s.redid} · 줄여서 한 일 ${s.reduced} · 아직 표시 안 함 ${s.none}. 표시는 이 기기에만 남아요.`;
  } else {
    box.hidden = true;
  }
}
