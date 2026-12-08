// "Share my summer": draws a 1080×1920 Instagram-story card on a canvas, in the app's neon look.
const W = 1080, H = 1920;
const GOLD = '#FFBD59', CHAMPAGNE = '#F2CD95', INK = '#F7EEF6';

const loadImg = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });

function centered(ctx, text, y, font, fill, glow = 0, spacing = '0px') {
  ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = 'center';
  if ('letterSpacing' in ctx) ctx.letterSpacing = spacing;
  ctx.shadowColor = glow ? 'rgba(255,189,89,.75)' : 'transparent'; ctx.shadowBlur = glow;
  ctx.fillText(text, W / 2, y);
  ctx.shadowBlur = 0; if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

export async function storyCard({ name, stars, target, rank, streak, badges, survivor }) {
  await Promise.all(['200px Anton', '150px "Give You Glory"', '700 40px "DM Sans"', '400 40px "DM Sans"'].map(f => document.fonts.load(f))).catch(() => {});
  const [logo, photo] = await Promise.all([loadImg('/img/dif-logo-large.png'), loadImg('/img/sign-wide.jpg').catch(() => null)]);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');

  // Stage: near-black, the studio's neon sign faded in at the top, purple wash and gold floor glow
  ctx.fillStyle = '#0A070F'; ctx.fillRect(0, 0, W, H);
  if (photo) {
    const h = 1000, w = photo.width * (h / photo.height);
    ctx.globalAlpha = 0.32; ctx.drawImage(photo, (W - w) / 2, 0, w, h); ctx.globalAlpha = 1;
    const fade = ctx.createLinearGradient(0, 300, 0, 1000); fade.addColorStop(0, 'rgba(10,7,15,0)'); fade.addColorStop(1, '#0A070F');
    ctx.fillStyle = fade; ctx.fillRect(0, 0, W, 1000);
  }
  const wash = ctx.createRadialGradient(W / 2, 200, 0, W / 2, 200, 1000); wash.addColorStop(0, 'rgba(86,55,139,.55)'); wash.addColorStop(1, 'rgba(86,55,139,0)');
  ctx.fillStyle = wash; ctx.fillRect(0, 0, W, H);
  const floor = ctx.createRadialGradient(W / 2, H + 200, 0, W / 2, H + 200, 1100); floor.addColorStop(0, 'rgba(255,189,89,.35)'); floor.addColorStop(1, 'rgba(255,189,89,0)');
  ctx.fillStyle = floor; ctx.fillRect(0, 0, W, H);

  // Logo
  const lw = 640, lh = logo.height * (lw / logo.width);
  ctx.drawImage(logo, (W - lw) / 2, 70, lw, lh);

  // Title
  const t = ctx.createLinearGradient(0, 640, 0, 860); t.addColorStop(0.3, '#ffffff'); t.addColorStop(1, CHAMPAGNE);
  centered(ctx, 'SUMMER', 860, '200px Anton', t, 30);
  centered(ctx, 'Survivor', 1000, '150px "Give You Glory"', GOLD, 40);

  // The number
  centered(ctx, String(stars), 1350, '330px Anton', GOLD, 60);
  centered(ctx, survivor ? 'STARS · SURVIVED THE SUMMER' : `OF ${target} STARS TO SURVIVE`, 1430, '700 40px "DM Sans"', INK, 0, '6px');

  // Progress bar
  const bx = 160, bw = W - 320, by = 1490, bh = 26, pct = Math.min(1, stars / target);
  ctx.fillStyle = 'rgba(247,238,246,.12)'; roundRect(ctx, bx, by, bw, bh, 13); ctx.fill();
  if (pct > 0) {
    const g = ctx.createLinearGradient(bx, 0, bx + bw, 0); g.addColorStop(0, CHAMPAGNE); g.addColorStop(0.6, GOLD); g.addColorStop(1, '#E0941F');
    ctx.fillStyle = g; ctx.shadowColor = 'rgba(255,189,89,.8)'; ctx.shadowBlur = 24;
    roundRect(ctx, bx, by, Math.max(bh, bw * pct), bh, 13); ctx.fill(); ctx.shadowBlur = 0;
  }

  // Stats + badges
  const bits = [rank ? `#${rank} on the board` : '', streak >= 2 ? `🔥 ${streak}-night streak` : '', badges.length ? `${badges.length} badge${badges.length > 1 ? 's' : ''}` : ''].filter(Boolean);
  if (bits.length) centered(ctx, bits.join('  ·  '), 1610, '700 44px "DM Sans"', INK);
  if (badges.length) centered(ctx, badges.slice(0, 8).map(b => b.icon).join(' '), 1720, '72px "DM Sans"', INK);
  centered(ctx, name.toUpperCase(), badges.length ? 1800 : 1720, '700 34px "DM Sans"', 'rgba(247,238,246,.7)', 0, '5px');
  centered(ctx, '@danceitforwardstudios', 1872, '700 40px "DM Sans"', GOLD, 18, '1px');

  return new Promise(ok => c.toBlob(ok, 'image/png'));
}

// A Summer Wrapped slide as a story image: eyebrow, a big number or word, and a line or two
export async function slideCard({ eyebrow = '', big = '', line = '', sub = '' }) {
  await Promise.all(['200px Anton', '700 40px "DM Sans"', '400 40px "DM Sans"'].map(f => document.fonts.load(f))).catch(() => {});
  const logo = await loadImg('/img/dif-logo-large.png');
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0A070F'; ctx.fillRect(0, 0, W, H);
  const wash = ctx.createRadialGradient(W / 2, 500, 0, W / 2, 500, 1100); wash.addColorStop(0, 'rgba(86,55,139,.65)'); wash.addColorStop(1, 'rgba(86,55,139,0)');
  ctx.fillStyle = wash; ctx.fillRect(0, 0, W, H);
  const floor = ctx.createRadialGradient(W / 2, H + 150, 0, W / 2, H + 150, 1100); floor.addColorStop(0, 'rgba(255,189,89,.4)'); floor.addColorStop(1, 'rgba(255,189,89,0)');
  ctx.fillStyle = floor; ctx.fillRect(0, 0, W, H);
  const lw = 520, lh = logo.height * (lw / logo.width);
  ctx.drawImage(logo, (W - lw) / 2, 90, lw, lh);
  centered(ctx, eyebrow.toUpperCase(), 720, '700 40px "DM Sans"', GOLD, 0, '8px');
  let y = 760;
  if (big) {
    let size = 380; ctx.font = `${size}px Anton`;
    while (ctx.measureText(big).width > W - 140 && size > 120) { size -= 10; ctx.font = `${size}px Anton`; }
    y += size * 0.9; centered(ctx, big, y, `${size}px Anton`, GOLD, 60);
    y += 40;
  }
  ctx.font = '700 64px "DM Sans"';
  for (const ln of wrap(ctx, line, W - 160)) { y += 80; centered(ctx, ln, y, '700 64px "DM Sans"', INK); }
  if (sub) { ctx.font = '400 42px "DM Sans"'; y += 30; for (const ln of wrap(ctx, sub, W - 200)) { y += 58; centered(ctx, ln, y, '400 42px "DM Sans"', 'rgba(247,238,246,.75)'); } }
  centered(ctx, 'SUMMER SURVIVOR', 1800, '700 30px "DM Sans"', 'rgba(247,238,246,.7)', 0, '8px');
  centered(ctx, '@danceitforwardstudios', 1866, '700 40px "DM Sans"', GOLD, 18, '1px');
  return new Promise(ok => c.toBlob(ok, 'image/png'));
}
function wrap(ctx, text, max) {
  const out = []; let cur = '';
  for (const w of String(text).split(' ')) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur);
  return out;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
