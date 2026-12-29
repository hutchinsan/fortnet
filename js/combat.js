// ============================================================================
// RAYCASTING, WEAPONS AND EFFECTS
// ============================================================================
/** Ray vs axis-aligned box. Returns entry distance or Infinity. */
function rayBox(o, d, x0, y0, z0, x1, y1, z1, max) {
  let t0 = 0, t1 = max, a, b;
  a = (x0 - o.x) / d.x; b = (x1 - o.x) / d.x; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
  a = (y0 - o.y) / d.y; b = (y1 - o.y) / d.y; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
  a = (z0 - o.z) / d.z; b = (z1 - o.z) / d.z; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
  return t0 <= t1 ? t0 : Infinity;
}
function rayRamp(o, d, c, max) {
  // Signed height above the slope is linear along the ray, so solve it directly.
  const gx = c.dir === 1 ? -1 : c.dir === 3 ? 1 : 0, gz = c.dir === 0 ? -1 : c.dir === 2 ? 1 : 0;
  const sx = c.rx0 + CELL/2, sz = c.rz0 + CELL/2, k = WALL_H / CELL;
  const f0 = o.y - (c.base + WALL_H/2 + ((o.x - sx) * gx + (o.z - sz) * gz) * k);
  const fd = d.y - (d.x * gx + d.z * gz) * k;
  const t = -f0 / fd;
  if (!(t >= 0 && t < max)) return Infinity;
  const x = o.x + d.x * t, z = o.z + d.z * t;
  return x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1 ? t : Infinity;
}
/** Roofs are two-slope surfaces, so march through their bounding box. */
function rayRoof(o, d, c, max) {
  let t = rayBox(o, d, c.x0, c.y0 - .3, c.z0, c.x1, c.y1, c.z1, max);
  for (; t < max; t += .15) {
    const x = o.x + d.x * t, z = o.z + d.z * t, y = o.y + d.y * t;
    if (x < c.x0 - .2 || x > c.x1 + .2 || z < c.z0 - .2 || z > c.z1 + .2) break;
    const s = surfY(c, x, z);
    if (y <= s + .1 && y >= s - .3) return t;
  }
  return Infinity;
}
/** Nearest hit among terrain, colliders and (optionally) actors. */
function raycast(o, d, max, shooter, withActors = true) {
  const hit = { t:max, actor:null, col:null, head:false, solid:false };
  // Colliders: visit the hash cells the ray passes over
  const seen = new Set();
  for (let s = 0; s <= hit.t + HASH/2; s += HASH/2) {
    for (const c of nearby(o.x + d.x * s, o.z + d.z * s, HASH/2)) {
      if (seen.has(c)) continue;
      seen.add(c);
      const t = c.kind === 'ramp' ? rayRamp(o, d, c, hit.t) : c.kind === 'roof' ? rayRoof(o, d, c, hit.t)
              : rayBox(o, d, c.x0, c.y0, c.z0, c.x1, c.y1, c.z1, hit.t);
      if (t < hit.t) { hit.t = t; hit.col = c; hit.solid = true; }
    }
  }
  // Terrain: march, then bisect
  for (let s = 1, prev = 0; prev < hit.t; prev = s, s += 2) {
    const q = Math.min(s, hit.t);
    if (o.y + d.y * q < groundAt(o.x + d.x * q, o.z + d.z * q)) {
      let lo = prev, hi = q;
      for (let i = 0; i < 6; i++) {
        const m = (lo + hi) / 2;
        if (o.y + d.y * m < groundAt(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m;
      }
      hit.t = hi; hit.col = null; hit.solid = true;
      break;
    }
  }
  if (withActors) for (const a of actors) {
    if (!a.alive || a === shooter) continue;
    const p = a.pos, hh = headHeight(a) - .05;
    const body = rayBox(o, d, p.x-.45, p.y, p.z-.45, p.x+.45, p.y+hh-.25, p.z+.45, hit.t);
    const head = rayBox(o, d, p.x-.3, p.y+hh-.25, p.z-.3, p.x+.3, p.y+hh+.3, p.z+.3, hit.t);
    const t = Math.min(body, head);
    if (t < hit.t) { hit.t = t; hit.actor = a; hit.col = null; hit.head = head < body; hit.solid = true; }
  }
  return hit;
}
function damageCollider(c, amount) {
  const b = c.build;                       // only player and bot builds take damage
  if (!b) return;
  b.hp -= amount;
  b.shake = .15;
  b.skin.material = b.hp < BUILD_HP * .5 ? woodDark : wood;
  if (b.hp <= 0) destroyBuild(b);
}
function destroyBuild(b) {
  if (!builds.has(b.key)) return;
  b.cols.forEach(removeCollider);
  builds.delete(b.key); world.remove(b.mesh); clearBuildMesh(b);
  if (edit?.b === b) endEdit(false);
  const mid = V(b.rx0 + CELL/2, b.base + 1, b.rz0 + CELL/2);
  burst(mid, 0xc98b4a, 18, 5); sfx('break', mid);
  for (const l of loot)                                  // drop loot that was resting on it
    if (Math.hypot(l.pos.x - mid.x, l.pos.z - mid.z) < CELL) l.pos.y = floorBelow(l.pos.x, l.pos.y - .6, l.pos.z) + .6;
}
/** Trees and rocks. */
function destroyCollider(c) {
  if (!colliders.has(c)) return;
  removeCollider(c);
  const mid = V((c.x0+c.x1)/2, (c.y0+c.y1)/2, (c.z0+c.z1)/2);
  burst(mid, c.kind === 'rock' ? 0x9aa0a8 : 0xc98b4a, 18, 5);
  sfx('break', mid);
  M.makeScale(0, 0, 0);
  for (const m of c.meshes) { m.setMatrixAt(c.idx, M); m.instanceMatrix.needsUpdate = true; }
}

// ---------------- Effects: pooled tracers, particles, flashes ----------------
const fx = new THREE.Group(); scene.add(fx);
const tracers = Array.from({ length:80 }, () => {
  const m = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color:0xffee88, transparent:true }));
  m.visible = false; fx.add(m); return { m, life:0 };
});
const parts = Array.from({ length:220 }, () => {
  const m = new THREE.Mesh(BOX, mat(0xffffff));
  m.visible = false; fx.add(m); return { m, v:V(), life:0 };
});
const flashes = Array.from({ length:12 }, () => {
  const m = new THREE.Mesh(new THREE.OctahedronGeometry(.28), new THREE.MeshBasicMaterial({ color:0xffcc33 }));
  m.visible = false; fx.add(m); return { m, life:0 };
});
const flashLight = new THREE.PointLight(0xffaa33, 0, 12); fx.add(flashLight);
let ti = 0, pi = 0, fi = 0;
function tracer(a, b) {
  const t = tracers[ti++ % tracers.length];
  t.m.position.copy(a).lerp(b, .5);
  t.m.scale.set(.035, .035, a.distanceTo(b));
  t.m.lookAt(b);
  t.m.visible = true; t.life = .07;
}
function burst(pos, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const p = parts[pi++ % parts.length];
    p.m.material = mat(color); p.m.position.copy(pos); p.m.scale.setScalar(rand(.08, .22));
    p.v.set(rand(-1, 1), rand(-.2, 1.2), rand(-1, 1)).multiplyScalar(speed);
    p.m.visible = true; p.life = rand(.3, .7);
  }
}
function updateFx(dt) {
  for (const t of tracers) if (t.m.visible) { t.life -= dt; t.m.material.opacity = t.life / .07; if (t.life <= 0) t.m.visible = false; }
  for (const p of parts) if (p.m.visible) {
    p.v.y -= 18 * dt; p.m.position.addScaledVector(p.v, dt); p.m.rotation.x += dt * 9;
    if ((p.life -= dt) <= 0) p.m.visible = false;
  }
  for (const f of flashes) if (f.m.visible && (f.life -= dt) <= 0) f.m.visible = false;
  flashLight.intensity *= Math.exp(-dt * 30);
}

// ---------------- Shooting ----------------
function startReload(a) {
  const i = gunIndex(a), g = a.guns[i];
  if (i < 0 || a.reloading > 0 || g.ammo >= WEAPONS[i].mag || g.reserve <= 0) return;
  a.reloading = WEAPONS[i].reload;
  if (a.isPlayer) sfx('reload');
}
function updateGun(a, dt) {
  a.cool -= dt;
  if (a.reloading > 0 && (a.reloading -= dt) <= 0) {
    const i = gunIndex(a), g = a.guns[i], n = Math.min(WEAPONS[i].mag - g.ammo, g.reserve);
    g.ammo += n; if (a.isPlayer) { g.reserve -= n; sfx('reload'); }
  }
}
/**
 * Fire the held gun from the actor's eye toward `aim`.
 * `extra` adds inaccuracy (bots, jumping), `scale` scales damage.
 */
function fire(a, aim, extra = 0, scale = 1) {
  const gi = gunIndex(a), w = WEAPONS[gi], g = a.guns[gi];
  if (!w || a.cool > 0 || a.reloading > 0) return false;
  if (g.ammo <= 0) { startReload(a); if (a.isPlayer && g.reserve <= 0) { sfx('click'); a.cool = .3; flash('OUT OF AMMO', .6, 20); } return false; }
  g.ammo--; a.cool = w.rate; g.readyAt = time + w.rate;

  const eye = V(a.pos.x, a.pos.y + headHeight(a) - .15, a.pos.z);
  const base = aim.clone().sub(eye).normalize();
  a.model.root.updateMatrixWorld(true);
  const muzzle = a.model.hand.localToWorld(V(0, .03, -.95));
  const spread = w.spread + extra;
  const hits = new Map();
  for (let i = 0; i < w.pellets; i++) {
    const d = base.clone();
    d.x += rand(-spread, spread); d.y += rand(-spread, spread); d.z += rand(-spread, spread);
    d.normalize();
    const h = raycast(eye, d, w.far, a);
    const end = eye.clone().addScaledVector(d, h.t);
    tracer(muzzle, end);
    if (!h.solid) continue;
    const fall = 1 - .7 * clamp((h.t - w.near) / (w.far - w.near), 0, 1);
    const dmg = w.dmg * fall * (1 + g.tier * .12) * scale;
    if (h.actor) {
      const e = hits.get(h.actor) || { dmg:0, head:false, at:end };
      e.dmg += dmg * (h.head ? 1.6 : 1); e.head ||= h.head;
      hits.set(h.actor, e);
      burst(end, 0x66ccff, 3, 3);
    } else {
      if (h.col) damageCollider(h.col, dmg);
      burst(end, h.col?.build ? 0xc98b4a : 0xd8d0b0, 2, 2.5);
    }
  }
  for (const [t, e] of hits) {
    const n = Math.round(e.dmg), shielded = t.shield > 0;
    if (a.isPlayer) {
      damageNumber(e.at, n, e.head ? '#ffd83b' : shielded ? '#5ab8ff' : '#fff');
      hitmarker(e.head || n >= t.hp + t.shield);
      sfx(e.head ? 'head' : 'hit');
    }
    damage(t, n, a, w.name);
  }
  const f = flashes[fi++ % flashes.length];
  f.m.position.copy(muzzle); f.m.rotation.set(rand(0, 6), rand(0, 6), 0); f.m.visible = true; f.life = .05;
  if (a.isPlayer) { flashLight.position.copy(muzzle); flashLight.intensity = 30; }
  sfx('gun' + gi, a.isPlayer ? null : a.pos);
  if (g.ammo === 0) startReload(a);
  return true;
}
function swingPickaxe(a, aimDir) {
  if (a.cool > 0) return;
  a.cool = .45; a.swing = 1;
  const eye = V(a.pos.x, a.pos.y + 1.5, a.pos.z);
  const h = raycast(eye, aimDir, 3.6, a);
  if (!h.solid) return;
  const at = eye.clone().addScaledVector(aimDir, h.t);
  if (h.actor) {
    damageNumber(at, 20, '#fff'); hitmarker(); sfx('hit');
    damage(h.actor, 20, a, 'PICKAXE');
  } else if (h.col) {
    const c = h.col;
    sfx('chop'); burst(at, c.kind === 'rock' ? 0xbbbbbb : 0xc98b4a, 6, 3);
    if (c.kind === 'tree' || c.kind === 'rock') {
      c.hp -= 25;
      let gain = 8;
      if (c.hp <= 0) { gain += 15; destroyCollider(c); }
      a.mats = Math.min(999, a.mats + gain);
      damageNumber(at, '+' + gain, '#e8b878');
    } else damageCollider(c, 50);
  }
}

