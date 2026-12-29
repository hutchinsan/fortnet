
// ---------------- Physics ----------------
// Runs only in fixed FIXED-second steps. The body is an AABB (half width RADIUS),
// resolved one axis at a time so it slides along whatever it hits.
const FIXED = 1 / 60, GRAVITY = 26, JUMP = 9.2;
const RADIUS = .3, STEP = .6, RAMP_STEP = .8, SLAB = .5, SNAP = .45, EPS = .001;
const COYOTE = .12, JUMP_BUFFER = .12;
const STAND = 1.85, DUCK = 1.3;
const bodyHeight = a => low(a) ? DUCK : STAND;
const inside = (c, x, z) => x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1;
/** Top of a collider at its closest point to (x, z). */
const topAt = (c, x, z) => sloped(c) ? surfY(c, clamp(x, c.x0, c.x1), clamp(z, c.z0, c.z1)) : c.y1;
/** Does a body with feet at (x, y, z) and height h overlap collider c? */
function hits(c, x, y, z, h) {
  if (x + RADIUS <= c.x0 + EPS || x - RADIUS >= c.x1 - EPS || z + RADIUS <= c.z0 + EPS || z - RADIUS >= c.z1 - EPS) return false;
  const top = topAt(c, x, z);
  return top > y + EPS && (sloped(c) ? top - SLAB : c.y0) < y + h - EPS;
}
/** Overlap that counts as being stuck: walkable slopes under the feet do not. */
const stuckIn = (c, x, y, z, h) => hits(c, x, y, z, h) && !(sloped(c) && topAt(c, x, z) - y <= RAMP_STEP);
const isStuck = (x, y, z, h) => [...nearby(x, z, RADIUS)].some(c => stuckIn(c, x, y, z, h));
const isFree = (x, y, z, h) => y >= groundAt(x, z) - .05 && !isStuck(x, y, z, h);
/** Highest surface at or just above height y under a point. */
function floorBelow(x, y, z) {
  let floor = groundAt(x, z);
  for (const c of nearby(x, z)) if (inside(c, x, z)) { const t = topAt(c, x, z); if (t <= y + .5) floor = Math.max(floor, t); }
  return floor;
}
/** Push a body out of geometry it is inside (new build, edit, spawn). False if there is no way out. */
function depenetrate(a) {
  const p = a.pos, H = bodyHeight(a);
  const stuck = [...nearby(p.x, p.z, RADIUS)].filter(c => stuckIn(c, p.x, p.y, p.z, H));
  if (!stuck.length) return true;
  const xs = [p.x], ys = [p.y], zs = [p.z];
  for (const c of stuck) {
    xs.push(c.x0 - RADIUS, c.x1 + RADIUS); zs.push(c.z0 - RADIUS, c.z1 + RADIUS);
    const top = topAt(c, p.x, p.z);
    if (top - p.y <= WALL_H + .2) ys.push(top);
  }
  let best = null, cost = Infinity;
  for (const x of new Set(xs)) for (const y of new Set(ys)) for (const z of new Set(zs)) {
    const d = Math.abs(x - p.x) + Math.abs(y - p.y) + Math.abs(z - p.z);
    if (d < cost && isFree(x, y, z, H)) { best = [x, y, z]; cost = d; }
  }
  if (!best) return false;
  p.set(...best); a.vel.set(0, 0, 0);
  return true;
}
/** Move along x or z, stepping up small ledges and stopping at anything taller. */
function moveAxis(a, axis, d, H) {
  if (!d) return;
  const p = a.pos, prev = p[axis];
  p[axis] += d;
  for (const c of nearby(p.x, p.z, RADIUS)) {
    if (!hits(c, p.x, p.y, p.z, H)) continue;
    const top = topAt(c, p.x, p.z), rise = top - p.y;
    if (sloped(c)) { if (rise <= RAMP_STEP) continue; }          // the vertical pass lifts us
    else if (rise <= (a.grounded ? STEP : .25) &&
             ![...nearby(p.x, p.z, RADIUS)].some(o => hits(o, p.x, top, p.z, H) && topAt(o, p.x, p.z) - top > STEP)) {
      p.y = top; continue;                                       // step up: curbs, stairs, sills
    }
    const now = p[axis];
    p[axis] = prev;
    const already = hits(c, p.x, p.y, p.z, H);                   // depenetrate() handles those
    p[axis] = now;
    if (already) continue;
    const lo = c[axis + '0'] - RADIUS, hi = c[axis + '1'] + RADIUS;
    p[axis] = d > 0 && prev <= lo + .01 ? lo : d < 0 && prev >= hi - .01 ? hi : prev;
    a.vel[axis] = 0;
  }
}
/** Gravity, landing on the highest surface under the feet, and head bumps. */
function moveY(a, dt, H) {
  const p = a.pos, oldY = p.y, wasGrounded = a.grounded;
  a.vel.y = Math.max(-55, a.vel.y - GRAVITY * dt);
  p.y += a.vel.y * dt;
  let floor = groundAt(p.x, p.z);
  for (const c of nearby(p.x, p.z, RADIUS)) {
    if (p.x + RADIUS <= c.x0 + EPS || p.x - RADIUS >= c.x1 - EPS || p.z + RADIUS <= c.z0 + EPS || p.z - RADIUS >= c.z1 - EPS) continue;
    const top = topAt(c, p.x, p.z);
    if (top <= oldY + (sloped(c) ? RAMP_STEP : .02)) {
      if (!sloped(c) || inside(c, p.x, p.z)) floor = Math.max(floor, top);
    } else if (a.vel.y > 0) {
      const under = sloped(c) ? top - SLAB : c.y0;
      if (oldY + H <= under + .05 && p.y + H > under) { p.y = under - H; a.vel.y = 0; }
    }
  }
  // Land, or stay glued to the ground while walking downhill
  if (a.vel.y <= 0 && (p.y <= floor || (wasGrounded && p.y - floor < SNAP))) {
    p.y = floor; a.vel.y = 0; a.grounded = true;
  } else {
    if (p.y < floor) p.y = floor;                                // jumping up a slope
    a.grounded = false;
  }
}
/** Move an actor with gravity, collision, ledge mantling and fall damage. */
function physics(a, dt) {
  const p = a.pos;
  if (a.mantle) {                                          // scripted pull-up over a ledge
    const m = a.mantle; m.t += dt / .35;
    const k = Math.min(1, m.t);
    p.lerpVectors(m.from, m.to, k * k);
    p.y = lerp(m.from.y, m.to.y, Math.min(1, k * 1.7));
    a.vel.set(0, 0, 0); a.fallV = 0; a.air = 0;
    if (m.t >= 1) { a.mantle = null; a.grounded = true; }
    return;
  }
  // No standing up into a ceiling
  if (!low(a) && isStuck(p.x, p.y, p.z, STAND) && !isStuck(p.x, p.y, p.z, DUCK)) a.crouch = true;
  depenetrate(a);
  const H = bodyHeight(a), wasGrounded = a.grounded, impact = a.vel.y - GRAVITY * dt;
  moveAxis(a, 'x', a.vel.x * dt, H);
  moveAxis(a, 'z', a.vel.z * dt, H);
  moveY(a, dt, H);
  p.x = clamp(p.x, -HALF + 3, HALF - 3); p.z = clamp(p.z, -HALF + 3, HALF - 3);
  if (!a.grounded) { a.air += dt; a.fallV = Math.min(a.fallV, a.vel.y); return; }
  const fall = Math.min(a.fallV, impact);
  a.fallV = 0; a.air = 0;
  if (!wasGrounded && fall < -6) {
    a.land = Math.min(1, -fall / 22);
    sfx('step', a.isPlayer ? null : a.pos);
    if (fall < -23) damage(a, Math.round((-fall - 23) * 4), null, 'fall');
  }
}
/** Grab a ledge in front of the actor if it is within reach and has head room. */
function tryMantle(a, dx, dz) {
  const x = a.pos.x + dx * .9, z = a.pos.z + dz * .9;
  let top = -Infinity;
  for (const c of nearby(x, z))
    if (!sloped(c) && c.kind !== 'tree' && inside(c, x, z) && c.y1 <= a.pos.y + 2.4) top = Math.max(top, c.y1);
  if (top < a.pos.y + .8) return false;
  const tx = a.pos.x + dx * 1.2, tz = a.pos.z + dz * 1.2;
  // Room to pull straight up, and room to end up on the far side
  if (!isFree(a.pos.x, top, a.pos.z, DUCK) || !isFree(tx, top, tz, DUCK)) return false;
  a.mantle = { t:0, from:a.pos.clone(), to:V(tx, top, tz) };
  return true;
}

