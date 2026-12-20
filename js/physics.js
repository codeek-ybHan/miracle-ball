import { GRAVITY_Y } from './config.js';

let engine = null;
let world = null;

export function initPhysics(gravityY = GRAVITY_Y) {
  engine = Matter.Engine.create();
  engine.enableSleeping = false;
  world = engine.world;
  world.gravity.y = gravityY;
  return engine;
}

export function step(deltaMs) {
  Matter.Engine.update(engine, deltaMs);
}

export function createCircleBody(x, y, radius, options = {}) {
  return Matter.Bodies.circle(x, y, radius, options);
}

export function createRectBody(x, y, w, h, options = {}) {
  return Matter.Bodies.rectangle(x, y, w, h, options);
}

// shape: 'circle' | 'square' | 'hexagon'. A regular polygon's circumradius
// (Matter.Bodies.polygon's `radius` param) equals `radius` exactly, and a
// regular polygon inscribed in a circle of that radius never extends beyond
// it in any direction — so every existing clearance computed for a radius-R
// circular marble (spawn margin, WALL_PUSH_MARGIN, every obstacle gap in
// map.js) remains a valid, slightly-conservative bound for square/hexagon
// marbles of the same radius too. Deliberately no concave shape (star,
// etc.) — that needs Matter.Bodies.fromVertices + the poly-decomp library
// for concave decomposition (not loaded in index.html), and concave
// notches are exactly the geometry class that caused this session's
// funnel-wedge and tube-wall-joint traps.
export function createMarbleBody(shape, x, y, radius, options = {}) {
  if (shape === 'square') return Matter.Bodies.polygon(x, y, 4, radius, options);
  if (shape === 'hexagon') return Matter.Bodies.polygon(x, y, 6, radius, options);
  return Matter.Bodies.circle(x, y, radius, options);
}

export function addBody(body) {
  Matter.World.add(world, body);
}

export function addBodies(bodies) {
  Matter.World.add(world, bodies);
}

export function removeBody(body) {
  Matter.World.remove(world, body);
}

export function setBodyStatic(body, isStatic) {
  Matter.Body.setStatic(body, isStatic);
}

export function setBodyAngularVelocity(body, value) {
  Matter.Body.setAngularVelocity(body, value);
}

// updateVelocity makes Matter treat the move as real motion (a static body
// moved this way pushes marbles with an actual relative velocity instead of
// just teleporting into them and relying on overlap correction).
export function setBodyAngle(body, angle, updateVelocity = false) {
  Matter.Body.setAngle(body, angle, updateVelocity);
}

// Which of `bodies` contain `point` (e.g. a marble's centre inside a solid).
export function bodiesAtPoint(bodies, point) {
  return Matter.Query.point(bodies, point);
}

export function setBodyVelocity(body, velocity) {
  Matter.Body.setVelocity(body, velocity);
}

// Matter recomputes each colliding pair's restitution fresh every physics
// step (as Math.max of the two bodies' current .restitution), so toggling
// this on a body before physics.step() actually takes effect that same
// step — unlike a one-off velocity kick in a collision handler, which can
// still get partly overridden by the resolver's own restitution impulse
// afterward. See config.js's FUNNEL_RESTITUTION for why this is needed.
export function setBodyRestitution(body, value) {
  body.restitution = value;
}

export function setBodyPosition(body, position, updateVelocity = false) {
  Matter.Body.setPosition(body, position, updateVelocity);
}

export function applyForceToBody(body, force) {
  Matter.Body.applyForce(body, body.position, force);
}

export function applyTorqueToBody(body, torque) {
  body.torque += torque;
}

export function onCollisionStart(callback) {
  Matter.Events.on(engine, 'collisionStart', (event) => callback(event.pairs));
}
