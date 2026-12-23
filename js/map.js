import * as physics from './physics.js';
import { Spinner, StarSpinner } from './entities/spinner.js';
import {
  COURSE_WIDTH,
  COURSE_HEIGHT,
  S,
  WALL_THICKNESS,
  TUBE_HALF_WIDTH,
  TUBE_WIDTH_VARIATION,
  TUBE_WIDTH_PERIOD,
  WAVE_AMPLITUDE,
  WAVE_PERIOD,
  PEG_RADIUS,
  SPINNER_SPEED,
  SPINNER_LENGTH,
  WINDMILL_LENGTH,
  WINDMILL_GATE_DENSITY,
  WINDMILL_GATE_FRICTION_AIR,
  WINDMILL_GATE_RESTITUTION,
  BUMPER_RADIUS,
  BUMPER_RESTITUTION,
  BOUNCE_PAD_THICKNESS,
  BOUNCE_PAD_MARGIN,
  BOUNCE_PAD_RESTITUTION,
  BOUNCE_PAD_FRICTION,
  COLORS,
  FINISH,
} from './config.js';

// The track's centerline snakes left/right as it descends, like a winding tube.
export function centerX(y) {
  return COURSE_WIDTH / 2 + WAVE_AMPLITUDE * Math.sin((y / WAVE_PERIOD) * Math.PI * 2);
}

// The tube's width also breathes wider/narrower as it descends (out of phase
// with the left-right wave), instead of staying a constant width the whole
// way — this is the "road itself", not just the winding route through it.
export function tubeHalfWidthAt(y) {
  return TUBE_HALF_WIDTH + TUBE_WIDTH_VARIATION * Math.sin((y / TUBE_WIDTH_PERIOD) * Math.PI * 2);
}

function tubeChain(side, bodies, yStart = 0) {
  // Sampling resolution is tied to WAVE_PERIOD (28 samples/cycle, matching
  // the original 1400/50 ratio) rather than a fixed pixel step — since
  // WAVE_PERIOD scales with S, this keeps both curve smoothness (safe wall
  // angles) AND total segment count roughly constant regardless of S. Long
  // segments are only safe from tunneling because MARBLE_MAX_SPEED is kept
  // well under WALL_THICKNESS + marble diameter (see config.js) — Matter's
  // collision detection is discrete (checked only at each step's resolved
  // position, not swept along the path), so speed is what actually bounds
  // whether a fast marble can skip clean through a thin wall in one step.
  const sampleStep = WAVE_PERIOD / 28;
  const points = [];
  for (let y = yStart; y <= COURSE_HEIGHT; y += sampleStep) {
    points.push({ x: centerX(y) + side * tubeHalfWidthAt(y), y });
  }
  // Each segment is a separate straight rotated rectangle, and consecutive
  // segments turn by a few degrees at every joint to follow the curve — a
  // +2px pad only extends each one a hair past its own endpoint along its
  // OWN angle, which isn't enough to cover the little wedge-shaped blind
  // spot left on the outside of every bend, where neither rectangle's solid
  // body actually reaches (their edges nearly meet at one point, but the
  // area just beyond that shared corner is uncovered by either one). A
  // marble pressed hard into the wall exactly there can slip past that
  // corner and get pinned in the notch formed by the two segments' end
  // faces — genuinely stuck regardless of friction, the same failure mode
  // as the funnel wedge trap above. A generous overlap (most of a full
  // sample step, not a token 2px) makes every segment reach well past its
  // neighbor's midpoint, so the whole curve is double-covered everywhere
  // and no joint ever exposes a corner a marble could find.
  const overlap = sampleStep * 0.6;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy) + overlap;
    const angle = Math.atan2(dy, dx);
    const segment = physics.createRectBody((a.x + b.x) / 2, (a.y + b.y) / 2, length, WALL_THICKNESS, {
      isStatic: true,
      label: 'wall',
      angle,
    });
    segment.tubeWall = true; // drawn as one smooth band by the soft theme
    bodies.push(segment);
  }
}

// Shared spacing formula so pegField's stagger phases always match what
// pegRow will independently compute for the same row.
//
// `half` used to be the IDEAL tubeHalfWidthAt(y) curve directly, with
// `margin` (42) meant to leave real clearance between the edge peg
// (PEG_RADIUS=15) and the wall. That held up while the wall was thin (12),
// but after thickening it to 24 (see WALL_THICKNESS's comment) the wall's
// real inner face moved 6px further in without this margin accounting for
// it — measured out to an actual 15px gap between the edge peg and the real
// wall, LESS than a marble's 16px diameter, wedging marbles right there.
// Same fix as fittedSpinnerLength: measure from the real wall face, not the
// ideal curve.
// A wall that follows an arbitrary polyline (like tubeChain, but for
// hand-placed shapes): overlapping short rotated rectangles, each pushed a
// little past its own endpoints so no wedge-shaped blind spot is left at a
// joint.
function polylineWall(points, bodies) {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    bodies.push(
      physics.createRectBody((a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(dx, dy) + WALL_THICKNESS, WALL_THICKNESS, {
        isStatic: true,
        label: 'wall',
        angle: Math.atan2(dy, dx),
      })
    );
  }
}

// Opening of the dark course, copied from lazygyu/roulette's 'Wheel of
// fortune' map (src/data/maps.ts; 1 unit = 32px = 4 marble radii here, as in
// createDarkCourse's finish): a straight chute the pack starts in, an
// S-bend that slides left then back right through a pocket, then a short
// run with six little diamond pegs before it opens out into the regular
// winding tube at JOIN_Y. Points are [x, y] in those units, x measured from
// the chute's centerline.
const INTRO_UNIT = 32;
const INTRO_JOIN_Y = 1230;
const INTRO_TOP_Y = -400; // chute reaches well above the spawn rows
const INTRO_LEFT = [[-3.625, 8.5], [-10.875, 19.25], [-10.875, 26], [-3.125, 30], [-3.125, 33.5]];
const INTRO_RIGHT = [[3.625, 9.25], [-3.375, 20], [-3.375, 22.5], [4.625, 26], [4.625, 33.5]];
const INTRO_DIAMONDS_X = [-0.375, 2.625];
const INTRO_DIAMONDS_Y = [28, 30, 32];

function createIntro(bodies) {
  const cx = centerX(0);
  // The original walls are infinitely thin lines; ours are WALL_THICKNESS
  // thick and centred on their line, so shift each outward by half of that
  // to keep the open passage the same width.
  const half = WALL_THICKNESS / 2;
  const toPx = (side) => ([ux, uy]) => ({ x: cx + ux * INTRO_UNIT + side * half, y: uy * INTRO_UNIT });
  const joinY = INTRO_JOIN_Y;
  const left = [
    { x: cx - 3.625 * INTRO_UNIT - half, y: INTRO_TOP_Y },
    ...INTRO_LEFT.map(toPx(-1)),
    { x: centerX(joinY) - tubeHalfWidthAt(joinY), y: joinY },
  ];
  const right = [
    { x: cx + 3.625 * INTRO_UNIT + half, y: INTRO_TOP_Y },
    ...INTRO_RIGHT.map(toPx(1)),
    { x: centerX(joinY) + tubeHalfWidthAt(joinY), y: joinY },
  ];
  polylineWall(left, bodies);
  polylineWall(right, bodies);
  INTRO_DIAMONDS_X.forEach((ux) => {
    INTRO_DIAMONDS_Y.forEach((uy) => {
      bodies.push(
        physics.createRectBody(cx + ux * INTRO_UNIT, uy * INTRO_UNIT, 0.4 * INTRO_UNIT, 0.4 * INTRO_UNIT, {
          isStatic: true,
          label: 'wall',
          angle: Math.PI / 4,
        })
      );
    });
  });
  return { joinY, spawnCenterX: cx };
}

function pegSpacingAt(y, count) {
  const margin = 42;
  const half = tubeHalfWidthAt(y) - WALL_THICKNESS / 2;
  const left = centerX(y) - half + margin;
  const right = centerX(y) + half - margin;
  return { left, right, spacing: (right - left) / (count - 1) };
}

function pegRow(y, count, staggerPx, bodies) {
  const { left, right, spacing } = pegSpacingAt(y, count);
  for (let i = 0; i < count; i++) {
    const x = left + i * spacing + staggerPx;
    if (x < left - 5 || x > right + 5) continue;
    const peg = physics.createCircleBody(x, y, PEG_RADIUS, {
      isStatic: true,
      label: 'peg',
    });
    peg.plugin = { hitAt: -Infinity };
    bodies.push(peg);
  }
}

function pegField(startY, rowSpacing, rowCount, count, bodies) {
  for (let r = 0; r < rowCount; r++) {
    const y = startY + r * rowSpacing;
    const { spacing } = pegSpacingAt(y, count);
    // Four alternating offsets (not two) so there's no single "empty lane"
    // that lines up the same way on every row — with only two alternating
    // offsets, a marble falling with little sideways drift can thread the
    // exact same gap on every row and never touch a peg at all. The jump
    // between consecutive rows (0 -> half a spacing) is a full half-step
    // rather than a third, so the zigzag reads as a much sharper side-to-side
    // pattern; the two in-between phases (a quarter and three-quarters) still
    // fill out a 4-row cycle so no straight lane opens up every other row.
    const phases = [0, spacing / 2, spacing / 4, (3 * spacing) / 4];
    pegRow(y, count, phases[r % phases.length], bodies);
  }
}

// Bounce pad: fires on every single touch, no gathering required. The body
// itself only needs a modest restitution — the actual launch is a direct
// velocity kick applied in race.js's collision handler (see
// BOUNCE_PAD_LAUNCH_SPEED in config.js for why). Width is sized off the
// local tube half-width so it spans nearly the full passage and catches
// essentially everyone who comes through here, rather than being a narrow
// island some marbles just fall past.
//
// x defaults to the tube's own centerline at y, but callers that need the
// pad centered on some OTHER x (e.g. wherever the wind vortex just forced
// every marble to) must pass it explicitly — the tube's centerline itself
// drifts with the left/right wave, so a pad placed even 60px below the
// vortex can already sit tens of px off from where marbles actually are,
// which is exactly the kind of small-looking mismatch that, against a pad
// only slightly wider than a marble, turns into most marbles missing it.
function bouncePad(y, bodies, x = centerX(y), margin = BOUNCE_PAD_MARGIN) {
  const width = 2 * (tubeHalfWidthAt(y) - margin);
  const body = physics.createRectBody(x, y, width, BOUNCE_PAD_THICKNESS, {
    isStatic: true,
    restitution: BOUNCE_PAD_RESTITUTION,
    friction: BOUNCE_PAD_FRICTION,
    label: 'bouncePad',
  });
  body.plugin = { flashUntil: 0, hitAt: -Infinity };
  bodies.push(body);
}

function bumper(y, offsetRatio, bodies) {
  const body = physics.createCircleBody(centerX(y) + offsetRatio * tubeHalfWidthAt(y), y, BUMPER_RADIUS, {
    isStatic: true,
    restitution: BUMPER_RESTITUTION,
    label: 'bumper',
  });
  body.plugin = { flashUntil: 0 };
  bodies.push(body);
}

// A converging pair of angled walls. Their outer ends reach PAST the tube
// wall (`WALL_OVERLAP` below) instead of stopping short of it, and the inner
// tips leave a fixed `innerGap` regardless of the local tube width, so the
// passage never becomes too tight for a marble even where the tube is
// narrowed.
//
// This went through two earlier designs, both wrong in opposite directions:
// (1) aim the outer ends exactly AT the tube wall (reach =
// tubeHalfWidthAt(funnelY), no margin) — safe while the funnel angle was
// shallow (the plank's tilt keeps its tip close to y=funnelY, so "reach the
// ideal curve at funnelY" was a good enough stand-in for "reach the real
// wall at the TIP's own y", which drifts away from funnelY along a tilted
// plank). Once the angle was steepened for flow (see the bottleneck
// funnel's own comment), that drift stopped being negligible and opened a
// real gap beside the funnel that marbles fell through.
// (2) pull the reach IN by a WALL_CLEARANCE margin instead, on the theory
// that a wide, deliberate gap is safer than a knife's-edge near-miss.
// Confirmed by direct simulation this DID stop marbles from getting wedged
// at the tip, but it also gave fast-moving marbles a clean run of open space
// right beside the tube wall, which turned out to matter: enough speed
// carried through it that some tunneled straight through the (thin, at the
// time) tube wall itself and left the course entirely.
// Pushing the tip PAST the wall instead removes the open lane altogether —
// there's no gap left for anything to slip through, fast or slow. The
// wedge-pocket risk design (1) was worried about (a straight plank crossing
// the curved wall at a bad angle) mostly doesn't apply here: two overlapping
// STATIC bodies just merge into one continuous blocked region from the
// marble's side, with no re-entrant notch. The same trap simulation that
// verified design (2) still occasionally finds one marble resting motionless
// partway along the now-longer plank itself in an adversarial worst case
// (dropped from a near-standstill right beside it) — that's a marble resting
// on an ordinary flat surface, not wedged in a notch, and isn't reproducible
// in real play (a marble reaches any funnel with real fall speed, and
// applyWallPush/jitter still act on it) — full-race simulation across all
// three themes confirms no marble ever actually stalls there.
// `funnels`, when passed, collects { y } for every funnel this creates —
// race.js uses it to know exactly where to suppress bounce (see
// applyFunnelDamping / FUNNEL_RESTITUTION in config.js for why that can't
// just be a restitution on these wall bodies themselves).
function funnelPair(y, angle, innerGap, bodies, overlap = 0, funnels) {
  // Needs to clear not just the ideal curve but the real wall's solid inner
  // face (WALL_THICKNESS/2 further out) AND the worst-case curve drift over
  // the plank's own vertical footprint at steep angles (~50-60px observed
  // for the current angles) — 60 clears all of that with room to spare.
  // Confirmed by direct simulation (many full-race trials, all three
  // themes): 0 marbles ever escape the course through a funnel gap.
  const WALL_OVERLAP = 60;
  const cos = Math.cos(angle);
  const outerReach = tubeHalfWidthAt(y) + WALL_OVERLAP + overlap;
  const innerGapHalf = innerGap / 2;
  const halfLength = (outerReach - innerGapHalf) / (2 * cos);
  const offset = innerGapHalf + halfLength * cos;
  const cx = centerX(y);
  bodies.push(
    physics.createRectBody(cx - offset, y, halfLength * 2, 14, { isStatic: true, label: 'funnelWall', angle, friction: 0, frictionStatic: 0 })
  );
  bodies.push(
    physics.createRectBody(cx + offset, y, halfLength * 2, 14, {
      isStatic: true,
      label: 'funnelWall',
      angle: -angle,
      friction: 0,
      frictionStatic: 0,
    })
  );
  if (funnels) funnels.push({ y });
  // y of the planks' inner tips: a tilted plank pivots about its own centre,
  // so its inner end sits halfLength*sin(angle) BELOW the nominal y.
  return y + halfLength * Math.sin(angle);
}

// A single tilted plank that stops well short of the tube wall (a real open
// gap, not just a narrow one — an angled plank meeting a wall almost head-on
// forms a sealed wedge there, which is a trap regardless of how much it
// "overlaps") and crosses past the centerline on the inner end, so
// consecutive alternating planks always overlap in the middle and no marble
// can fall straight through untouched.
//
// `tiltOutward` controls which end is the HIGH end. Default (false) tilts
// the plank with its OUTER end (toward the tube wall) higher than its inner
// end, so a marble sliding down it rolls toward the CENTER — where the next
// alternating plank is waiting, the actual "zigzag" weave. The old default
// was the reverse (outer end low), which sent marbles sliding straight into
// the corner pocket between the plank's outer tip and the curved tube
// wall — the same wedge-trap shape as funnelPair's overlap=0 comment above
// — where they could sit nearly motionless instead of continuing down.
// `tiltOutward: true` keeps that old direction for the rare deliberate
// exception.
function slalomPlank(y, angle, side, bodies, tiltOutward = false) {
  const outerReach = tubeHalfWidthAt(y) - 60;
  const innerCross = 20;
  const cos = Math.cos(angle);
  const length = (outerReach + innerCross) / cos;
  const offset = (side * (outerReach - innerCross)) / 2;
  const rotation = tiltOutward ? side * angle : -side * angle;
  bodies.push(
    physics.createRectBody(centerX(y) + offset, y, length, 14, {
      isStatic: true,
      label: 'slalomPlank',
      angle: rotation,
    })
  );
}

// Gate row (lane choice): a short line of evenly spaced posts across the
// tube. Four posts (up from the old three) leaves five narrower lanes
// instead of four wider ones, so picking a lane actually matters more.
//
// Labeled 'gate' rather than lumped in with the plain tube boundary's
// 'wall' — these posts sit close enough together (the middle lane is under
// 50px wide, barely 3 marble-diameters) that a marble clipping one at an
// angle can catch the next post over before it's fully clear of the first,
// and at the marble's own default restitution that turned into a genuine
// multi-hit ping-pong between two posts (confirmed by direct simulation:
// a marble's vx reversing sign, and GAINING magnitude, three times within
// 6 frames) — exactly the side-to-side "spasm" these posts are supposed to
// prevent by simply dividing lanes, not by bouncing anyone. Same fix as the
// funnel walls (see funnelPair's own comment on Matter's restitution
// max() rule) — `gates`, when passed, collects { y } for this row so
// race.js's applyFunnelDamping can zero the marble's own restitution while
// it's near it, restored the instant it's clear.
function gateRow(y, bodies, gates) {
  [-0.5, -0.17, 0.17, 0.5].forEach((offsetRatio) => {
    bodies.push(
      physics.createRectBody(centerX(y) + offsetRatio * tubeHalfWidthAt(y), y, 14, 80, {
        isStatic: true,
        label: 'gate',
      })
    );
  });
  if (gates) gates.push({ y });
}

// A rotating spinner/windmill sweeps a full circle of radius = half its
// length around its own center as it turns, so however long we'd LIKE it to
// be, it must never be long enough (combined with how far off-center it
// sits) to sweep into the tube wall at its particular y — otherwise it would
// clip into a static wall on every rotation. This clamps the desired length
// down to whatever actually fits the local tube width, so obstacles can be
// made longer without needing to hand-place each one at a "wide" point.
//
// `half` used to be the IDEAL tubeHalfWidthAt(y) curve directly, but the
// real tubeChain wall's solid inner face sits WALL_THICKNESS/2 inside that
// curve — fine while the wall was thin (12), but after thickening it to 24
// (see that constant's comment) the windmill/spinners were still being
// fitted against the OLD, now-too-generous boundary and could physically
// clip the real (now-closer) wall on every rotation, jamming the windmill
// solid instead of ever tipping open. Subtracting the real inset here fixes
// that regardless of what WALL_THICKNESS is tuned to later.
function fittedSpinnerLength(y, desiredLength, offsetRatio) {
  const half = tubeHalfWidthAt(y) - WALL_THICKNESS / 2;
  const centerOffset = Math.abs(offsetRatio) * half;
  const safety = 20;
  const maxHalfLength = Math.max(40, half - centerOffset - safety);
  return Math.min(desiredLength, maxHalfLength * 2);
}

// fittedSpinnerLength keeps >= 20px between the trapdoor's tips and the wall
// (so its rotation can't clip the wall) — wider than a marble's 16px
// diameter, so marbles drop through that gap on either side of the closed
// door. Plug it with a static ledge from each wall in to 3px past the door's
// tip. The ledge sits entirely outside the circle the tips sweep (radius =
// half length), so it never touches the door as it tips open.
function windmillSideLedges(y, doorLength, bodies) {
  const half = tubeHalfWidthAt(y) - WALL_THICKNESS / 2;
  const innerEdge = doorLength / 2 + 3;
  const width = half - innerEdge + 6; // +6: buried into the wall, no seam
  if (width <= 0) return;
  [-1, 1].forEach((side) => {
    bodies.push(
      physics.createRectBody(centerX(y) + side * (innerEdge + width / 2), y, width, 16, {
        isStatic: true,
        label: 'wall',
      })
    );
  });
}

// ── Christmas-only obstacles ────────────────────────────────────────────

// Chimney funnel: an ordinary funnelPair whose tips feed straight into a
// short vertical brick chute. The chute's inner faces line up with the
// funnel tips' centre line, so the plank's end sits on top of the brick wall
// with no step or pocket at the joint. Walls are frictionless: with only
// horizontal support available, marbles can't arch across the chute and
// jam. Returns zones race.js uses to keep marbles from pinballing inside it
// (restitution off) and to make them drop through at a slow, steady pace.
const CHIMNEY_INNER_WIDTH = 42; // a bit over 2.5 marble diameters
const CHIMNEY_WALL_WIDTH = 18;
const CHIMNEY_LENGTH = 150;
const CHIMNEY_MAX_SPEED = 6; // same as FUNNEL_MAX_SPEED

function chimneyFunnel(y, angle, bodies, funnels) {
  const tipY = funnelPair(y, angle, CHIMNEY_INNER_WIDTH, bodies, 0, funnels);
  const cx = centerX(y);
  const innerHalf = CHIMNEY_INNER_WIDTH / 2;
  const bottomY = tipY + CHIMNEY_LENGTH;
  [-1, 1].forEach((side) => {
    bodies.push(
      physics.createRectBody(
        cx + side * (innerHalf + CHIMNEY_WALL_WIDTH / 2),
        tipY + CHIMNEY_LENGTH / 2,
        CHIMNEY_WALL_WIDTH,
        CHIMNEY_LENGTH,
        { isStatic: true, label: 'chimney', friction: 0, frictionStatic: 0 }
      )
    );
  });
  return {
    decor: { x: cx, topY: tipY, bottomY, innerHalf, wallWidth: CHIMNEY_WALL_WIDTH },
    quietZone: { yStart: y - 40, yEnd: bottomY + 20 },
    speedZone: { yStart: tipY - 10, yEnd: bottomY + 10, maxSpeed: CHIMNEY_MAX_SPEED },
  };
}

// Sled ramp: a curved ice slope from one tube wall to just past the
// centreline, steep at the wall and nearly flat at the far end, so marbles
// pick up speed and leave the lip flying sideways. The top surface is concave
// (it keeps getting flatter), so each segment's overlap tucks under the next
// one instead of leaving a bump. The lip still slopes down clearly, so
// nothing can come to rest on it, and it's frictionless ice.
const SLED_RAMP_THICKNESS = 16;
const SLED_RAMP_SEGMENTS = 12;
const SLED_RAMP_DROP = 260; // px from the wall end down to the lip
// The lip still slopes down ~24deg. Square marbles (this theme's shape)
// barely move on anything under ~0.4 rad in Matter, however frictionless:
// they tumble corner over corner instead of sliding. A near-flat lip (tried
// 5deg first) left them crawling at walking pace and piling up there.
const SLED_RAMP_LIP_SLOPE = 0.45;
const SLED_RAMP_PAST_CENTER = 40;

function sledRamp(topY, side, bodies) {
  const startX = centerX(topY) + side * tubeHalfWidthAt(topY);
  const endY = topY + SLED_RAMP_DROP;
  const endX = centerX(endY) - side * SLED_RAMP_PAST_CENTER;
  const width = endX - startX; // signed
  const lipDrop = Math.abs(width) * SLED_RAMP_LIP_SLOPE;
  const curveDrop = SLED_RAMP_DROP - lipDrop;
  const points = [];
  for (let i = 0; i <= SLED_RAMP_SEGMENTS; i++) {
    const t = i / SLED_RAMP_SEGMENTS;
    // 1-(1-t)^2: steepest at the wall, flat by the lip; plus a straight
    // lipDrop term so the lip never actually goes flat.
    points.push({ x: startX + width * t, y: topY + curveDrop * (1 - (1 - t) ** 2) + lipDrop * t });
  }
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    bodies.push(
      physics.createRectBody((a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(dx, dy) + SLED_RAMP_THICKNESS, SLED_RAMP_THICKNESS, {
        isStatic: true,
        label: 'sledRamp',
        angle: Math.atan2(dy, dx),
        friction: 0,
        frictionStatic: 0,
      })
    );
  }
  return {
    decor: { points, thickness: SLED_RAMP_THICKNESS, side },
    // Restitution off while on the ramps, so a marble landing on the ice
    // slides down it like a sled instead of bouncing back off.
    quietZone: { yStart: topY - 30, yEnd: endY + 30 },
  };
}

export function createCourse(themeId = 'dark') {
  if (themeId === 'christmas') return createChristmasCourse();
  if (themeId === 'pastel') return createPastelCourse();
  return createDarkCourse();
}

// 다크 스페이스's course — the original, unchanged sequence. Kept as its own
// function (rather than inline in createCourse) so it's the exact same,
// byte-for-byte code path regardless of the dispatcher above, i.e. zero
// regression risk for the default theme.
function createDarkCourse() {
  const bodies = [];
  const spinners = [];
  const slowZones = [];
  const magnets = [];
  const windVortices = [];
  const funnels = [];
  const gates = [];
  const speedZones = [];

  // Winding tube boundary (replaces straight side walls); its width itself
  // also varies along the way, not just its left-right curve.
  const intro = createIntro(bodies);
  tubeChain(-1, bodies, intro.joinY);
  tubeChain(1, bodies, intro.joinY);

  // 1. (Opening peg field moved to mid-course — see 6a below — so the start
  // is a clear drop and the pack pours down together instead of being
  // scattered by pegs straight away.)

  // 2. (Opening bottleneck funnel removed — the intro's S-bend does that job.)

  // 3. (Opening bumper arena moved to mid-course — see 6b below.)

  // 4. Spinner gauntlet — mounted less off-center (0.22 instead of 0.32) than
  // you might expect for a "long" spinner, because fittedSpinnerLength() caps
  // each one's actual length by how much of the local tube width is left
  // once its own off-center mount is accounted for. At 0.32 the desired
  // length was already being clamped down hard (280 -> ~150-200 in
  // practice); pulling the mount in gives the bar enough headroom that the
  // longer SPINNER_LENGTH actually shows up instead of just getting cut off.
  [
    { y: 1080 * S, offsetRatio: -0.22, speed: SPINNER_SPEED },
    { y: 1220 * S, offsetRatio: 0.22, speed: -SPINNER_SPEED },
    { y: 1360 * S, offsetRatio: -0.22, speed: SPINNER_SPEED },
  ].forEach(({ y, offsetRatio, speed }) => {
    const length = fittedSpinnerLength(y, SPINNER_LENGTH, offsetRatio);
    spinners.push(new Spinner(centerX(y) + offsetRatio * tubeHalfWidthAt(y), y, length, 14, speed, COLORS.spinner));
  });

  // 5. Wind vortex — every marble that falls through gets forced to dead
  // center right at the vortex's own y (see race.js's applyWindVortices — a
  // hard position snap, not just a force nudge, so it's an actual guarantee
  // and not just "most of the time") before spending most of the cycle
  // swirling marbles inward and briefly bursting them back outward. Given
  // real breathing room on both sides (~205px clear of the spinner gauntlet
  // above, 500px before the bounce pad below) instead of being crammed
  // right up against its neighbors.
  const vortexY = 1570 * S;
  const vortexX = centerX(vortexY);
  windVortices.push({ x: vortexX, y: vortexY });

  // 5b. Bounce pad — sits well after the vortex (nothing else in that gap),
  // so the guaranteed centering above translates into a guaranteed hit here
  // too: every marble already lines up dead center right where this pad
  // is, instead of needing a wide pad to fish for whoever happens to drift
  // into range. Explicitly centered on vortexX (not this y's own tube
  // centerline — see bouncePad()'s comment for why that distinction
  // actually matters here).
  //
  // The 500px gap itself isn't arbitrary: BOUNCE_PAD_LAUNCH_SPEED is a full
  // MARBLE_MAX_SPEED kick, and measuring the actual launch (not just
  // estimating from v²/2g, which undershoots badly once Matter's real
  // integration and repeated re-launches are in the picture) showed a
  // marble rockets ~349px straight back up off the pad. With only ~200px of
  // clearance that overshoot punched back through the vortex and into the
  // spinner gauntlet above it, and a marble that keeps re-crossing the
  // vortex on the way up and back down every bounce can end up stuck
  // oscillating there indefinitely instead of ever continuing down the
  // course. 500px keeps the entire bounce arc well clear of both.
  const bouncePadY = vortexY + 500;
  bouncePad(bouncePadY, bodies, vortexX);

  // 5c. (First slow zone removed.)

  // 6. Zigzag slalom — 2 planks (was 4), with a wide 160px gap above the first one
  // so it reads as clearly separate from the slow zone rather than crowding
  // right up against it.
  //
  // Angle bumped up from 0.1 to 0.22 (~5.7deg to ~12.6deg) — but the angle
  // alone was never the reason marbles used to sit dead-still on a plank
  // for tens of seconds at a time (0.28 alone didn't fix it either; see
  // entities/marble.js's frictionStatic comment for the real cause). This
  // steeper tilt is just a smaller, secondary help on top of that fix.
  //
  // Only the first plank keeps the old outward tilt (see slalomPlank's
  // comment) — the rest tilt inward so marbles weave toward the center
  // instead of sliding into the corner pocket by the tube wall.
  slalomPlank(2770 * S, 0.18, 1, bodies, true);
  slalomPlank(2880 * S, 0.18, -1, bodies);

  // 6a. Peg field, moved here from the opening. Needs a WIDE stretch of tube
  // (the tube breathes between ~135 and ~245 half-width, widest at y=3500):
  // in a narrow stretch the peg gaps shrink below a marble's diameter and
  // marbles end up resting on top of the pegs. Sits between the bounce pad
  // (2698) and the first slalom plank (3878).
  // 8 rows x 7 pegs (was 7 x 5): with 5 pegs the gaps were ~60px, almost 4
  // marble diameters wide, so marbles just drifted through. 7 pegs leaves
  // ~30px (about 2 diameters) — still passable, but every marble gets hit.
  // 8 rows is the most that fits: the last row sits at y=3739 and the first
  // slalom plank's top edge is at ~3850 (more rows run into it).
  pegField(3200, 55 * S, 8, 7, bodies);

  // 6b. Bumper arena, moved here from the opening: the open stretch after the
  // last slalom plank (4340) and before the gate row (5192). Bumpers only need
  // ~110px between them, so they fit this narrower stretch fine.
  const bumperMidY = 4520;
  bumper(bumperMidY, -0.52, bodies);
  bumper(bumperMidY, 0.52, bodies);
  bumper(bumperMidY + 168, 0, bodies);

  // 7. (Four-blade windmill removed — plain open stretch here instead.)

  // 8. Gate row (lane choice)
  const gateY = 3709 * S;
  gateRow(gateY, bodies, gates);

  // 8b. Magnet — pulls marbles in toward its center for most of its cycle,
  // then shoves them back out in a short burst, scattering whoever's nearby
  // when the burst lands.
  const magnetY = 3873 * S;
  magnets.push({ x: centerX(magnetY), y: magnetY });

  // 9. Windmill — a weighted trapdoor instead of a constantly-spinning
  // blade. Starts perfectly horizontal and rigid (isStatic), fully blocking
  // the passage like a solid beam, and stays that way until the very first
  // marble actually touches it (see race.js's collision handler for the
  // 'windmillGate' branch) — at that instant it's switched to a real
  // dynamic body, so gravity and that marble's weight immediately start
  // tipping it open, same as a real seesaw trapdoor reacting to a foot
  // landing on one end. Nothing re-locks it afterward, so it's a live
  // physics object other marbles can keep nudging for the rest of the race.
  //
  // Pinning its center was tried first with a Matter.Constraint, but a
  // stiffness-1 point constraint on a continuously-rotating body turned out
  // to be genuinely unstable in Matter's solver: body.position stayed
  // exactly at the anchor while the body's actual vertices (its real
  // collision geometry) quietly drifted tens of px away from it over a few
  // seconds, since the constraint's positional correction doesn't keep the
  // two in sync under rotation. That let the beam's real solid shape drift
  // into places it was never meant to reach, wedging marbles against walls
  // it had no business touching. race.js re-pins the center directly every
  // physics step instead (zeroing linear velocity only, angular velocity
  // untouched) — the same "don't trust passive physics for a guarantee,
  // state it directly" approach as the bounce pad and wind vortex above.
  const windmillY = 4059 * S;
  const windmillPivot = { x: centerX(windmillY), y: windmillY };
  const windmillBody = physics.createRectBody(
    windmillPivot.x,
    windmillPivot.y,
    fittedSpinnerLength(windmillY, WINDMILL_LENGTH, 0),
    16,
    {
      isStatic: true,
      label: 'windmillGate',
      density: WINDMILL_GATE_DENSITY,
      frictionAir: WINDMILL_GATE_FRICTION_AIR,
      restitution: WINDMILL_GATE_RESTITUTION,
    }
  );
  windmillBody.plugin = { activated: false, pivot: windmillPivot };
  bodies.push(windmillBody);
  windmillSideLedges(windmillY, fittedSpinnerLength(windmillY, WINDMILL_LENGTH, 0), bodies);
  spinners.push({ body: windmillBody, color: COLORS.windmill, update() {} });

  // 10. (Power bumper arena 2 removed — arena 1 and arena 3 stay, plain open
  // stretch here instead.)

  // 11. (Peg field 3 removed — only one peg field left in this course now,
  // see item 1. Plain open stretch here instead.)

  // 11b. Power bumper arena 3 (extra late-race chaos, extends the course)
  const bumperArena3Y = 4250 * S;
  const bumperArena3LastY = 4380 * S;
  bumper(bumperArena3Y, -0.52, bodies);
  bumper(bumperArena3Y, 0.52, bodies);
  bumper(bumperArena3LastY, 0, bodies);

  // 11c'. (Second slow zone removed.)

  // (Peg field 4, the last deflection field before the run-in, was removed
  // — this is now a plain open stretch straight into the final funnel.)

  // 12. Final funnel into the goal corridor — 5428 must stay in sync with
  // config.js's COURSE_HEIGHT/GOAL_Y (see the comment there). Angle
  // steepened to 0.32 for the same reason as the bottleneck funnel above —
  // a decisive final pull into the goal instead of a slow crawl to center.
  const finalFunnelY = 5428 * S;

  // 11d. Finish: a steep V funnel into a short vertical slot, with one long
  // bar spinning at the slot's mouth — same layout as lazygyu/roulette's
  // 'Wheel of fortune' finish (its funnel/slot/bar numbers are in marble
  // radii, scaled here by MARBLE_RADIUS/0.25 = 32px per unit): slot 0.9 wide
  // (~1.8 marble diameters), 5 long; bar half-length 2 (so 4 long), 0.2
  // thick, turning at -1.2 rad/s, its hub 1.1 left of the slot's left edge
  // and buried in the funnel wall — so what you see is the bar sweeping out
  // of the wall across the slot mouth, lifting and flinging whoever is
  // sitting on it instead of letting the pack just drop through.
  // Everyone eases off a bit on the way in.
  speedZones.push({ yStart: finalFunnelY - 500, yEnd: finalFunnelY - 120 });

  const UNIT = FINISH.unit;
  const slotGap = FINISH.slotWidth * UNIT;
  const funnelAngle = 0.6;
  // The funnel's nominal y is where its planks' CENTRES sit; the inner tips
  // (the actual throat) hang lower by halfLength*sin(angle). Back the nominal
  // y off by that drop so the throat lands at finalFunnelY itself, where
  // GOAL_Y/COURSE_HEIGHT expect it (computed against the planks' real reach
  // at that y, then verified against funnelPair's own returned tip y below).
  // The plank tips are 14px thick and cut square, so each one's lower corner
  // overhangs the nominal tip x by ~7*sin(angle) = 4px toward the slot;
  // spacing the tips 8px wider than the slot cancels that out, leaving the
  // real throat exactly slot-wide with no ledge for a marble to sit on.
  const tipGap = slotGap + 8;
  const outerReach = tubeHalfWidthAt(finalFunnelY) + 60;
  const drop = ((outerReach - tipGap / 2) / (2 * Math.cos(funnelAngle))) * Math.sin(funnelAngle);
  const funnelY = finalFunnelY - drop;
  // funnelPair centres itself on centerX(funnelY), so the slot/bar must use
  // that same x (the tube's centerline drifts ~25px between the two y's).
  const slotX = centerX(funnelY);
  const throatY = funnelPair(funnelY, funnelAngle, tipGap, bodies, 0, funnels);
  // Vertical slot (straight down regardless of the tube's own drift, like the
  // original) from the throat down to the floor's top face.
  const slotBottom = COURSE_HEIGHT - 60 - 75;
  const slotTop = throatY + 2; // starts just under the planks' tips — any higher and it pokes above the plank surface as a ledge
  const slotLen = slotBottom - slotTop;
  [-1, 1].forEach((side) => {
    bodies.push(
      physics.createRectBody(slotX + side * (slotGap / 2 + 7), slotTop + slotLen / 2, 14, slotLen, {
        isStatic: true,
        label: 'wall',
        friction: 0,
        frictionStatic: 0,
      })
    );
  });
  const barHubX = slotX - slotGap / 2 - 1.1 * UNIT;
  // Bar half-length 2.5 units: the hub sits 1.1 left of the slot's left edge
  // and the slot is 1.2 wide, so a reach of 2.5 sweeps clear across the whole
  // mouth (needs >= 2.3). Every marble has to get past the bar to enter.
  // Parked sloping down toward the slot (0.4 rad) until the lead marble is
  // 90px above the throat, then it sweeps up through horizontal at a constant
  // speed and lifts whoever landed on it, like the reference video.
  // Thickness ~0.6 marble diameter, as in the reference. The arms are uneven:
  // long arm 4 units from the hub (the mouth needs >= 2.3 to be fully
  // covered), short arm 2.4 units — so the bar's middle is offset 0.8 unit
  // from the hub (the renderer draws the axis dot at the hub, not the middle).
  const BAR_LONG = 4 * UNIT;
  const BAR_SHORT = 2.4 * UNIT;
  spinners.push(
    new Spinner(barHubX, throatY, BAR_LONG + BAR_SHORT, 0.35 * UNIT, FINISH.barSpeed, COLORS.spinner, true, {
      holdAngle: 0.4,
      holdUntilY: throatY - 90,
      hub: { x: barHubX, y: throatY },
      centerOffset: (BAR_LONG - BAR_SHORT) / 2,
    })
  );

  // Floor — thick enough that a marble carrying a lot of speed after the
  // full drop (or a late bumper fling) can't tunnel straight through a
  // single physics step and fall forever past the bottom of the course.
  const floorY = COURSE_HEIGHT - 60;
  bodies.push(
    physics.createRectBody(centerX(floorY), floorY, tubeHalfWidthAt(floorY) * 2 + 40, 150, {
      isStatic: true,
      label: 'wall',
    })
  );

  bodies.push(...spinners.map((s) => s.body));

  return {
    bodies,
    spinners,
    slowZones,
    magnets,
    windVortices,
    funnels,
    gates,
    speedZones,
    introEndY: intro.joinY,
    spawnCenterX: intro.spawnCenterX,
  };
}

// 크리스마스's course (formerly 네온 사이버 — same layout, reskinned) — a faster, more mechanical/chaotic gauntlet: short
// intro peg field, wind-vortex+bounce-pad combo front-loaded right after
// the funnel, a doubled bumper arena followed by a full spinner gauntlet
// (twice — the second gauntlet now follows an open stretch instead of its
// own bumper arena), a 4-plank zigzag slalom, a deliberate open breather
// stretch, then the late-race hazard cluster (gate/magnet/windmill) straight into
// the final funnel. Every obstacle-to-obstacle gap below reuses a value
// already proven safe
// between those same two obstacle types somewhere in createDarkCourse()
// (only the SEQUENCE differs, not the transition geometry) — see map.js's
// git history / the session that added this for the full gap catalog this
// was derived from. The final funnel must land at exactly 5428*S (same as
// dark), since COURSE_HEIGHT/GOAL_Y in config.js are shared across all
// three themes on purpose (see that file's comment) — every intermediate Y
// below is annotated with its derived value so the arithmetic chain to
// that target is easy to re-verify.
function createChristmasCourse() {
  const bodies = [];
  const spinners = [];
  const slowZones = [];
  const magnets = [];
  const windVortices = [];
  const funnels = [];
  const gates = [];

  tubeChain(-1, bodies);
  tubeChain(1, bodies);

  // 1. Short intro peg field (4 rows vs dark's 7)
  pegField(150 * S, 55 * S, 4, 5, bodies); // last row unscaled = 150+3*55=315

  // 2. Funnel — reuses tested pegField->funnel gap (120). Steeper (0.5 rad)
  // and wider at the throat (34px) than dark's 0.30/20: this theme's square
  // marbles barely move on a 0.3 rad plank (they tumble corner over corner
  // instead of sliding, see SLED_RAMP_LIP_SLOPE), so the pack sat on it for
  // 8s+; steepening alone then jammed them in the 20px throat, where two
  // squares wedge against each other. Measured with 30 marbles, the time
  // for everyone to clear the funnel dropped from ~22s to ~9s. At 0.5 the
  // planks' raised outer ends (~530) still clear the last peg row (441 +
  // peg radius) by over 70px.
  const funnelY = 315 + 120; // 435
  funnelPair(funnelY * S, 0.5, 34, bodies, 0, funnels);

  // 3. Wind vortex + bounce pad, front-loaded. No exact dark pairing for
  // "funnel->vortex" exists, so this uses the funnel->bumperArena gap (200)
  // as a generous conservative stand-in — no solid geometry near the
  // vortex/pad besides the pad's own rectangle, so this is low-risk
  // regardless.
  // VORTEX_SHIFT adds open space between the funnel's exit (~689) and the
  // vortex, whose pull reaches 180px: without it marbles were grabbed the
  // moment they left the funnel. Everything below moves down with it; the
  // breather before the gate row absorbs the difference.
  const VORTEX_SHIFT = 150;
  const vortexY = (funnelY + 200) * S + VORTEX_SHIFT; // 1039
  // Both the vortex and the bounce pad under it (which is centred on
  // vortexX) sit 120px right of the tube's centre here: centred on the
  // tube, the pad 500px further down ended up half buried in the left wall
  // (the tube's centre drifts right in between). At +120 the pad clears
  // that wall by ~34px, ~93% of marbles land on it, and the vortex stays
  // ~100px from the right wall.
  const vortexX = centerX(vortexY) + 120;
  windVortices.push({ x: vortexX, y: vortexY });
  const bouncePadY = vortexY + 500; // 1539 (raw, matches dark's convention)
  bouncePad(bouncePadY, bodies, vortexX);
  const slowZoneStart = bouncePadY + 220; // 1759 (raw)
  // Length shortened from 210*S to 120*S, matching dark's first slow zone
  // (see that comment for why the old length stalled a leader too long).
  const slowZoneEnd = slowZoneStart + 120 * S; // 1927
  slowZones.push({ yStart: slowZoneStart, yEnd: slowZoneEnd });

  // 4. Doubled bumper arena #1 (two arena-1-style triples back to back).
  // Bumper and spinner offsets below (this section and both spinner
  // gauntlets) were placed where marbles actually travel: measured in
  // headless races, one obstacle at a time top-down, each moved to the
  // position that made the most marbles touch it. The old symmetric layout
  // (bumpers at ±0.52/0, spinners alternating ±0.22) let 22% of marbles
  // miss every bumper — the pack runs down the right side through the
  // first rows, then drifts left — now 2%. Every bumper keeps >=30px to the
  // wall face and paired bumpers leave a ~95px gap between them.
  const bumperA1 = slowZoneEnd + 200 * S; // 2207
  const bumperA2 = bumperA1 + 120 * S; // 2375
  const bumperA3 = bumperA2 + 120 * S; // 2543
  const bumperA4 = bumperA3 + 120 * S; // 2711
  bumper(bumperA1, -0.2, bodies);
  bumper(bumperA1, 0.5, bodies);
  bumper(bumperA2, 0.5, bodies);
  bumper(bumperA3, -0.5, bodies);
  bumper(bumperA3, 0.1, bodies);
  bumper(bumperA4, -0.6, bodies);

  // 5. Spinner gauntlet #1
  const spinner1Y = bumperA4 + 160 * S; // 2935
  [
    { y: spinner1Y, offsetRatio: -0.3, speed: SPINNER_SPEED },
    { y: spinner1Y + 140 * S, offsetRatio: 0.1, speed: -SPINNER_SPEED },
    { y: spinner1Y + 280 * S, offsetRatio: -0.3, speed: SPINNER_SPEED },
  ].forEach(({ y, offsetRatio, speed }) => {
    const length = fittedSpinnerLength(y, SPINNER_LENGTH, offsetRatio);
    spinners.push(new Spinner(centerX(y) + offsetRatio * tubeHalfWidthAt(y), y, length, 14, speed, COLORS.spinner));
  });
  const gauntlet1LastY = spinner1Y + 280 * S; // 3327

  // 6. (Doubled bumper arena #2 removed — arena #1 stays. bumperC1..C4 are
  // kept as pure Y markers so spinner gauntlet #2 below stays at exactly
  // the same position.)
  const bumperC1 = gauntlet1LastY + 200 * S; // 3607
  const bumperC2 = bumperC1 + 120 * S; // 3775
  const bumperC3 = bumperC2 + 120 * S; // 3943
  const bumperC4 = bumperC3 + 120 * S; // 4111

  // 6b. Chimney funnel — fills the empty stretch between the two spinner
  // gauntlets. Reuses the spinner->bumperArena gap (200*S) as its entry, so
  // the planks' raised outer ends (~3390) stay clear of the last spinner's
  // sweep (~3350). Steeper than the other funnels (0.5 vs 0.3 rad): square
  // marbles barely move on a 0.3 rad plank and the queue there took several
  // seconds to drain. The chimney's exit (~3670) leaves well over 300px
  // before gauntlet #2's first spinner sweep starts (~4015).
  const chimney = chimneyFunnel(gauntlet1LastY + 200 * S, 0.5, bodies, funnels); // 3607
  const chimneys = [chimney.decor];
  const quietZones = [chimney.quietZone];
  const speedZones = [chimney.speedZone];

  // 6c. Rotating star — right under the chimney exit (x≈439), at the
  // course's midpoint, centred in the tube so marbles dropping out of the
  // chimney land on its upper points and get flung. Radius 130, with 150px
  // of open space above (from the chimney exit, ~3834) and ~175px below
  // (to gauntlet #2's first spinner sweep, ~4420) — STAR_SHIFT below
  // pushes everything from gauntlet #2 down through the sled run to make
  // that room. Centred, it keeps ~45px from either wall at its closest.
  // The notches between points are concave, but a marble sitting in one
  // gets turned under and dropped within a rotation.
  const STAR_RADIUS = 130;
  const starY = chimney.decor.bottomY + 150 + STAR_RADIUS; // 4114
  spinners.push(
    new StarSpinner(centerX(starY), starY, STAR_RADIUS, 0.9, COLORS.magnet)
  );
  // Gentler hits: a marble falling from the chimney at full speed into the
  // notch between two points could get pushed through the seam between the
  // star's pieces (Matter resolves each convex piece on its own). Capping
  // speed around the star keeps hits soft; race.js's rescueFromStars is the
  // backstop for any that still get in.
  speedZones.push({ yStart: starY - STAR_RADIUS - 60, yEnd: starY + STAR_RADIUS + 20, maxSpeed: 7 });
  const STAR_SHIFT = 189;

  // 7. Spinner gauntlet #2
  const spinner2Y = bumperC4 + 160 * S + STAR_SHIFT; // 4524
  [
    { y: spinner2Y, offsetRatio: 0, speed: SPINNER_SPEED },
    { y: spinner2Y + 140 * S, offsetRatio: 0.1, speed: -SPINNER_SPEED },
    { y: spinner2Y + 280 * S, offsetRatio: 0, speed: SPINNER_SPEED },
  ].forEach(({ y, offsetRatio, speed }) => {
    const length = fittedSpinnerLength(y, SPINNER_LENGTH, offsetRatio);
    spinners.push(new Spinner(centerX(y) + offsetRatio * tubeHalfWidthAt(y), y, length, 14, speed, COLORS.spinner));
  });
  const gauntlet2LastY = spinner2Y + 280 * S; // 4916

  // 7b. Zigzag slalom — 4 planks, reusing dark's exact angle (0.22) and
  // 110*S internal spacing (both already tested there). Placed right at the
  // front of the open breather stretch below (entry gap reuses the
  // funnel->bumperArena(200) value), which still leaves the gate row over
  // 1300px of genuinely obstacle-free track clear after it. Only the first
  // plank keeps the old outward tilt (see slalomPlank's comment) — the rest
  // tilt inward so marbles weave toward the center.
  const slalomY = gauntlet2LastY + 200 * S; // 5196
  slalomPlank(slalomY, 0.22, 1, bodies, true);
  slalomPlank(slalomY + 110 * S, 0.22, -1, bodies);
  slalomPlank(slalomY + 220 * S, 0.22, 1, bodies);
  slalomPlank(slalomY + 330 * S, 0.22, -1, bodies);

  // 8. Open breather stretch — no obstacles, just the existing tubeChain
  // walls (already proven safe across the whole COURSE_HEIGHT range
  // regardless of what's inside it), so zero wall-trap risk. Deliberate
  // pacing beat after two dense bumper+spinner blocks (and now the slalom
  // above); length (2000.2 + the 126 the shortened slow zone above no
  // longer eats up) is exactly whatever's needed so the hazard cluster
  // lands the final funnel on the required 5428*S.
  // Fixed rather than derived from gauntlet2LastY: STAR_SHIFT and
  // VORTEX_SHIFT (339 together) ate into this breather, and the windmill
  // door's removal freed space further down, so the gate row and magnet
  // moved down by 200 instead.
  const gateY = 6903.2;

  // 8b. Sled run — two ice ramps in the breather stretch: left wall down to
  // just past centre, then right wall back, with a 130px drop between the
  // first lip and the top of the second ramp for the jump. The second ramp's
  // lip (~6616) leaves ~290px before the gate row.
  const sledTopY = slalomY + 330 * S + 220 * S; // 5966
  const sledA = sledRamp(sledTopY, -1, bodies);
  const sledB = sledRamp(sledTopY + SLED_RAMP_DROP + 130, 1, bodies);
  const sledRamps = [sledA.decor, sledB.decor];
  quietZones.push(sledA.quietZone, sledB.quietZone);

  // 9. Gate row
  gateRow(gateY, bodies, gates);

  // 10. Magnet — reuses gate->magnet gap (164)
  const magnetY = gateY + 164 * S; // 7132.8
  magnets.push({ x: centerX(magnetY), y: magnetY });

  // 11. (Windmill trapdoor removed.)

  // 12. (Short outro peg field removed — plain open stretch straight into
  // the final funnel instead.)

  // 13. Final funnel — MUST land at exactly 5428*S = 7599.2. Same total gap
  // the outro peg field used to fill (120*S in + its own 90*S span + 80*S
  // out = 406), now just one open span. Gentler than dark's 0.32 (0.25),
  // and the funnel assist below keeps square marbles moving on it. Throat
  // 22px: at 34 the pack shot straight through (~0.9s funnel-to-goal); at 22
  // it's ~1.3s with some marbles held up to ~6s; at 18 waits reached 10s.
  const finalFunnelY = 5428 * S; // 7599.2
  funnelPair(finalFunnelY, 0.25, 22, bodies, 0, funnels);
  // Square marbles barely slide on anything under ~0.4 rad, so on these
  // gentle planks a lone straggler would crawl for seconds. race.js nudges
  // marbles sideways toward the throat while they're on an `assist` funnel.
  funnels[funnels.length - 1].assist = true;

  const floorY = COURSE_HEIGHT - 60;
  bodies.push(
    physics.createRectBody(centerX(floorY), floorY, tubeHalfWidthAt(floorY) * 2 + 40, 150, {
      isStatic: true,
      label: 'wall',
    })
  );

  bodies.push(...spinners.map((s) => s.body));

  return {
    bodies,
    spinners,
    slowZones,
    magnets,
    windVortices,
    funnels,
    gates,
    quietZones,
    speedZones,
    decor: { chimneys, sledRamps },
  };
}

// 파스텔 캔디's course — a softer, bouncier candy course: one peg field (8
// rows) up front, more bumper arenas (3 vs dark's 2), a gentler slalom (4
// planks at 0.18 rad vs dark's 0.22), gate +
// magnet for variety, but no wind-vortex/bounce-pad combo, no windmill
// trapdoor, and no spinner gauntlet — the mechanical/fast obstacles all
// live in the christmas course instead, keeping this one's identity as "many
// gentle bounces, nothing sharp or narrow". Same gap-reuse discipline as
// createChristmasCourse(); see that function's comment for the rationale.
function createPastelCourse() {
  const bodies = [];
  const spinners = [];
  const slowZones = [];
  const magnets = [];
  const windVortices = [];
  const funnels = [];
  const gates = [];

  tubeChain(-1, bodies);
  tubeChain(1, bodies);

  // 1. Peg field 1 — 8 rows (vs dark's 7)
  pegField(150 * S, 55 * S, 8, 5, bodies); // last unscaled = 150+7*55=535

  // 2. Funnel — slightly gentler innerGap (24 vs dark's 20, MORE generous).
  // Reuses pegField->funnel gap (120). Angle steepened to 0.28 — a touch
  // gentler than dark/christmas's 0.30 to keep pastel's softer identity, but
  // still enough of a pull that marbles don't just crawl to center (see
  // dark's bottleneck funnel comment for why the old 0.15 was too shallow).
  const funnelYUnscaled = 535 + 120; // 655
  funnelPair(funnelYUnscaled * S, 0.28, 34, bodies, 0, funnels);

  // 3. Bumper arena 1 — reuses funnel->bumperArena(200), internal(120)
  const bumperA1 = (funnelYUnscaled + 200) * S; // 1197
  const bumperA2 = bumperA1 + 120 * S; // 1365
  bumper(bumperA1, -0.52, bodies);
  bumper(bumperA1, 0.52, bodies);
  bumper(bumperA2, 0, bodies);

  // 4. (Peg field 2 removed — only one peg field left in this course now,
  // see item 1. pegField2Y/LastY are kept as pure Y markers so every
  // section below stays at exactly the same position.)
  const pegField2Y = bumperA2 + 120 * S; // 1533
  const pegField2LastY = pegField2Y + 7 * 45 * S; // 1974

  // 5. Bumper arena 2 — reuses pegField->bumperArena(125), internal(130)
  const bumperB1 = pegField2LastY + 125 * S; // 2149
  const bumperB2 = bumperB1 + 130 * S; // 2331
  bumper(bumperB1, -0.52, bodies);
  bumper(bumperB1, 0.52, bodies);
  bumper(bumperB2, 0, bodies);

  // 6. (Peg field 3 removed — same reasoning as peg field 2 above.)
  const pegField3Y = bumperB2 + 120 * S; // 2499
  const pegField3LastY = pegField3Y + 5 * 55 * S; // 2884

  // 7. Gate row — reuses pegField->gate(375)
  const gateY = pegField3LastY + 375 * S; // 3409
  gateRow(gateY, bodies, gates);

  // 7b. Magnet — non-solid, safe anywhere; reuses gate->magnet(164) for
  // pacing consistency only.
  const magnetY = gateY + 164 * S; // 3638.6
  magnets.push({ x: centerX(magnetY), y: magnetY });

  // 7c. Slow zone — also non-solid (pure Y-range velocity clamp, no body),
  // placed in the open stretch after where peg field 3 used to be.
  slowZones.push({ yStart: pegField3LastY + 100 * S, yEnd: pegField3LastY + 200 * S });

  // 8. Slalom — same 4-plank count as dark now, but GENTLER (0.18 vs 0.22
  // angle), same 110*S internal spacing as dark. No tested "gate->slalom"
  // pairing exists in dark, so this uses a raw +300px gap (NOT ×S — larger
  // than any tested "into a new solid obstacle" gap except pegField->gate
  // itself, so it errs safe). This raw (non-×S) addition is required for
  // the final-funnel arithmetic below to land correctly.
  const slalomStart = gateY + 300; // 3709
  slalomPlank(slalomStart, 0.18, 1, bodies, true);
  slalomPlank(slalomStart + 110 * S, 0.18, -1, bodies);
  slalomPlank(slalomStart + 220 * S, 0.18, 1, bodies);
  slalomPlank(slalomStart + 330 * S, 0.18, -1, bodies);
  const slalomLastY = slalomStart + 330 * S; // 4171

  // 9. (Peg field 4 removed — same reasoning as peg field 2 above.)
  const pegField4Y = slalomLastY + 60 * S; // 4255
  const pegField4LastY = pegField4Y + 4 * 55 * S; // 4563

  // 10. (Bumper arena 3 removed — arenas 1, 2 and 4 stay. bumperC1/C2 are
  // kept as pure Y markers so peg field 5 below stays at exactly the same
  // position.)
  const bumperC1 = pegField4LastY + 125 * S; // 4738
  const bumperC2 = bumperC1 + 130 * S; // 4920

  // 11. (Peg field 5 removed — same reasoning as peg field 2 above.)
  const pegField5Y = bumperC2 + 120 * S; // 5088
  const pegField5LastY = pegField5Y + 7 * 55 * S; // 5627

  // 12. Bumper arena 4 (3 total vs dark's 2, since arena 3 above was
  // removed) — reuses
  // pegField->bumperArena(125), internal(120)
  const bumperD1 = pegField5LastY + 125 * S; // 5802
  const bumperD2 = bumperD1 + 120 * S; // 5970
  bumper(bumperD1, -0.52, bodies);
  bumper(bumperD1, 0.52, bodies);
  bumper(bumperD2, 0, bodies);

  // 13. (Peg field 6, the short outro, was removed — plain open stretch
  // straight into the final funnel instead.)

  // 14. Final funnel — MUST land at exactly 5428*S = 7599.2. Same total gap
  // peg field 6 used to fill (120*S in + its own 90*S span + 1335.2 out =
  // 1629.2), now just one open span — still a generous glide fitting
  // pastel's softer pacing. Angle steepened to 0.28, matching the intro
  // funnel above.
  const finalFunnelY = bumperD2 + 1629.2; // 7599.2 === 5428 * S
  // Round blob marbles (this theme's shape) can lock into an arch across a
  // 20px throat, so it's a little wider, with the same gentle push toward
  // the exit the christmas course's final funnel uses.
  funnelPair(finalFunnelY, 0.28, 28, bodies, 0, funnels);
  funnels[funnels.length - 1].assist = true;

  const floorY = COURSE_HEIGHT - 60;
  bodies.push(
    physics.createRectBody(centerX(floorY), floorY, tubeHalfWidthAt(floorY) * 2 + 40, 150, {
      isStatic: true,
      label: 'wall',
    })
  );

  bodies.push(...spinners.map((s) => s.body)); // stays empty — fine, race.js handles an empty spinners array / missing windmillGate safely

  return { bodies, spinners, slowZones, magnets, windVortices, funnels, gates };
}
