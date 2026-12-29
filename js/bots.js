// ============================================================================
// BOTS
// ============================================================================
function canSee(a, b) {
  const o = V(a.pos.x, a.pos.y + 1.7, a.pos.z);
  const d = V(b.pos.x, b.pos.y + 1.2, b.pos.z).sub(o);
  const len = d.length();
  return !raycast(o, d.divideScalar(len), len, a, false).solid;
}
function botHurt(b, from) {
  const ai = b.ai;
  if (!ai) return;
  ai.target = from; ai.lastSeen = time; ai.react = Math.min(ai.react, .25);
  if (time > ai.wallAt && Math.random() < .3) {
    ai.wallAt = time + rand(4, 7);
    const yaw = Math.atan2(b.pos.x - from.pos.x, b.pos.z - from.pos.z);
    placeBuild(b, planBuild(b, 'wall', yaw, 0));
  }
}
function newWander(b) {
  // Roam the whole island at first, then head inside the next safe circle
  const early = storm.i === 0 && !storm.shrinking;
  const n = early ? { x:b.pos.x, z:b.pos.z, r:110 } : storm.next, a = rand(0, 7), r = Math.sqrt(Math.random()) * Math.max(3, n.r * .75);
  b.ai.goal.set(clamp(n.x + Math.cos(a) * r, -340, 340), 0, clamp(n.z + Math.sin(a) * r, -340, 340));
}
function botThink(b) {
  const ai = b.ai;
  let best = null, bd = 38;
  if (matchTime > 15) for (const o of actors) {
    if (o === b || !o.alive) continue;
    const d = b.pos.distanceTo(o.pos);
    if (d >= bd) continue;
    // Field of view: notice what's ahead, or anything very close
    const facing = Math.abs(angDiff(Math.atan2(b.pos.x - o.pos.x, b.pos.z - o.pos.z), b.yaw)) < 1.4;
    if ((facing || d < 14 || o === ai.target) && canSee(b, o)) { best = o; bd = d; }
  }
  if (best) {
    if (ai.target !== best) ai.react = rand(.6, 1.2);
    ai.target = best; ai.lastSeen = time; ai.visible = true;
    // Switch to a sensible weapon for the range
    const s = bd < 9 ? 2 : bd < 22 ? 3 : 1;
    if (b.slot !== s && !b.reloading) setSlot(b, s);
  } else {
    ai.visible = false;
    if (ai.target && (!ai.target.alive || time - ai.lastSeen > 4)) ai.target = null;
  }
  if (time > ai.strafeAt) { ai.strafe = [-1, 0, 1][Math.random() * 3 | 0]; ai.strafeAt = time + rand(.5, 1.6); }
  if (Math.hypot(b.pos.x - ai.goal.x, b.pos.z - ai.goal.z) < 4 || Math.random() < .015) newWander(b);
}
/** Turn the wanted direction until the way ahead is walkable. */
function steer(b, mx, mz) {
  const side = b.ai.strafe || 1, p = b.pos;
  for (const turn of [0, .8, -.8, 1.6, -1.6]) {
    const s = Math.sin(turn * side), c = Math.cos(turn * side), x = mx * c - mz * s, z = mx * s + mz * c;
    const len = Math.hypot(x, z) || 1, ax = p.x + x / len * 1.2, az = p.z + z / len * 1.2;
    const blocked = [...nearby(ax, az, RADIUS)].some(o => hits(o, ax, p.y, az, STAND) && topAt(o, ax, az) - p.y > RAMP_STEP);
    if (!blocked && groundAt(ax, az) > -.5) return [x, z];
  }
  return [mx, mz];
}
function updateBot(b, dt) {
  const ai = b.ai;
  if ((ai.think -= dt) <= 0) { ai.think = rand(.2, .35); botThink(b); }
  const t = ai.target?.alive ? ai.target : null;
  const outside = Math.hypot(b.pos.x - storm.x, b.pos.z - storm.z) > storm.r - 4;
  let mx = 0, mz = 0, speed = 4.6, faceYaw;

  if (t) {
    const dx = t.pos.x - b.pos.x, dz = t.pos.z - b.pos.z, d = Math.hypot(dx, dz) || 1;
    faceYaw = Math.atan2(-dx, -dz);
    const want = b.slot === 2 ? 5 : 18;
    const push = !ai.visible || d > want + 4 ? 1 : d < want - 4 ? -.7 : 0;
    mx = dx/d * push - dz/d * ai.strafe * .8;
    mz = dz/d * push + dx/d * ai.strafe * .8;
    b.pitch = Math.atan2(t.pos.y - b.pos.y, d);
  }
  if (!t || outside) {
    const gx = ai.goal.x - b.pos.x, gz = ai.goal.z - b.pos.z, d = Math.hypot(gx, gz) || 1;
    mx = gx/d; mz = gz/d; speed = outside ? 7 : 4.2;
    if (!t) { faceYaw = Math.atan2(-mx, -mz); b.pitch = 0; }
  }
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  if (len > .1) [mx, mz] = steer(b, mx, mz);
  b.vel.x = mx * speed; b.vel.z = mz * speed;
  b.crouch = false;
  b.yaw += angDiff(faceYaw, b.yaw) * Math.min(1, dt * 7);

  // Stuck: hop, then pick another way around
  if ((ai.check -= dt) <= 0) {
    if (len > .5 && Math.hypot(b.pos.x - ai.prev.x, b.pos.z - ai.prev.z) < 1) {
      if (b.grounded && !tryMantle(b, mx/len, mz/len)) b.vel.y = JUMP;
      ai.goal.set(b.pos.x + rand(-20, 20), 0, b.pos.z + rand(-20, 20));
      ai.strafe = -ai.strafe || 1;
    }
    ai.prev.copy(b.pos); ai.check = 1;
  }
  physics(b, dt);
  updateGun(b, dt);

  if (t && ai.visible && (ai.react -= dt) <= 0) {
    const d = b.pos.distanceTo(t.pos);
    if (d < WEAPONS[gunIndex(b)].far * .8) {
      // Short bursts with pauses, weaker than the player so fights are fair
      if (time > ai.pauseAt) { ai.pauseAt = time + rand(1.2, 2.2); ai.holdUntil = time + rand(.35, .8); }
      if (time > ai.holdUntil) {
        const aim = V(t.pos.x, t.pos.y + (low(t) ? .8 : 1.15), t.pos.z);
        // Bots chip each other slower so the lobby doesn't empty in seconds
        fire(b, aim, (.018 + (Math.hypot(t.vel.x, t.vel.z) > 3 ? .015 : 0)) / skill, (t.isPlayer ? .4 * skill : .2));
      }
    }
  }
}

