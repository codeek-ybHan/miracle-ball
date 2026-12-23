// Decorations for the '말랑 친구들' (soft) theme: an original, hand-drawn,
// pastel look — cream paper, puffy clouds, little flowers and drifting
// petals, round blob marbles with dot eyes and blush cheeks. Kept apart
// from renderer.js the same way christmasDecor.js is.
import { COURSE_WIDTH, COURSE_HEIGHT, WALL_THICKNESS } from './config.js';
import { centerX, tubeHalfWidthAt } from './map.js';

export const OUTLINE = '#6b4f3f';

// Marble pictures and the screen backdrop for this theme, from image files
// the project owner supplied (assets/friends/). Anything not loaded yet just
// falls back to the drawn blob face / plain colour.
function loadImage(src) {
  if (typeof Image === 'undefined') return null; // headless sims
  const img = new Image();
  img.src = src;
  return img;
}
const ready = (img) => img && img.complete && img.naturalWidth > 0;
const SPRITES = [1, 2, 3, 4, 5].map((i) => loadImage(`assets/friends/friend${i}.png`));
const MEADOW = loadImage('assets/friends/meadow.jpg');

let nextSprite = 0;
// Draws the marble's picture (upright, a bit bigger than the physics circle
// so the round head fills it). Returns false when no picture is ready.
export function drawMarbleSprite(ctx, m, pos, radius) {
  if (m.spriteIndex === undefined) m.spriteIndex = nextSprite++ % SPRITES.length;
  const img = SPRITES[m.spriteIndex];
  if (!ready(img)) return false;
  const size = radius * 3.4;
  const scale = size / Math.max(img.naturalWidth, img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, pos.x - w / 2, pos.y - h / 2, w, h);
  return true;
}

// Fills the screen with the meadow picture (cover-fit). False if not ready.
export function drawMeadow(ctx, width, height) {
  if (!ready(MEADOW)) return false;
  const scale = Math.max(width / MEADOW.naturalWidth, height / MEADOW.naturalHeight);
  const w = MEADOW.naturalWidth * scale;
  const h = MEADOW.naturalHeight * scale;
  ctx.drawImage(MEADOW, (width - w) / 2, (height - h) / 2, w, h);
  return true;
}
const BLUSH = 'rgba(255, 120, 150, 0.55)';

function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const PETALS = ['#ffc2d4', '#fff0a8', '#cfe8ff', '#d9f2d0', '#ffd8b8'];
export const petalColor = (x, y) => PETALS[Math.floor(hash(Math.round(x) * 7 + Math.round(y) * 13) * PETALS.length)];

// Puffy clouds and tiny sparkles outside the tube, every 260px of course.
export function drawBackdrop(ctx, view) {
  const STEP = 260;
  const first = Math.floor(view.top / STEP) - 1;
  const last = Math.ceil(view.bottom / STEP) + 1;
  for (let i = first; i <= last; i++) {
    const y = i * STEP + hash(i) * 120;
    const half = tubeHalfWidthAt(y);
    const cx = centerX(y);
    const leftSpace = cx - half;
    const rightSpace = COURSE_WIDTH - (cx + half);
    const left = hash(i * 3.1) < 0.5;
    const space = left ? leftSpace : rightSpace;
    if (space > 70) {
      const w = Math.min(space - 20, 60 + hash(i * 5.3) * 50);
      const x = left ? leftSpace - w / 2 - 8 : cx + half + 8 + w / 2;
      drawCloud(ctx, x, y, w);
    }
    // sparkle on the other side
    const sSpace = left ? rightSpace : leftSpace;
    if (sSpace > 30) {
      const sx = left ? cx + half + sSpace * (0.3 + hash(i * 9.7) * 0.4) : sSpace * (0.3 + hash(i * 9.7) * 0.4);
      drawSparkle(ctx, sx, y + 60, 6 + hash(i * 2.2) * 4, '#ffd36e');
    }
  }
}

function drawCloud(ctx, x, y, w) {
  const r = w / 4;
  const puffs = [
    [x - r * 1.2, y + r * 0.3, r * 0.9],
    [x, y - r * 0.2, r * 1.2],
    [x + r * 1.2, y + r * 0.3, r * 0.9],
  ];
  // Outline every puff first, then fill them all on top, so only the
  // cloud's outer edge shows (not the circles' overlaps).
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(107, 79, 63, 0.22)';
  puffs.forEach(([px, py, pr]) => {
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.stroke();
  });
  ctx.fillStyle = '#ffffff';
  puffs.forEach(([px, py, pr]) => {
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  });
}

// The tube's two side walls, drawn as smooth bands from the same curve the
// physics walls follow (the walls themselves are straight segments, whose
// corners make a jagged outline at this light theme's thin brown edge).
export function drawTubeWalls(ctx, view, fill, edge) {
  const top = Math.max(0, view.top - 40);
  const bottom = Math.min(COURSE_HEIGHT, view.bottom + 40);
  const half = WALL_THICKNESS / 2;
  [-1, 1].forEach((side) => {
    const inner = [];
    const outer = [];
    for (let y = top; y <= bottom; y += 6) {
      const c = centerX(y) + side * tubeHalfWidthAt(y);
      inner.push([c - side * half, y]);
      outer.push([c + side * half, y]);
    }
    ctx.beginPath();
    inner.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    for (let i = outer.length - 1; i >= 0; i--) ctx.lineTo(outer[i][0], outer[i][1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = edge;
    [inner, outer].forEach((line) => {
      ctx.beginPath();
      line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    });
    ctx.lineJoin = 'miter';
  });
}

export function drawSparkle(ctx, x, y, r, color) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rr = i % 2 === 0 ? r : r * 0.3;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

// A little five-petal flower (pegs).
export function drawFlower(ctx, x, y, r, color, lit) {
  const pr = r * 0.55;
  ctx.fillStyle = color;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const px = x + Math.cos(a) * r * 0.6;
    const py = y + Math.sin(a) * r * 0.6;
    ctx.moveTo(px + pr, py);
    ctx.arc(px, py, pr, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.38, 0, Math.PI * 2);
  ctx.fillStyle = lit ? '#ffffff' : '#ffe07a';
  ctx.fill();
  ctx.stroke();
}

// Dot eyes, blush cheeks and a tiny mouth. `mood`: 'calm' | 'happy' | 'wow'.
// Drawn in the face's own frame (no rotation) so faces stay upright.
export function drawFace(ctx, x, y, r, mood = 'calm') {
  const eyeDX = r * 0.36;
  const eyeY = y - r * 0.08;
  ctx.fillStyle = OUTLINE;
  ctx.strokeStyle = OUTLINE;
  if (mood === 'happy') {
    ctx.lineWidth = Math.max(1, r * 0.11);
    ctx.lineCap = 'round';
    [-1, 1].forEach((s) => {
      ctx.beginPath();
      ctx.arc(x + s * eyeDX, eyeY + r * 0.05, r * 0.13, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    });
  } else {
    const er = mood === 'wow' ? r * 0.13 : r * 0.1;
    [-1, 1].forEach((s) => {
      ctx.beginPath();
      ctx.arc(x + s * eyeDX, eyeY, er, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.fillStyle = BLUSH;
  [-1, 1].forEach((s) => {
    ctx.beginPath();
    ctx.ellipse(x + s * r * 0.58, y + r * 0.2, r * 0.17, r * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (mood === 'wow') {
    ctx.arc(x, y + r * 0.26, r * 0.1, 0, Math.PI * 2);
    ctx.fillStyle = OUTLINE;
    ctx.fill();
  } else {
    ctx.arc(x - r * 0.08, y + r * 0.18, r * 0.08, 0, Math.PI);
    ctx.moveTo(x + r * 0.16, y + r * 0.18);
    ctx.arc(x + r * 0.08, y + r * 0.18, r * 0.08, 0, Math.PI);
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

// Round mochi bumper with a face; squishes and goes "wow" when hit.
export function drawMochi(ctx, x, y, r, color, lit) {
  const sx = lit ? 1.12 : 1;
  const sy = lit ? 0.9 : 1;
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.04, r * sx, r * sy, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x - r * 0.4, y - r * 0.45, r * 0.22, r * 0.12, -0.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.fill();
  drawFace(ctx, x, y + r * 0.05, r * 0.75, lit ? 'wow' : 'happy');
}

export function drawHeart(ctx, x, y, size) {
  ctx.beginPath();
  ctx.moveTo(x, y + size * 0.35);
  ctx.bezierCurveTo(x - size * 1.1, y - size * 0.3, x - size * 0.45, y - size * 1.05, x, y - size * 0.45);
  ctx.bezierCurveTo(x + size * 0.45, y - size * 1.05, x + size * 1.1, y - size * 0.3, x, y + size * 0.35);
  ctx.closePath();
}

// Petals drifting down in screen space.
export function drawPetals(ctx, width, height) {
  const t = performance.now() / 1000;
  const count = Math.round((width * height) / 26000);
  for (let i = 0; i < count; i++) {
    const speed = 18 + hash(i) * 22;
    const x = (hash(i * 1.7) * width + Math.sin(t * 0.7 + i) * 20 + width) % width;
    const y = (hash(i * 2.9) * height + t * speed) % (height + 20) - 10;
    const rot = t * (0.6 + hash(i * 4.1)) + i;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.ellipse(0, 0, 4, 2.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = PETALS[i % PETALS.length];
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
