// 덜 하기 회의 — 소리 두 가지: 카드를 내려놓는 짧은 종이 소리, 그만둠 통에 넣을 때 모래 흐르는 소리.
// Web Audio로 그 자리에서 합성한다(소리 파일 없음). 머리의 '소리 켬' 단추로 끈다.
let ctx = null;
let enabled = true;

export function setSoundEnabled(on) { enabled = !!on; }
export function soundEnabled() { return enabled; }

function audio() {
  if (!enabled) return null;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  try {
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function noise(ac, seconds) {
  const len = Math.max(1, Math.floor(ac.sampleRate * seconds));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** 색인 카드가 코르크판에 닿는 '톡' */
export function playPaper() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + 0.005;
  const n = ac.createBufferSource();
  n.buffer = noise(ac, 0.07);
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2300 + Math.random() * 500;
  bp.Q.value = 0.9;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.32, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
  n.connect(bp).connect(g).connect(ac.destination);
  n.start(t);
  n.stop(t + 0.07);
  // 판이 받는 낮고 부드러운 울림
  const o = ac.createOscillator();
  const og = ac.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(190, t);
  o.frequency.exponentialRampToValueAtTime(90, t + 0.07);
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.16, t + 0.005);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  o.connect(og).connect(ac.destination);
  o.start(t);
  o.stop(t + 0.1);
}

/** 모래가 흐르는 '사르르' */
export function playSand(duration = 0.9) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + 0.01;
  const n = ac.createBufferSource();
  n.buffer = noise(ac, duration);
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 3800;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.07, t + 0.12);
  g.gain.linearRampToValueAtTime(0.05, t + duration * 0.7);
  g.gain.linearRampToValueAtTime(0.0001, t + duration);
  n.connect(hp).connect(g).connect(ac.destination);
  n.start(t);
  n.stop(t + duration + 0.02);
}
