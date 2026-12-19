// Purely decorative layers for the 크리스마스 theme — nothing here touches
// physics. Everything is derived from a hash of a fixed index plus the
// current time, so there's no per-frame state to keep: the static setup
// preview and a live race draw the same scenery with no extra bookkeeping.
import { centerX, tubeHalfWidthAt } from './map.js';
import { COURSE_WIDTH, COURSE_HEIGHT } from './config.js';

function hash(n) {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

const LIGHT_COLORS = ['#ff4d5e', '#ffd35c', '#4fe08a', '#5cc8ff', '#ff8ad8'];
const LIGHT_SPACING = 46;

// Pine trees scattered over the dark area OUTSIDE the tube, so they read as
// a snowy forest the course winds through without cluttering the track.
const TREE_COUNT = 220;
const trees = [];
for (let i = 0; i < TREE_COUNT; i++) {
  const y = hash(i * 3.1) * COURSE_HEIGHT;
  const side = hash(i * 7.7) < 0.5 ? -1 : 1;
  const wallX = centerX(y) + side * (tubeHalfWidthAt(y) + 40);
  const room = side < 0 ? wallX : COURSE_WIDTH - wallX;
  if (room < 30) continue;
  const x = wallX + side * hash(i * 5.3) * room;
  trees.push({ x, y, size: 28 + hash(i * 9.1) * 46, shade: hash(i * 2.2) });
}

function drawTree(ctx, t) {
  const { x, y, size } = t;
  ctx.fillStyle = t.shade < 0.5 ? 'rgba(30, 92, 62, 0.55)' : 'rgba(22, 74, 52, 0.55)';
  for (let tier = 0; tier < 3; tier++) {
    const w = size * (0.75 - tier * 0.17);
    const top = y - size * (0.45 + tier * 0.32);
    const bottom = y - size * tier * 0.28;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + w / 2, bottom);
    ctx.lineTo(x - w / 2, bottom);
    ctx.closePath();
    ctx.fill();
  }
  // Snow on the very tip.
  ctx.fillStyle = 'rgba(240, 250, 255, 0.45)';
  ctx.beginPath();
  ctx.moveTo(x, y - size * 1.09);
  ctx.lineTo(x + size * 0.1, y - size * 0.95);
  ctx.lineTo(x - size * 0.1, y - size * 0.95);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(80, 50, 30, 0.6)';
  ctx.fillRect(x - size * 0.06, y, size * 0.12, size * 0.14);
}

export function drawBackdrop(ctx, view) {
  trees.forEach((t) => {
    if (t.y < view.top - 100 || t.y > view.bottom + 100) return;
    drawTree(ctx, t);
  });
}

// Twinkling bulbs strung along the middle of both tube walls.
export function drawStringLights(ctx, view) {
  const now = performance.now() / 1000;
  const startIndex = Math.max(0, Math.floor(view.top / LIGHT_SPACING) - 1);
  const endIndex = Math.ceil(Math.min(view.bottom, COURSE_HEIGHT) / LIGHT_SPACING) + 1;
  for (let i = startIndex; i <= endIndex; i++) {
    const y = i * LIGHT_SPACING;
    const half = tubeHalfWidthAt(y);
    const cx = centerX(y);
    [-1, 1].forEach((side) => {
      const x = cx + side * half;
      const id = i * 2 + (side > 0 ? 1 : 0);
      const color = LIGHT_COLORS[id % LIGHT_COLORS.length];
      const twinkle = 0.55 + 0.45 * Math.sin(now * (2 + hash(id) * 2.5) + hash(id * 1.7) * 6.28);
      ctx.globalAlpha = 0.25 * twinkle;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.6 + 0.4 * twinkle;
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.globalAlpha = 1;
}

// Screen-space snowfall over everything (drawn after the camera transform
// is undone), so it falls at the same pace whatever the zoom.
const FLAKE_COUNT = 140;
export function drawSnowfall(ctx, width, height) {
  const t = performance.now() / 1000;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < FLAKE_COUNT; i++) {
    const depth = 0.35 + hash(i * 4.4) * 0.65; // nearer flakes are bigger and faster
    const speed = 22 + depth * 55;
    const y = ((hash(i * 1.3) * (height + 20) + t * speed) % (height + 20)) - 10;
    const sway = Math.sin(t * (0.6 + hash(i * 6.1)) + i) * 14 * depth;
    const x = ((hash(i * 2.9) * width + sway) % width + width) % width;
    ctx.globalAlpha = 0.25 + depth * 0.5;
    ctx.beginPath();
    ctx.arc(x, y, 0.8 + depth * 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function drawStar(ctx, x, y, outerR, innerR, rotation = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rotation + (i * Math.PI) / 5;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function drawSnowflake(ctx, x, y, r, rotation = 0) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = rotation + (i * Math.PI) / 3;
    const ex = x + Math.cos(a) * r;
    const ey = y + Math.sin(a) * r;
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    // little side barbs
    const bx = x + Math.cos(a) * r * 0.6;
    const by = y + Math.sin(a) * r * 0.6;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a + 0.7) * r * 0.3, by + Math.sin(a + 0.7) * r * 0.3);
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a - 0.7) * r * 0.3, by + Math.sin(a - 0.7) * r * 0.3);
  }
  ctx.stroke();
}

// Peg ornaments get one of a few bauble colors, picked from their position
// so a given peg keeps its color for the whole race.
const ORNAMENT_COLORS = ['#e8344a', '#ffd35c', '#d9e4ee', '#3fa7ff', '#2fbf6b'];
export function ornamentColor(x, y) {
  return ORNAMENT_COLORS[Math.floor(hash(x * 0.37 + y * 0.11) * ORNAMENT_COLORS.length)];
}

// Brick chimney: two brick columns with a snow-capped rim on top, and a warm
// fireplace glow where marbles drop out the bottom.
export function drawChimneys(ctx, chimneys) {
  const flicker = 0.75 + 0.25 * Math.sin(performance.now() / 90) * Math.sin(performance.now() / 37);
  chimneys.forEach((c) => {
    const height = c.bottomY - c.topY;

    // Fireplace glow at the exit.
    const glow = ctx.createRadialGradient(c.x, c.bottomY, 4, c.x, c.bottomY, 70);
    glow.addColorStop(0, `rgba(255, 170, 60, ${0.55 * flicker})`);
    glow.addColorStop(1, 'rgba(255, 120, 40, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(c.x - 70, c.bottomY - 70, 140, 140);

    // Dark flue between the two walls.
    ctx.fillStyle = 'rgba(20, 8, 6, 0.65)';
    ctx.fillRect(c.x - c.innerHalf, c.topY, c.innerHalf * 2, height);

    [-1, 1].forEach((side) => {
      const left = side < 0 ? c.x - c.innerHalf - c.wallWidth : c.x + c.innerHalf;
      ctx.fillStyle = '#9c3b2a';
      ctx.fillRect(left, c.topY, c.wallWidth, height);
      // Mortar: horizontal courses with staggered vertical joints.
      ctx.strokeStyle = 'rgba(235, 215, 200, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const course = 10;
      for (let y = c.topY + course, row = 0; y < c.bottomY; y += course, row++) {
        ctx.moveTo(left, y);
        ctx.lineTo(left + c.wallWidth, y);
      }
      for (let y = c.topY, row = 0; y < c.bottomY; y += course, row++) {
        const jx = left + (row % 2 === 0 ? c.wallWidth * 0.5 : c.wallWidth * 0.15);
        ctx.moveTo(jx, y);
        ctx.lineTo(jx, Math.min(y + course, c.bottomY));
      }
      ctx.stroke();
      ctx.strokeStyle = '#5e1f15';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(left, c.topY, c.wallWidth, height);
    });

    // Snow piled on the rim.
    ctx.fillStyle = '#f4fbff';
    [-1, 1].forEach((side) => {
      const mid = c.x + side * (c.innerHalf + c.wallWidth / 2);
      ctx.beginPath();
      ctx.ellipse(mid, c.topY + 1, c.wallWidth / 2 + 4, 6, 0, Math.PI, 0);
      ctx.fill();
    });
  });
}

// Icy sled ramp: a snow-white slope with a pale-blue ice sheen and two
// sled-runner grooves along it, plus a small sled at the top of each ramp.
export function drawSledRamps(ctx, ramps) {
  ramps.forEach((r) => {
    const trace = () => {
      ctx.beginPath();
      r.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    trace();
    ctx.strokeStyle = '#7fb8d8';
    ctx.lineWidth = r.thickness + 4;
    ctx.stroke();
    trace();
    ctx.strokeStyle = '#eaf7ff';
    ctx.lineWidth = r.thickness;
    ctx.stroke();
    // Runner grooves, just under the top surface.
    ctx.save();
    ctx.translate(0, -2);
    trace();
    ctx.strokeStyle = 'rgba(120, 175, 210, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([14, 6]);
    ctx.stroke();
    ctx.restore();
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';

    // A little red sled riding the steep top of the slope.
    const a = r.points[2];
    const b = r.points[3];
    drawSled(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2, Math.atan2(b.y - a.y, b.x - a.x), r.thickness);
  });
}

// Drawn in the slope's own frame: local +x points downhill along the ramp,
// local -y is "up" off its surface.
function drawSled(ctx, x, y, slopeAngle, rampThickness) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(slopeAngle);
  if (Math.cos(slopeAngle) < 0) ctx.scale(1, -1); // keep it upright on a right-to-left ramp
  ctx.translate(0, -rampThickness / 2 - 9);
  ctx.strokeStyle = '#ffd35c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-16, 8);
  ctx.lineTo(14, 8);
  ctx.quadraticCurveTo(22, 8, 20, 0);
  ctx.stroke();
  ctx.fillStyle = '#d81f3c';
  ctx.fillRect(-14, -2, 26, 7);
  ctx.fillStyle = '#ffd35c';
  ctx.fillRect(-12, 5, 2, 3);
  ctx.fillRect(8, 5, 2, 3);
  ctx.restore();
}
