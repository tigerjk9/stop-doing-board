// 덜 하기 회의 — 저녁빛 주황 모래시계(Canvas 2D).
// 아래칸: '품은 크고 배움은 작은 칸'에 놓인 카드의 시간. 카드가 그 칸에 내려앉으면 목에서 모래가 떨어져 쌓인다.
// 위칸: 그만둠 통에 넣은 카드의 시간. 통에 넣으면 모래가 거꾸로, 목에서 위로 흘러 올라가 위칸을 채운다.
// 두 칸 모두 '카드에 적은 시간 전체'를 가득 찬 양으로 본다. 움직임 줄이기 설정이면 알갱이 없이 바로 그린다.

const SAND_TOP = '#e9953f';
const SAND_BOTTOM = '#c4601c';
const GRAIN = '#b9561a';
const WOOD = '#7b4b2a';
const WOOD_LIGHT = '#9a6a43';
const FILL_MAX = 0.9;
const DURATION = 1200;

const ease = (k) => 1 - (1 - k) ** 3;

export class Hourglass {
  constructor(canvas, { reduced = false } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.reduced = reduced;
    this.shown = { cut: 0, returned: 0 };
    this.from = { cut: 0, returned: 0 };
    this.target = { cut: 0, returned: 0, capacity: 0 };
    this.t0 = 0;
    this.grains = [];
    this.streamUp = 0;
    this.streamDown = 0;
    this.raf = 0;
    this.started = false;
    this.tick = this.tick.bind(this);
    this.resize();
    if (typeof ResizeObserver === 'function') {
      this.ro = new ResizeObserver(() => { if (this.resize()) this.draw(); });
      this.ro.observe(canvas);
    }
  }

  /** CSS 크기에 맞춰 화소 수를 다시 잡는다. 숨겨져 크기가 0이면 그대로 둔다 */
  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return false;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const W = Math.round(r.width);
    const H = Math.round(r.height);
    if (W === this.W && H === this.H && dpr === this.dpr) return false;
    Object.assign(this, { W, H, dpr });
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    const cap = Math.max(6, Math.round(H * 0.055));
    this.cap = cap;
    this.y0 = cap + 2;
    this.y1 = H - cap - 2;
    this.ym = (this.y0 + this.y1) / 2;
    this.hb = this.ym - this.y0;
    this.cx = W / 2;
    this.maxHalf = W / 2 - Math.max(9, W * 0.15);
    this.neck = Math.max(2, W * 0.028);
    // 넓은 끝(s=0)에서 목(s=1)까지 누적 넓이 표
    const N = 160;
    this.table = new Float64Array(N + 1);
    let acc = 0;
    for (let i = 1; i <= N; i++) {
      const s = (i - 0.5) / N;
      acc += 2 * this.half(s) * (this.hb / N);
      this.table[i] = acc;
    }
    return true;
  }

  half(s) {
    return this.neck + (this.maxHalf - this.neck) * Math.cos((Math.min(1, Math.max(0, s)) * Math.PI) / 2) ** 0.8;
  }

  /** 채운 비율(0~1) → 넓은 끝에서 모래 표면까지의 s */
  level(frac) {
    if (frac <= 0) return 0;
    const T = this.table;
    const want = frac * T[T.length - 1];
    let lo = 0;
    let hi = T.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (T[mid] < want) lo = mid; else hi = mid;
    }
    const span = T[hi] - T[lo] || 1;
    return (lo + (want - T[lo]) / span) / (T.length - 1);
  }

  frac(v) {
    const cap = this.target.capacity;
    return cap > 0 ? Math.min(1, Math.max(0, v / cap)) * FILL_MAX : 0;
  }

  set({ cut, returned, capacity }) {
    this.target = { cut, returned, capacity };
    this.canvas.dataset.cut = String(cut);
    this.canvas.dataset.returned = String(returned);
    if (this.reduced || !this.started || !this.W) {
      this.started = true;
      this.shown = { cut, returned };
      this.grains = [];
      this.draw();
      return;
    }
    const now = performance.now();
    if (returned > this.shown.returned + 0.01) this.streamUp = now + 1000;
    if (cut > this.shown.cut + 0.01) this.streamDown = now + 800;
    this.from = { ...this.shown };
    this.t0 = now;
    this.loop();
  }

  /** 보이게 되었을 때(단계 바꿈) 크기를 다시 잡아 그린다 */
  refresh() {
    this.resize();
    this.draw();
  }

  loop() {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  tick(now) {
    this.raf = 0;
    const k = ease(Math.min(1, (now - this.t0) / DURATION));
    this.shown = {
      cut: this.from.cut + (this.target.cut - this.from.cut) * k,
      returned: this.from.returned + (this.target.returned - this.from.returned) * k,
    };
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    if (now < this.streamUp) this.spawn(-1, dt);
    if (now < this.streamDown) this.spawn(1, dt);
    this.moveGrains(dt);
    this.draw();
    if (k < 1 || this.grains.length || now < this.streamUp || now < this.streamDown) this.loop();
    else this.last = 0;
  }

  spawn(dir, dt) {
    const n = Math.max(1, Math.round(110 * dt));
    for (let i = 0; i < n; i++) {
      this.grains.push({ x: this.cx + (Math.random() - 0.5) * this.neck * 1.2, y: this.ym, v: (55 + Math.random() * 70) * dir, dx: (Math.random() - 0.5) * 9, dir });
    }
  }

  surfaceY(dir) {
    if (dir < 0) return this.y0 + this.level(this.frac(this.shown.returned)) * this.hb;
    return this.y1 - this.level(this.frac(this.shown.cut)) * this.hb;
  }

  moveGrains(dt) {
    const up = this.surfaceY(-1);
    const down = this.surfaceY(1);
    this.grains = this.grains.filter((p) => {
      p.y += p.v * dt;
      p.v += 140 * dt * p.dir;
      p.x += p.dx * dt;
      const s = Math.abs(p.y - this.ym) / this.hb;
      const lim = this.half(1 - s) - 2;
      p.x = Math.min(this.cx + lim, Math.max(this.cx - lim, p.x));
      return p.dir < 0 ? p.y > up + 1 : p.y < down - 1;
    });
  }

  outline(g) {
    const steps = 40;
    const pts = [];
    for (let i = 0; i <= steps; i++) { const s = i / steps; pts.push([this.cx - this.half(s), this.y0 + s * this.hb]); }
    for (let i = steps; i >= 0; i--) { const s = i / steps; pts.push([this.cx - this.half(s), this.y1 - s * this.hb]); }
    for (let i = 0; i <= steps; i++) { const s = i / steps; pts.push([this.cx + this.half(s), this.y1 - s * this.hb]); }
    for (let i = steps; i >= 0; i--) { const s = i / steps; pts.push([this.cx + this.half(s), this.y0 + s * this.hb]); }
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  }

  /** 넓은 끝(rimY)에서 표면까지 모래. dir: 아래칸 +1(위로 쌓임), 위칸 -1(아래로 차오름) */
  sand(g, frac, rimY, dir, grad) {
    if (frac <= 0.0005) return;
    const sL = this.level(frac);
    const steps = 30;
    const y = (s) => rimY - dir * s * this.hb;
    g.beginPath();
    g.moveTo(this.cx - this.half(0), rimY);
    for (let i = 1; i <= steps; i++) { const s = (sL * i) / steps; g.lineTo(this.cx - this.half(s), y(s)); }
    const mound = Math.min(5, this.half(sL) * 0.35) * (sL < 0.98 ? 1 : 0);
    g.quadraticCurveTo(this.cx, y(sL) - dir * mound * 2, this.cx + this.half(sL), y(sL));
    for (let i = steps - 1; i >= 0; i--) { const s = (sL * i) / steps; g.lineTo(this.cx + this.half(s), y(s)); }
    g.closePath();
    g.fillStyle = grad;
    g.fill();
  }

  draw() {
    if (!this.W) return;
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);
    const W = this.W;
    const H = this.H;
    const cap = this.cap;
    const postX = this.maxHalf + Math.max(5, W * 0.08);

    // 기둥
    g.fillStyle = WOOD_LIGHT;
    g.fillRect(this.cx - postX - 1.5, cap, 3, H - cap * 2);
    g.fillRect(this.cx + postX - 1.5, cap, 3, H - cap * 2);

    // 유리
    this.outline(g);
    g.fillStyle = 'rgba(255, 255, 255, 0.5)';
    g.fill();

    // 모래
    g.save();
    this.outline(g);
    g.clip();
    const gradB = g.createLinearGradient(0, this.ym, 0, this.y1);
    gradB.addColorStop(0, SAND_TOP);
    gradB.addColorStop(1, SAND_BOTTOM);
    this.sand(g, this.frac(this.shown.cut), this.y1, 1, gradB);
    const gradT = g.createLinearGradient(0, this.y0, 0, this.ym);
    gradT.addColorStop(0, SAND_BOTTOM);
    gradT.addColorStop(1, SAND_TOP);
    this.sand(g, this.frac(this.shown.returned), this.y0, -1, gradT);
    g.fillStyle = GRAIN;
    for (const p of this.grains) g.fillRect(p.x - 0.9, p.y - 0.9, 1.8, 1.8);
    g.restore();

    // 유리 테두리와 빛
    this.outline(g);
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(70, 50, 30, 0.6)';
    g.stroke();
    g.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(this.cx - this.maxHalf * 0.6, this.y0 + 6);
    g.quadraticCurveTo(this.cx - this.maxHalf * 0.75, this.y0 + this.hb * 0.4, this.cx - this.maxHalf * 0.35, this.y0 + this.hb * 0.75);
    g.stroke();

    // 위아래 나무 받침
    const capW = (postX + 7) * 2;
    for (const y of [0, H - cap]) {
      const gr = g.createLinearGradient(0, y, 0, y + cap);
      gr.addColorStop(0, WOOD_LIGHT);
      gr.addColorStop(1, WOOD);
      g.fillStyle = gr;
      g.beginPath();
      g.roundRect ? g.roundRect(this.cx - capW / 2, y, capW, cap, 3) : g.rect(this.cx - capW / 2, y, capW, cap);
      g.fill();
    }
  }
}
