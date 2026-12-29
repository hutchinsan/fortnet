// ---------------- Animation ----------------
const tmpT = V();
/** Procedural walk, run, crouch, slide, jump, mantle, aim and death poses. */
function animate(a, dt) {
  const m = a.model, speed = Math.hypot(a.vel.x, a.vel.z);
  m.root.position.copy(a.view || a.pos);
  m.root.rotation.y += angDiff(a.yaw, m.root.rotation.y) * Math.min(1, dt * 18);
  // Legs turn toward the movement direction; walking backwards reverses the cycle
  let twist = 0, dirSign = 1;
  if (speed > .5) {
    twist = angDiff(Math.atan2(-a.vel.x, -a.vel.z), a.yaw);
    if (Math.abs(twist) > 1.75) { twist = angDiff(twist + Math.PI, 0); dirSign = -1; }
  }
  if (a.grounded && speed > .5 && a.slide <= 0) {
    a.walk += dirSign * dt * (4 + speed * .85);
    a.stepDist += speed * dt;
    if (a.stepDist > 2.4) { a.stepDist = 0; if (!a.crouch) sfx('step', a.isPlayer ? null : a.pos); }
  }
  a.land = Math.max(0, a.land - dt * 3.5);
  const run = clamp((speed - 5) / 4, 0, 1), amp = clamp(speed / 6, 0, 1), s = Math.sin(a.walk), c = Math.cos(a.walk);
  let thighL, thighR, kneeL, kneeR, hipY = .98, lean = 0, twistT = twist * .8;
  if (a.slide > 0) { thighL = 1.45; thighR = 1.0; kneeL = -.15; kneeR = -1.4; hipY = .42; lean = -.55; }
  else if (a.mantle) { thighL = 1.2; thighR = .2; kneeL = -1.6; kneeR = -.6; lean = .4; }
  else if (!a.grounded && a.air > .08) { thighL = .75; thighR = -.15; kneeL = -1.2; kneeR = -.55; lean = .08; }
  else {
    const swing = (.55 + run * .4) * amp, bend = (.9 + run * .9) * amp;
    thighL = s * swing;       thighR = -s * swing;
    kneeL = -.06 - Math.max(0, c) * bend;  kneeR = -.06 - Math.max(0, -c) * bend;
    hipY += Math.abs(c) * amp * (.03 + run * .05) - amp * .04;
    lean = amp * (.06 + run * .2) * dirSign;
    if (a.crouch) { thighL = thighL * .7 + 1.05; thighR = thighR * .7 + .75; kneeL = kneeL * .6 - 1.65; kneeR = kneeR * .6 - 1.55; hipY -= .36; lean += .25; }
  }
  hipY -= a.land * .22; thighL += a.land * .5; thighR += a.land * .5; kneeL -= a.land; kneeR -= a.land;
  const set = (o, k, v, r = 16) => o.rotation[k] = damp(o.rotation[k], v, r, dt);
  // Feet stay roughly level with the ground, with a little heel-toe roll
  const roll = a.grounded && a.slide <= 0 ? amp * .35 : 0;
  set(m.legL.foot, 'x', clamp(-(thighL + kneeL) + c * roll, -.7, .8), 22); set(m.legR.foot, 'x', clamp(-(thighR + kneeR) - c * roll, -.7, .8), 22);
  // Lean into strafes
  set(m.body, 'z', a.grounded ? clamp(Math.sin(angDiff(Math.atan2(-a.vel.x, -a.vel.z), a.yaw)) * speed * -.012, -.12, .12) * (speed > .5) : 0, 8);
  set(m.legL.thigh, 'x', thighL); set(m.legR.thigh, 'x', thighR); set(m.legL.shin, 'x', kneeL); set(m.legR.shin, 'x', kneeR);
  m.hips.position.y = damp(m.hips.position.y, hipY, 14, dt);
  set(m.hips, 'y', twistT, 10);
  set(m.spine, 'y', -m.hips.rotation.y + s * amp * .08, 20);    // torso stays on target
  set(m.spine, 'x', -lean, 10);                                 // negative x leans forward
  set(m.head, 'x', a.pitch * .6 + lean * .7, 12);
  const breathe = Math.sin(performance.now() * .002) * .012 * (1 - amp);
  m.spine.scale.z = 1 + breathe * 2;

  // Arms: pose the weapon, then let IK place both hands on it
  a.swing = Math.max(0, a.swing - dt * 2.6);
  const held = a.slot === PICK ? null : heldItem(a);
  const g = a.slot === PICK ? 'pick' : held ? held.kind : 'none', pivot = m.gunPivot;
  pivot.position.y = .36 + breathe + (a.grounded ? Math.abs(s) * amp * .02 : 0);
  let px = a.pitch + lean, pz = -.32;
  if (g === 'pick') { const sw = a.swing > 0 ? Math.sin((1 - a.swing) * Math.PI) : 0; px = .35 + (a.swing > 0 ? 1.1 - sw * 2.2 : 0); pz = -.3; }
  else if (a.reloading > 0) { px -= .55 + Math.sin(time * 14) * .06; }
  else if (g === 'potion') { px = a.drink > 0 ? .9 : -.2; pz = -.25; }
  else if (run > .5 && a.cool <= 0 && !a.aiming) { px = -.45; }
  set(pivot, 'x', px, 18);
  m.hand.position.z = damp(m.hand.position.z, pz + (a.cool > 0 && g === 'gun' ? Math.min(a.cool, .1) * .5 : 0), 25, dt);
  pivot.updateMatrix();
  m.hand.updateMatrix();
  const grip = (x, y, z) => tmpT.set(x, y, z).applyMatrix4(m.hand.matrix).applyMatrix4(pivot.matrix);
  if (g === 'none') {                       // empty hands swing at the sides
    reach(m.armR, tmpT.set(.3, -.12, s * amp * .25));
    return reach(m.armL, tmpT.set(-.3, -.12, -s * amp * .25));
  }
  reach(m.armR, grip(.02, -.08, .02));
  if (g === 'potion') reach(m.armL, tmpT.set(-.3, -.1, -.05 + s * amp * .2));
  else reach(m.armL, grip(-.04, -.05, g === 'pick' || held.id === 2 ? -.2 : -.38));
}
/** Fall over backwards, then disappear. */
function animateDead(a, dt) {
  a.dead += dt;
  const k = Math.min(1, a.dead / .7), m = a.model;
  m.body.rotation.x = k * k * 1.5;
  m.legL.shin.rotation.x = -Math.sin(k * Math.PI) * 1.2;
  m.legR.shin.rotation.x = -Math.sin(k * Math.PI) * .7;
  const floor = floorBelow(a.pos.x, a.pos.y, a.pos.z);    // bodies rest on floors, not under them
  a.pos.y = damp(a.pos.y, floor + .12 * k, 8, dt);
  m.root.position.copy(a.pos);
  if (a.dead > 2.5) world.remove(m.root);
}

function damage(target, amount, from, cause) {
  if (!target.alive || state !== 'play') return;
  if (cause !== 'storm' && cause !== 'fall') {
    const s = Math.min(target.shield, amount);
    target.shield -= s;
    target.hp -= amount - s;
  } else target.hp -= amount;
  if (target.isPlayer) { hurt = .7; sfx('hurt'); }
  else if (from && from !== target) botHurt(target, from);
  if (target.hp <= 0) eliminate(target, from, cause);
}
function eliminate(t, by, cause) {
  t.alive = false; t.hp = 0; t.dead = 0;
  burst(t.pos.clone().setY(t.pos.y + 1), 0x88ddff, 30, 7);
  const alive = actors.filter(a => a.alive);
  if (by) { by.kills++; feed(`<b style="color:${by.isPlayer ? '#ffd83b' : '#fff'}">${by.name}</b> ▸ ${cause} ▸ ${t.name}`); }
  else feed(cause === 'fall' ? `${t.name} forgot about gravity` : `${t.name} got eaten by the storm`);
  if (by?.isPlayer) flash(`ELIMINATED ${t.name}`, 2.2);
  // Drop loot in a ring: the held gun (bots) or everything (you), plus materials
  const items = t.isPlayer ? t.inv.filter(Boolean) : [heldItem(t) || t.inv[0]].filter(Boolean);
  const drops = items.map(it => it.kind === 'gun' ? ['weapon', newGun(it.id, it.tier)] : ['potion', null]);
  if (!t.isPlayer && Math.random() < .5) drops.push(['potion', null]);
  for (const m of MAT_IDS) if (t.mats[m] >= 10) drops.push(['mats', { mat:m, n:Math.min(150, t.mats[m]) }]);
  drops.forEach(([type, data], i) => spawnLoot(t.pos.x + Math.cos(i * 1.9) * 1.1, t.pos.z + Math.sin(i * 1.9) * 1.1, type, data, t.pos.y));
  if (t.isPlayer) endMatch(false, alive.length + 1, by, cause);
  else if (player.alive && alive.length === 1) endMatch(true, 1);
}

