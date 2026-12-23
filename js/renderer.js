import * as particleManager from './particleManager.js';
import * as camera from './camera.js';
import * as viewport from './viewport.js';
import { centerX, tubeHalfWidthAt } from './map.js';
import * as xmas from './christmasDecor.js';
import * as soft from './softDecor.js';
import {
  COURSE_WIDTH,
  COURSE_HEIGHT,
  GOAL_Y,
  PEG_BOUNCE_MS,
  PEG_BOUNCE_SCALE,
  MAGNET_RADIUS,
  WIND_VORTEX_RADIUS,
  BOUNCE_PAD_SINK_MS,
  BOUNCE_PAD_SINK_DEPTH,
  BOUNCE_PAD_SPRING_MS,
  BOUNCE_PAD_SPRING_HEIGHT,
  BOUNCE_PAD_SETTLE_MS,
  COLORS,
} from './config.js';

let ctx = null;
let currentView = { top: 0, bottom: COURSE_HEIGHT }; // visible world y-range, set each frame

const isXmas = () => COLORS.style === 'christmas';
const isSoft = () => COLORS.style === 'soft';
// Dark outline behind canvas text on dark themes, white on the light one.
const textHalo = () => (isSoft() ? '#ffffff' : '#05060f');

export function initRenderer(canvas) {
  ctx = canvas.getContext('2d');
}

function pathVertices(body) {
  const vertices = body.vertices;
  ctx.beginPath();
  ctx.moveTo(vertices[0].x, vertices[0].y);
  for (let i = 1; i < vertices.length; i++) {
    ctx.lineTo(vertices[i].x, vertices[i].y);
  }
  ctx.closePath();
}

function clear() {
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, viewport.getWidth(), viewport.getHeight());
  if (isSoft()) soft.drawMeadow(ctx, viewport.getWidth(), viewport.getHeight());
}

function drawCourseBackground() {
  ctx.fillStyle = COLORS.courseBg;
  ctx.fillRect(0, 0, COURSE_WIDTH, COURSE_HEIGHT);
}

function drawWall(body) {
  pathVertices(body);
  ctx.fillStyle = COLORS.wall;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLORS.wallEdge;
  ctx.stroke();
}

function drawPeg(body) {
  const { x, y } = body.position;
  const elapsed = performance.now() - body.plugin.hitAt;
  let r = body.circleRadius;

  if (elapsed < PEG_BOUNCE_MS) {
    const t = 1 - elapsed / PEG_BOUNCE_MS;
    r *= 1 + (PEG_BOUNCE_SCALE - 1) * t * t;
  }

  if (isXmas()) return drawOrnament(x, y, r, xmas.ornamentColor(x, y), elapsed < PEG_BOUNCE_MS);
  if (isSoft()) return soft.drawFlower(ctx, x, y, r * 1.25, soft.petalColor(x, y), elapsed < PEG_BOUNCE_MS);

  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.peg;
  ctx.fill();
}

// A glass Christmas bauble: colored ball, a soft shine, and a little metal
// cap on top. Used for pegs and (bigger, with a gold band) for bumpers.
function drawOrnament(x, y, r, color, lit, band = false) {
  if (lit) {
    ctx.beginPath();
    ctx.arc(x, y, r * 1.6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.25;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#c9cdd6';
  ctx.fillRect(x - r * 0.28, y - r - r * 0.3, r * 0.56, r * 0.38);

  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  if (band) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = COLORS.bumperRing;
    ctx.fillRect(x - r, y - r * 0.16, r * 2, r * 0.32);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.arc(x + i * r * 0.4, y, r * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.28, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.fill();
}

function drawBumper(body) {
  const { x, y } = body.position;
  const r = body.circleRadius;
  const lit = body.plugin && performance.now() < body.plugin.flashUntil;

  if (isXmas()) return drawOrnament(x, y, r, lit ? '#ff5a70' : COLORS.bumper, lit, true);
  if (isSoft()) return soft.drawMochi(ctx, x, y, r, lit ? COLORS.bumperFlash : COLORS.bumper, lit);

  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = lit ? COLORS.bumperFlash : COLORS.bumper;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
  ctx.fillStyle = lit ? COLORS.bumper : COLORS.bumperRing;
  ctx.fill();

  ctx.lineWidth = 2;
  ctx.strokeStyle = COLORS.bumperRing;
  ctx.beginPath();
  ctx.arc(x, y, r + 2, 0, Math.PI * 2);
  ctx.stroke();
}

const BOUNCE_PAD_ANIM_MS = BOUNCE_PAD_SINK_MS + BOUNCE_PAD_SPRING_MS + BOUNCE_PAD_SETTLE_MS;

// Positive = the mat's center dipping down (sinking under a landing
// marble's "weight"); negative = springing up past neutral. Three eased
// phases chained back to back: sink down, spring up past neutral (bigger
// than the dip, for a real overshoot), then ease back to flat.
function bouncePadDeflection(elapsedMs) {
  if (elapsedMs < BOUNCE_PAD_SINK_MS) {
    const t = elapsedMs / BOUNCE_PAD_SINK_MS;
    return BOUNCE_PAD_SINK_DEPTH * Math.sin((t * Math.PI) / 2);
  }
  const afterSink = elapsedMs - BOUNCE_PAD_SINK_MS;
  if (afterSink < BOUNCE_PAD_SPRING_MS) {
    const t = afterSink / BOUNCE_PAD_SPRING_MS;
    const eased = 0.5 - 0.5 * Math.cos(t * Math.PI);
    return BOUNCE_PAD_SINK_DEPTH + (-BOUNCE_PAD_SPRING_HEIGHT - BOUNCE_PAD_SINK_DEPTH) * eased;
  }
  const afterSpring = afterSink - BOUNCE_PAD_SPRING_MS;
  const t = afterSpring / BOUNCE_PAD_SETTLE_MS;
  const eased = 0.5 - 0.5 * Math.cos(Math.min(t, 1) * Math.PI);
  return -BOUNCE_PAD_SPRING_HEIGHT * (1 - eased);
}

// A small permanent upward bow even at rest, so it reads as a taut,
// springy mat on sight instead of looking like a plain flat bar right up
// until the first hit.
const BOUNCE_PAD_REST_ARC = -5;

// Drawn as a flexing mat (curved top/bottom edges pinned at two end posts,
// like a real trampoline pinned to its frame) instead of the plain static
// rectangle the physics body actually is — the body itself never changes
// shape, this is purely a skin on top of it.
function drawBouncePad(body) {
  const { x, y } = body.position;
  const halfWidth = (body.bounds.max.x - body.bounds.min.x) / 2;
  const halfThickness = (body.bounds.max.y - body.bounds.min.y) / 2;
  const elapsed = performance.now() - body.plugin.hitAt;
  const deflection = BOUNCE_PAD_REST_ARC + (elapsed < BOUNCE_PAD_ANIM_MS ? bouncePadDeflection(elapsed) : 0);
  const lit = performance.now() < body.plugin.flashUntil;

  const leftX = x - halfWidth;
  const rightX = x + halfWidth;
  const topY = y - halfThickness;
  const bottomY = y + halfThickness;
  // *2 because a quadratic curve's own midpoint only reaches halfway to its
  // control point, so this keeps the mat's visible peak matching the
  // config constants' actual px values instead of being half as tall.
  const controlTopY = topY + deflection * 2;
  const controlBottomY = bottomY + deflection * 2;

  const matPath = () => {
    ctx.beginPath();
    ctx.moveTo(leftX, topY);
    ctx.quadraticCurveTo(x, controlTopY, rightX, topY);
    ctx.lineTo(rightX, bottomY);
    ctx.quadraticCurveTo(x, controlBottomY, leftX, bottomY);
    ctx.closePath();
  };
  matPath();
  ctx.fillStyle = lit ? COLORS.bouncePadFlash : COLORS.bouncePad;
  ctx.fill();
  if (isXmas() && !lit) {
    // Candy-cane stripes across the mat.
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    for (let sx = leftX - 40; sx < rightX + 40; sx += 22) {
      ctx.beginPath();
      ctx.moveTo(sx, bottomY + 40);
      ctx.lineTo(sx + 9, bottomY + 40);
      ctx.lineTo(sx + 9 + 60, topY - 40);
      ctx.lineTo(sx + 60, topY - 40);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // The stripes replaced the current path — rebuild the mat's outline
    // before stroking it, or the edge gets drawn around the last stripe.
    matPath();
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLORS.bouncePadEdge;
  ctx.stroke();

  // End posts, anchoring the mat to something — otherwise a lone curved
  // shape floating in the tube doesn't read as "pinned down and springy".
  const postRadius = halfThickness * 0.9;
  ctx.fillStyle = COLORS.bouncePadEdge;
  [leftX, rightX].forEach((postX) => {
    ctx.beginPath();
    ctx.arc(postX, y, postRadius, 0, Math.PI * 2);
    ctx.fill();
  });
}

// Christmas walls: outline every wall first, then fill them all on top, so
// the overlapping tube segments merge into one smooth band with a single
// continuous snowy edge instead of showing a white seam at every joint.
function drawMergedWalls(walls) {
  ctx.lineWidth = isSoft() ? 4 : 5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.wallEdge;
  walls.forEach((body) => {
    pathVertices(body);
    ctx.stroke();
  });
  ctx.fillStyle = COLORS.wall;
  walls.forEach((body) => {
    pathVertices(body);
    ctx.fill();
  });
  ctx.lineJoin = 'miter';
}

const SPECIAL_LABELS = new Set(['spinner', 'windmillGate', 'bumper', 'peg', 'bouncePad', 'chimney', 'sledRamp']);

function drawBodies(bodies) {
  const merged = isXmas() || isSoft();
  if (isSoft()) {
    soft.drawTubeWalls(ctx, currentView, COLORS.wall, COLORS.wallEdge);
    drawMergedWalls(bodies.filter((b) => !SPECIAL_LABELS.has(b.label) && !b.tubeWall));
  } else if (merged) drawMergedWalls(bodies.filter((b) => !SPECIAL_LABELS.has(b.label)));
  bodies.forEach((body) => {
    if (body.label === 'spinner' || body.label === 'windmillGate') return;
    if (body.label === 'bumper') return drawBumper(body);
    if (body.label === 'peg') return drawPeg(body);
    if (body.label === 'bouncePad') return drawBouncePad(body);
    if (!merged) drawWall(body);
  });
}

function drawMagnets(magnets, repelling) {
  const pulse = (performance.now() % 700) / 700; // 0..1 breathing cycle
  magnets.forEach((magnet) => {
    const ringR = MAGNET_RADIUS * (0.55 + 0.15 * Math.sin(pulse * Math.PI * 2));
    ctx.beginPath();
    ctx.arc(magnet.x, magnet.y, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = repelling ? COLORS.magnetRepel : COLORS.magnet;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.35;
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (isXmas()) {
      // A tree-topper star; spins briefly while it's pushing marbles away.
      const spin = repelling ? performance.now() / 120 : 0;
      ctx.globalAlpha = 0.3;
      xmas.drawStar(ctx, magnet.x, magnet.y, 30, 13, -Math.PI / 2 + spin);
      ctx.fillStyle = repelling ? COLORS.magnetRepel : COLORS.magnet;
      ctx.fill();
      ctx.globalAlpha = 1;
      xmas.drawStar(ctx, magnet.x, magnet.y, 19, 8, -Math.PI / 2 + spin);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = COLORS.magnetCore;
      ctx.stroke();
      return;
    }
    if (isSoft()) {
      // A pink heart that beats, and wobbles while pushing marbles away.
      const beat = 1 + 0.12 * Math.sin(pulse * Math.PI * 2);
      const wobble = repelling ? Math.sin(performance.now() / 50) * 0.25 : 0;
      ctx.save();
      ctx.translate(magnet.x, magnet.y);
      ctx.rotate(wobble);
      soft.drawHeart(ctx, 0, 4, 20 * beat);
      ctx.fillStyle = repelling ? COLORS.magnetRepel : COLORS.magnet;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = soft.OUTLINE;
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.arc(magnet.x, magnet.y, 14, 0, Math.PI * 2);
    ctx.fillStyle = repelling ? COLORS.magnetRepel : COLORS.magnet;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(magnet.x, magnet.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.magnetCore;
    ctx.fill();
  });
}

// Three rotating arcs read as a spinning pinwheel/whirlwind — spins slowly
// while pulling marbles in, then snaps to spin the other way (and faster)
// during the burst, so the direction reversal itself telegraphs "now it's
// pushing out" independent of the color change.
function drawWindVortices(vortices, bursting) {
  const rotation = (performance.now() / 1000) * (bursting ? -5 : 1.6);
  const color = bursting ? COLORS.windVortexBurst : COLORS.windVortex;
  vortices.forEach((vortex) => {
    // Faint outer ring showing the actual pull/burst radius, same idea as
    // the magnet's breathing ring.
    ctx.beginPath();
    ctx.arc(vortex.x, vortex.y, WIND_VORTEX_RADIUS, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.12;
    ctx.stroke();
    ctx.globalAlpha = 1;

    for (let i = 0; i < 3; i++) {
      const r = 18 + i * 16;
      const startAngle = rotation + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(vortex.x, vortex.y, r, startAngle, startAngle + Math.PI * 0.55);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.45;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if (isXmas()) {
      ctx.strokeStyle = COLORS.windVortexCore;
      ctx.lineWidth = 2.5;
      xmas.drawSnowflake(ctx, vortex.x, vortex.y, 14, rotation);
      return;
    }
    if (isSoft()) {
      ctx.save();
      ctx.translate(vortex.x, vortex.y);
      ctx.rotate(rotation);
      soft.drawFlower(ctx, 0, 0, 13, '#cfe8ff', bursting);
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.arc(vortex.x, vortex.y, 9, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(vortex.x, vortex.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.windVortexCore;
    ctx.fill();
  });
}

// White diagonal stripes, clipped to the current path and fixed to the
// body's own frame so they turn with it instead of sliding along it.
function drawCandyStripes(body) {
  ctx.save();
  ctx.clip();
  ctx.translate(body.position.x, body.position.y);
  ctx.rotate(body.angle);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  for (let sx = -300; sx < 300; sx += 26) {
    ctx.beginPath();
    ctx.moveTo(sx, 40);
    ctx.lineTo(sx + 11, 40);
    ctx.lineTo(sx + 11 + 40, -40);
    ctx.lineTo(sx + 40, -40);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// Rotating star (christmas): drawn as one gold star outline matching the
// compound body's pieces, instead of the pieces one by one.
function drawStarSpinner(s) {
  const { x, y } = s.body.position;
  const rotation = -Math.PI / 2 + s.body.angle;
  const { outerRadius, innerRadius } = s.star;
  ctx.save();
  ctx.shadowColor = 'rgba(255, 211, 92, 0.7)';
  ctx.shadowBlur = 22;
  xmas.drawStar(ctx, x, y, outerRadius, innerRadius, rotation);
  ctx.fillStyle = s.color;
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff6d0';
  ctx.stroke();
  ctx.lineJoin = 'miter';
  // Inner facets: a line from the centre to each point, for a bit of depth.
  ctx.strokeStyle = 'rgba(190, 130, 20, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = rotation + (i * 2 * Math.PI) / 5;
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * outerRadius * 0.92, y + Math.sin(a) * outerRadius * 0.92);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, Math.PI * 2);
  ctx.fillStyle = '#fff6d0';
  ctx.fill();
}

function drawSpinners(spinners) {
  spinners.forEach((s) => {
    if (s.star) return drawStarSpinner(s);
    const parts = s.body.parts.length > 1 ? s.body.parts.slice(1) : [s.body];
    parts.forEach((part) => {
      pathVertices(part);
      ctx.fillStyle = s.color;
      ctx.fill();
      if (isXmas()) drawCandyStripes(s.body);
      ctx.lineWidth = 2;
      ctx.strokeStyle = s.color === COLORS.windmill ? COLORS.windmillEdge : COLORS.spinnerEdge;
      ctx.stroke();
    });
    ctx.beginPath();
    // The gate bar turns around its hub, not its body center.
    const pivot = s.gate ? s.gate.hub : s.body.position;
    ctx.arc(pivot.x, pivot.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.background;
    ctx.fill();
  });
}

function drawSlowZones(slowZones, dynamicZoom) {
  slowZones.forEach((zone) => {
    // A zone burns out after the first 2 marbles cross it (see race.js's
    // applySlowZones) — drawn as a faint dead patch instead of the normal
    // tint so it's obvious at a glance it no longer does anything.
    ctx.fillStyle = zone.disabled ? (isSoft() ? 'rgba(107, 79, 63, 0.04)' : 'rgba(255, 255, 255, 0.04)') : COLORS.slowZone;
    ctx.fillRect(0, zone.yStart, COURSE_WIDTH, zone.yEnd - zone.yStart);

    // Labeled so it doesn't read as just a tinted stretch of tube — every
    // marble drifts through the tint, but only whoever's currently 1st or
    // 2nd actually feels the slow (see race.js's applySlowZones), and that
    // distinction isn't visible from the tint alone.
    const midY = (zone.yStart + zone.yEnd) / 2;
    ctx.save();
    ctx.translate(centerX(midY), midY);
    ctx.scale(1 / dynamicZoom, 1 / dynamicZoom);
    ctx.font = '700 13px "Baloo 2", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = textHalo();
    ctx.fillStyle = zone.disabled ? (isSoft() ? 'rgba(107, 79, 63, 0.35)' : 'rgba(255, 255, 255, 0.35)') : COLORS.windVortex;
    const zoneName = isXmas() ? '눈보라 구간' : isSoft() ? '느릿느릿 구간' : '슬로우 구간';
    const label = zone.disabled ? `${zoneName} (무력화)` : zoneName;
    ctx.strokeText(label, 0, 0);
    ctx.fillText(label, 0, 0);
    ctx.restore();
  });
}

function drawGoalLine() {
  const cx = centerX(GOAL_Y);
  const halfWidth = tubeHalfWidthAt(GOAL_Y);
  if (isXmas()) {
    // Candy-cane finish line: white base with red dashes on top.
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx - halfWidth, GOAL_Y);
    ctx.lineTo(cx + halfWidth, GOAL_Y);
    ctx.stroke();
    ctx.strokeStyle = '#e8344a';
    ctx.setLineDash([12, 12]);
    ctx.stroke();
    ctx.setLineDash([]);
    return;
  }
  if (isSoft()) {
    // Picnic-blanket finish line: pink base with brown dashes.
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#ffc2d4';
    ctx.beginPath();
    ctx.moveTo(cx - halfWidth, GOAL_Y);
    ctx.lineTo(cx + halfWidth, GOAL_Y);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = soft.OUTLINE;
    ctx.setLineDash([10, 10]);
    ctx.stroke();
    ctx.setLineDash([]);
    return;
  }
  ctx.strokeStyle = COLORS.goalLine;
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(cx - halfWidth, GOAL_Y);
  ctx.lineTo(cx + halfWidth, GOAL_Y);
  ctx.stroke();
  ctx.setLineDash([]);
}

// Ribbon cross + bow on a square marble, turning a plain block into a
// little wrapped present. The square's sides are axis-aligned in the
// body's own frame (Matter builds its 4-gon that way), so rotating by
// body.angle lines the ribbon up with the box.
function drawGiftRibbon(pos, angle, radius) {
  const half = radius / Math.SQRT2;
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(angle);
  ctx.fillStyle = '#fff4c2';
  ctx.fillRect(-half, -1.2, half * 2, 2.4);
  ctx.fillRect(-1.2, -half, 2.4, half * 2);
  ctx.beginPath();
  ctx.ellipse(-2.2, -half, 2.4, 1.5, -0.5, 0, Math.PI * 2);
  ctx.ellipse(2.2, -half, 2.4, 1.5, 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMarbles(marbles, dynamicZoom, slowedSet) {
  marbles.forEach((m) => {
    const pos = m.getPosition();
    const radius = m.radius; // per-marble stored radius — shape-agnostic (see entities/marble.js)

    ctx.globalAlpha = m.finished ? 0.4 : 1;

    // Soft theme: the marble is a picture (see softDecor.js); falls back to
    // the drawn shape below until the pictures have loaded.
    const pictured = isSoft() && soft.drawMarbleSprite(ctx, m, pos, radius);
    if (!pictured) {
      if (m.body.circleRadius) {
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      } else {
        // Non-circle marble (square/hexagon) — same pathVertices helper
        // drawWall already uses for rotated polygons. body.vertices are
        // always absolute world-space, already rotated/translated by Matter
        // every step, so no extra ctx.rotate needed.
        ctx.save();
        ctx.translate(pos.x - m.body.position.x, pos.y - m.body.position.y);
        pathVertices(m.body);
        ctx.restore();
      }
      ctx.fillStyle = isSoft() ? `hsl(${m.hue}, 85%, 86%)` : m.color;
      ctx.fill();
      ctx.lineWidth = isSoft() ? 1.8 : 1.5;
      ctx.strokeStyle = isSoft() ? soft.OUTLINE : `hsl(${m.hue}, 70%, 30%)`;
      ctx.stroke();
      if (isSoft()) soft.drawFace(ctx, pos.x, pos.y, radius, m.finished ? 'happy' : 'calm');
    }
    if (isXmas() && !m.body.circleRadius) drawGiftRibbon(pos, m.body.angle, radius);

    // Marks exactly which marble(s) the slow zone is touching right now
    // (only ever the live top 2, and only while they're actually inside
    // one) — otherwise it's not visible from the marble itself that the
    // zone's tint isn't a blanket effect on everyone passing through it.
    if (slowedSet && slowedSet.has(m)) {
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius + 4, 0, Math.PI * 2);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = COLORS.windVortex;
      ctx.stroke();
    }

    ctx.globalAlpha = 1;

    // Names scale with the base (screen-fit) zoom but stay put during the
    // extra near-goal zoom-in, so they never balloon to an unreadable size.
    ctx.save();
    ctx.translate(pos.x, pos.y + radius + 8);
    ctx.scale(1 / dynamicZoom, 1 / dynamicZoom);
    ctx.font = '700 13px "Baloo 2", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = textHalo();
    ctx.fillStyle = isSoft() ? `hsl(${m.hue}, 55%, 38%)` : m.color;
    ctx.strokeText(m.name, 0, 0);
    ctx.fillText(m.name, 0, 0);
    ctx.restore();
  });
}

export function render(race) {
  clear();
  const cam = camera.getTransform();
  ctx.save();
  ctx.translate(viewport.getWidth() / 2, viewport.getAnchorY());
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  drawCourseBackground();
  const xmasOn = isXmas();
  const view = xmasOn ? visibleWorldRange(cam) : null;
  const softOn = isSoft();
  currentView = visibleWorldRange(cam);
  if (xmasOn) xmas.drawBackdrop(ctx, view);
  if (softOn) soft.drawBackdrop(ctx, currentView);
  drawSlowZones(race.slowZones, cam.dynamicZoom);
  drawMagnets(race.magnets, race.isMagnetRepelling());
  drawWindVortices(race.windVortices, race.isWindVortexBursting());
  drawBodies(race.walls);
  if (xmasOn) {
    xmas.drawStringLights(ctx, view);
    xmas.drawChimneys(ctx, race.decor.chimneys ?? []);
    xmas.drawSledRamps(ctx, race.decor.sledRamps ?? []);
  }
  drawSpinners(race.spinners);
  drawGoalLine();
  drawMarbles(race.marbles, cam.dynamicZoom, race.currentlySlowed);
  particleManager.draw(ctx);

  ctx.restore();

  if (xmasOn) xmas.drawSnowfall(ctx, viewport.getWidth(), viewport.getHeight());
  if (softOn) soft.drawPetals(ctx, viewport.getWidth(), viewport.getHeight());
}

function visibleWorldRange(cam) {
  return {
    top: cam.y - viewport.getAnchorY() / cam.zoom,
    bottom: cam.y + (viewport.getHeight() - viewport.getAnchorY()) / cam.zoom,
  };
}
