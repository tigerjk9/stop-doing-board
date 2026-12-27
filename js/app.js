// 덜 하기 회의 — 화면 묶기: 상태 하나(회의), 단계 셋, 저장, 회의 파일, 나눠 받은 선언문 열기.
import { $, h, typing } from './dom.js';
import { loadMeeting, saveMeeting, loadSettings, saveSettings, exportMeeting, importMeeting, storageWorks, APP, KEY } from './store.js';
import { createHistory } from './history.js';
import { emptyMeeting } from './board.js';
import { todayISO } from './format.js';
import { readDeclarationHash, unpackDeclaration, canCompress } from './codec.js';
import { fromCompact } from './declaration.js';
import { setSoundEnabled } from './audio.js';
import * as make from './view-make.js';
import * as board from './view-board.js';
import * as decl from './view-decl.js';

const VIEWS = { make, board, decl };
const hist = createHistory();
const storage = (() => { try { return window.localStorage; } catch { return null; } })();

const ctx = {
  meeting: null,
  settings: null,
  storage,
  step: 'make',
  canSave: true,
  reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  commit,
  go,
  toast,
  announce,
  download,
};

/**
 * 회의 바꾸기. label: 되돌리기에 쓸 이름, group: 이어 치는 글을 묶는 이름.
 * other: 다른 회의로 바꾼다(새 회의, 불러오기). 앞 회의의 링크는 거두고, 되돌리면 함께 돌아온다.
 */
function commit(next, { render = true, label = '고친 것', group = null, other = false } = {}) {
  if (next === ctx.meeting) return;
  hist.push(ctx.meeting, { label, step: ctx.step, group, link: other ? decl.swapLink(null) : null });
  if ($('toast').querySelector('button')) hideToast();
  ctx.meeting = next;
  save();
  decl.markStale();
  if (render) VIEWS[ctx.step].render();
}

function save() {
  if (ctx.canSave && !saveMeeting(storage, ctx.meeting)) {
    ctx.canSave = false;
    showBanner("이 브라우저에서는 회의가 저장되지 않아요. 끝내기 전에 '회의 파일'에서 회의 파일로 받아 두세요.");
  }
  paintUndo();
}

function paintUndo() {
  const top = hist.peek();
  $('btn-undo').setAttribute('aria-disabled', top ? 'false' : 'true');
  $('btn-undo').title = top ? `되돌리기: ${top.label}` : '되돌릴 것이 없어요';
}

const isShared = () => document.body.classList.contains('shared-mode');

function undo() {
  if (isShared()) return;
  if (!hist.size) { announce('되돌릴 것이 없어요.'); return; }
  const el = document.activeElement;
  // 칸에 치던 글이 있으면 먼저 마무리해야 되돌린 값이 칸에 나온다
  if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) el.blur();
  const inToast = $('toast').contains(el);
  const { meeting, label, step, link } = hist.pop();
  const before = ctx.meeting;
  ctx.meeting = meeting;
  save();
  board.restored(before, meeting);
  if (link) decl.swapLink(link);
  decl.markStale();
  if (step && step !== ctx.step) go(step, { focus: true });
  else { VIEWS[ctx.step].render(); if (inToast) $('btn-undo').focus({ preventScroll: true }); }
  toast(`되돌렸어요: ${label}`);
}

/** 다른 탭에서 고친 회의를 다시 읽는다. 이 탭의 기록으로 되돌리면 그 탭의 것을 덮으므로 기록은 비운다 */
let told = true;
function readOther() {
  ctx.meeting = loadMeeting(storage, todayISO()).meeting;
  hist.clear();
  paintUndo();
  if (isShared()) return;
  board.restored(null, ctx.meeting);
  VIEWS[ctx.step].render();
  decl.markStale();
  told = false;
  tellOther();
}
function tellOther() {
  if (told || document.hidden) return;
  told = true;
  toast('다른 탭에서 고친 회의를 다시 읽었어요. 회의는 한 탭에서만 하는 편이 안전해요.', 'warn');
}

function go(step, { focus = false } = {}) {
  if (!VIEWS[step]) step = 'make';
  ctx.step = step;
  document.body.dataset.step = step;
  for (const s of Object.keys(VIEWS)) $(`view-${s}`).hidden = s !== step;
  $('view-shared').hidden = true;
  for (const b of document.querySelectorAll('.step')) {
    if (b.dataset.step === step) b.setAttribute('aria-current', 'step');
    else b.removeAttribute('aria-current');
  }
  ctx.settings.step = step;
  saveSettings(storage, ctx.settings);
  VIEWS[step].render();
  if (VIEWS[step].onShow) VIEWS[step].onShow();
  if (focus) {
    window.scrollTo({ top: 0, behavior: 'auto' });
    $('main').focus({ preventScroll: true });
  }
}

let toastTimer = 0;
function hideToast() {
  clearTimeout(toastTimer);
  $('toast').className = 'toast';
  if (!$('toast').contains(document.activeElement)) $('toast').querySelector('button')?.remove();
}
/** 알림. undo: 잃는 동작이면 알림 안에 되돌리기 단추를 두고 조금 더 오래 보여 준다 */
function toast(msg, kind = '', { undo: withUndo = false } = {}) {
  const t = $('toast');
  t.replaceChildren(h('span', {}, msg), withUndo ? h('button', { type: 'button', class: 'toast-undo', onclick: undo }, '되돌리기') : '');
  // 옮기기 상자나 아래 띠가 떠 있으면 그 위에 띄운다
  const tops = ['card-panel', 'make-strip'].map((id) => $(id).getBoundingClientRect()).filter((r) => r.height && r.top < window.innerHeight).map((r) => r.top);
  t.style.bottom = `${tops.length ? Math.min(window.innerHeight - 120, window.innerHeight - Math.min(...tops) + 10) : 22}px`;
  t.className = `toast show${kind ? ` ${kind}` : ''}`;
  clearTimeout(toastTimer);
  const wait = withUndo ? 12000 : Math.min(9000, 2600 + msg.length * 45);
  const close = () => { if (t.matches(':focus-within')) toastTimer = setTimeout(close, 3000); else hideToast(); };
  toastTimer = setTimeout(close, wait);
}

function announce(msg) {
  const live = $('live');
  live.textContent = '';
  setTimeout(() => { live.textContent = msg; }, 30);
}

function download(name, data, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function showBanner(text) {
  const b = $('banner');
  b.textContent = text;
  b.hidden = false;
}

function readFile(input) {
  return new Promise((resolve, reject) => {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) { reject(new Error('none')); return; }
    if (f.size > 500000) { reject(new Error('big')); return; }
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('read'));
    r.readAsText(f, 'utf-8');
  });
}

function wireTools() {
  const sound = $('btn-sound');
  const paintSound = () => {
    sound.setAttribute('aria-pressed', ctx.settings.sound ? 'true' : 'false');
    sound.textContent = ctx.settings.sound ? '소리 켬' : '소리 끔';
    setSoundEnabled(ctx.settings.sound);
  };
  paintSound();
  sound.addEventListener('click', () => {
    ctx.settings.sound = !ctx.settings.sound;
    saveSettings(storage, ctx.settings);
    paintSound();
  });

  for (const b of document.querySelectorAll('.step')) b.addEventListener('click', () => go(b.dataset.step));

  const menu = $('file-menu');
  const closeMenu = () => { menu.open = false; };
  document.addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target)) closeMenu(); });
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenu(); menu.querySelector('summary').focus(); } });

  $('btn-export').addEventListener('click', () => {
    const m = ctx.meeting;
    const slug = (m.title || '').replace(/[\\/:*?"<>|#%&{}$!'`@+=]/g, '').trim().replace(/\s+/g, '-').slice(0, 30);
    download(`덜하기회의-${m.date}${slug ? `-${slug}` : ''}.json`, exportMeeting(m), 'application/json');
    closeMenu();
    toast('회의 파일을 내려받았어요. 다른 기기에서 불러오면 이어서 할 수 있어요.');
  });

  $('import-file').addEventListener('change', async (e) => {
    closeMenu();
    let text;
    try { text = await readFile(e.target); } catch (err) {
      if (err.message !== 'none') toast(err.message === 'big' ? '파일이 너무 커요.' : '파일을 읽지 못했어요.', 'warn');
      return;
    }
    const r = importMeeting(text, todayISO());
    if (!r.ok) { toast(`불러오지 못했어요. ${r.error}`, 'warn'); return; }
    const had = ctx.meeting.cards.length;
    board.reset();
    commit(r.meeting, { render: false, label: '회의 파일 불러오기', other: true });
    go(r.meeting.cards.some((c) => c.place !== 'tray') ? 'board' : 'make');
    toast(`회의 파일을 불러왔어요. 카드 ${r.meeting.cards.length}장.${had ? ` 하던 회의(카드 ${had}장)는 되돌리기로 다시 열 수 있어요.` : ''}`, '', { undo: true });
  });

  $('decl-file').addEventListener('change', async (e) => {
    closeMenu();
    let text;
    try { text = await readFile(e.target); } catch (err) {
      if (err.message !== 'none') toast('파일을 읽지 못했어요.', 'warn');
      return;
    }
    let d = null;
    try {
      const o = JSON.parse(text);
      if (o && o.app === APP && o.kind === 'declaration') d = fromCompact(o.declaration);
    } catch { d = null; }
    if (!d) { toast('선언문 파일이 아니거나 깨졌어요.', 'warn'); return; }
    openShared(d);
  });

  let armed = 0;
  let armTimer = 0;
  const reset = $('btn-reset');
  const disarm = () => { armed = 0; clearTimeout(armTimer); reset.textContent = '새 회의 시작'; };
  menu.addEventListener('toggle', () => { if (!menu.open) disarm(); });
  reset.addEventListener('click', () => {
    if (!armed) {
      armed = Date.now();
      reset.textContent = '한 번 더 누르면 지금 회의를 지워요';
      armTimer = setTimeout(disarm, 5000);
      return;
    }
    if (Date.now() - armed < 800) return; // 두 번 잇달아 누른 것(더블클릭)은 확인으로 치지 않는다
    disarm();
    closeMenu();
    board.reset();
    commit(emptyMeeting(todayISO()), { render: false, label: '새 회의 시작', other: true });
    go('make', { focus: true });
    toast('새 회의를 시작했어요.', '', { undo: true });
  });

  $('btn-undo').addEventListener('click', undo);
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || (e.code !== 'KeyZ' && e.key !== 'z')) return;
    if (typing(e.target)) return; // 글 칸에서는 브라우저의 글 되돌리기를 쓴다
    e.preventDefault();
    undo();
  });
  // 건너뛰기 링크가 주소 해시(선언문)를 지우지 않게 초점만 옮긴다
  document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); $('main').focus(); });
  window.addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) readOther(); });
  document.addEventListener('visibilitychange', tellOther);
}

function openShared(d) {
  document.body.classList.add('shared-mode');
  $('steps').hidden = true;
  $('btn-undo').hidden = true;
  $('file-menu').hidden = true;
  $('lede').textContent = '나눠 받은 선언문을 보고 있어요.';
  for (const s of Object.keys(VIEWS)) $(`view-${s}`).hidden = true;
  $('view-shared').hidden = false;
  showBanner('나눠 받은 선언문이에요. 읽기만 할 수 있고, 이 기기에 있던 회의는 그대로 있어요.');
  decl.showShared(d);
  $('main').focus({ preventScroll: true });
}

async function route() {
  const token = readDeclarationHash(location.hash);
  if (!token) return false;
  if (!canCompress()) {
    toast("이 브라우저는 선언문 링크를 풀 수 없어요. 보낸 분께 선언문 파일을 받아 '회의 파일'의 선언문 파일 열기로 여세요.", 'warn');
    return false;
  }
  const d = await unpackDeclaration(token);
  if (!d) {
    history.replaceState(null, '', location.pathname + location.search);
    toast('링크가 깨져서 선언문을 열 수 없어요. 보낸 분께 링크를 다시 받아 주세요.', 'warn');
    return false;
  }
  openShared(d);
  return true;
}

export async function start() {
  ctx.settings = loadSettings(storage);
  const loaded = loadMeeting(storage, todayISO());
  ctx.meeting = loaded.meeting;
  if (!storage || !storageWorks(storage)) {
    ctx.canSave = false;
    showBanner("이 브라우저에서는 회의가 저장되지 않아요. 끝내기 전에 '회의 파일'에서 회의 파일로 받아 두세요.");
  } else if (loaded.broken) {
    showBanner('저장해 둔 회의를 읽지 못해 새 회의로 열었어요. 받아 둔 회의 파일이 있으면 불러오세요.');
  }
  wireTools();
  make.init(ctx);
  board.init(ctx);
  decl.init(ctx);
  paintUndo();
  if (!(await route())) go(ctx.meeting.cards.length ? ctx.settings.step : 'make');
  // 선언문 링크가 들어오면 그것을, 뒤로 가기로 해시가 사라지면 내 회의를 연다
  window.addEventListener('hashchange', () => { if (readDeclarationHash(location.hash) || (isShared() && location.hash.length < 2)) location.reload(); });
  document.documentElement.dataset.ready = '1';
}

// 시험에서 상태를 들여다볼 수 있게(읽기 전용 복사본)
window.__sdb = { meeting: () => JSON.parse(JSON.stringify(ctx.meeting)) };
