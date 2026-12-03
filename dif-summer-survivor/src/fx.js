// Studio light effects, matched to the DIF pipeline dashboard:
// a gold spotlight that follows the mouse, a soft glow where you tap on phones,
// and confetti / sparkle bursts on one canvas whose loop sleeps when idle.
// Reduced motion, or Sparkles & lights switched off in Settings (body.calm)
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('calm');
const COLORS = ['#FFBD59', '#F2CD95', '#FFFFFF', '#B38CFF', '#FF9F43'];

let canvas, ctx, dpr = 1, running = false;
const parts = [];

export function initFx() {
  canvas = document.getElementById('fx-canvas');
  if (canvas) {
    ctx = canvas.getContext('2d');
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
      canvas.style.width = innerWidth + 'px'; canvas.style.height = innerHeight + 'px';
    };
    resize(); addEventListener('resize', resize);
  }

  const glow = document.getElementById('cursor-glow');
  if (!glow) return;
  let x = innerWidth / 2, y = innerHeight / 3, tx = x, ty = y, raf = 0;
  const place = () => { glow.style.transform = `translate3d(${x}px, ${y}px, 0)`; };
  const step = () => {
    x += (tx - x) * 0.14; y += (ty - y) * 0.14; place();
    raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.5 ? requestAnimationFrame(step) : 0;
  };
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    tx = e.clientX; ty = e.clientY;
    glow.classList.remove('is-tap'); glow.classList.add('is-on');
    if (reduced()) { x = tx; y = ty; place(); return; }
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => glow.classList.remove('is-on'));
  // Phones: the light blooms where your finger lands, then fades
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || reduced()) return;
    x = tx = e.clientX; y = ty = e.clientY; place();
    glow.classList.remove('is-on', 'is-tap'); void glow.offsetWidth; glow.classList.add('is-tap');
  }, { passive: true });
}

function wake() { if (!running && ctx) { running = true; requestAnimationFrame(tick); } }

export function confetti(x = innerWidth / 2, y = innerHeight / 3) {
  if (reduced() || !ctx) return;
  for (let i = 0; i < 80; i++) {
    const a = Math.random() * Math.PI * 2, v = 3 + Math.random() * 7;
    parts.push({ type: Math.random() < 0.6 ? 'rect' : 'dot', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 4, g: 0.22,
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, size: 4 + Math.random() * 5, life: 1,
      decay: 0.008 + Math.random() * 0.01, color: COLORS[i % COLORS.length] });
  }
  wake();
}

export function sparkle(x, y, n = 34) {
  if (reduced() || !ctx) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 4.5;
    parts.push({ type: 'star', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, g: 0.04, rot: Math.random() * 6, vr: 0.05,
      size: 3 + Math.random() * 6, life: 1, decay: 0.012 + Math.random() * 0.012, color: COLORS[i % 3] });
  }
  wake();
}

function star(x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) { const rad = i % 2 ? r * 0.35 : r, a = (i * Math.PI) / 4; ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
  ctx.closePath(); ctx.fill();
}

function tick() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.vx *= 0.985; p.vy = p.vy * 0.985 + p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    ctx.globalAlpha = Math.min(1, p.life * 1.4); ctx.fillStyle = p.color;
    if (p.type === 'rect') {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2 + Math.abs(Math.sin(p.rot * 2)) * p.size / 2); ctx.restore();
    } else if (p.type === 'star') star(p.x, p.y, p.size * (0.6 + 0.4 * Math.sin(p.rot * 3)));
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
  if (parts.length) requestAnimationFrame(tick);
  else { running = false; ctx.clearRect(0, 0, innerWidth, innerHeight); }
}
