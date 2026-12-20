// 덜 하기 회의 — 화면 묶기: 상태 하나(회의), 단계 셋, 저장, 회의 파일, 나눠 받은 선언문 열기.
import { $ } from './dom.js';
import { loadMeeting, saveMeeting, loadSettings, saveSettings, exportMeeting, importMeeting, storageWorks, APP } from './store.js';
import { emptyMeeting } from './board.js';
import { todayISO } from './format.js';
import { readDeclarationHash, unpackDeclaration, canCompress } from './codec.js';
import { fromCompact } from './declaration.js';
import { setSoundEnabled } from './audio.js';
import * as make from './view-make.js';
import * as board from './view-board.js';
import * as decl from './view-decl.js';

const VIEWS = { make, board, decl };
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

function commit(next, { render = true } = {}) {
  ctx.meeting = next;
  if (ctx.canSave && !saveMeeting(storage, next)) {
    ctx.canSave = false;
    showBanner("이 브라우저에서는 회의가 저장되지 않아요. 끝내기 전에 '회의 파일'에서 회의 파일로 받아 두세요.");
  }
  if (render) VIEWS[ctx.step].render();
}

function go(step, { focus = false } = {}) {
  if (!VIEWS[step]) step = 'make';
  ctx.step = step;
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
function toast(msg, kind = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast show${kind ? ` ${kind}` : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, Math.min(9000, 2600 + msg.length * 45));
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
    board.reset();
    commit(r.meeting, { render: false });
    go(r.meeting.cards.some((c) => c.place !== 'tray') ? 'board' : 'make');
    toast(`회의 파일을 불러왔어요. 카드 ${r.meeting.cards.length}장.`);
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
  const reset = $('btn-reset');
  reset.addEventListener('click', () => {
    if (Date.now() - armed > 5000) {
      armed = Date.now();
      reset.textContent = '한 번 더 누르면 지금 회의를 지워요';
      setTimeout(() => { reset.textContent = '새 회의 시작'; }, 5000);
      return;
    }
    armed = 0;
    reset.textContent = '새 회의 시작';
    closeMenu();
    board.reset();
    commit(emptyMeeting(todayISO()), { render: false });
    go('make', { focus: true });
    toast('새 회의를 시작했어요.');
  });
}

function openShared(d) {
  document.body.classList.add('shared-mode');
  $('steps').hidden = true;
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
  if (!(await route())) go(ctx.meeting.cards.length ? ctx.settings.step : 'make');
  window.addEventListener('hashchange', () => { if (readDeclarationHash(location.hash)) location.reload(); });
  document.documentElement.dataset.ready = '1';
}

// 시험에서 상태를 들여다볼 수 있게(읽기 전용 복사본)
window.__sdb = { meeting: () => JSON.parse(JSON.stringify(ctx.meeting)) };
