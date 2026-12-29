// ============================================================================
// BUILDING AND EDITING
// Every piece is made of tiles (wall 3x3, floor/stairs/roof 2x2). Editing
// removes tiles; on stairs, dragging across tiles turns them instead.
// ============================================================================
// Player builds: plank walls with darker timber framing on every exposed edge
const wood = new THREE.MeshLambertMaterial({ map:TEX.planks, color:0xd99a55, side:THREE.DoubleSide });
const woodDark = new THREE.MeshLambertMaterial({ map:TEX.cracked, color:0xb0763f, side:THREE.DoubleSide });
const beamMat = new THREE.MeshLambertMaterial({ map:TEX.plain, color:0x7d4e24 });
const PIECES = ['wall', 'floor', 'stairs', 'roof'];
const ghostMat = new THREE.MeshBasicMaterial({ color:0x3aa8ff, transparent:true, opacity:.4, depthWrite:false, side:THREE.DoubleSide });
const selMat = new THREE.MeshBasicMaterial({ color:0x1d8bff, transparent:true, opacity:.8, depthTest:false, side:THREE.DoubleSide });
const keepMat = new THREE.MeshBasicMaterial({ color:0xdff3ff, transparent:true, opacity:.3, depthTest:false, side:THREE.DoubleSide });
let ghost = null, ghostKey = '', edit = null;

// One quarter of a unit pyramid roof (+x,+z corner)
const ROOF_GEO = new THREE.BufferGeometry();
ROOF_GEO.setAttribute('position', new THREE.Float32BufferAttribute([0,1,0, .5,0,.5, .5,0,0,  0,1,0, 0,0,.5, .5,0,.5], 3));
ROOF_GEO.setAttribute('uv', new THREE.Float32BufferAttribute([1,2, 2,0, 1,0,  1,2, 0,0, 1,0], 2));
ROOF_GEO.computeVertexNormals();
shared.add(ROOF_GEO);

const tileCount = type => type === 'wall' ? 9 : 4;
/** Collider and mesh transform for tile i of a piece. */
function tile(p, i) {
  const c = { kind:'build', base:p.base, dir:p.dir, rx0:p.rx0, rz0:p.rz0 };
  const mesh = new THREE.Mesh(BOX, wood), half = CELL/2, qx = i % 2, qz = i >> 1;
  if (p.type === 'wall') {
    const col = i % 3, row = i / 3 | 0, w = CELL/3, h = WALL_H/3, alongX = p.dir % 2 === 0;
    const u = (col + .5) * w, y = p.base + row * h;
    const x = alongX ? p.rx0 + u : p.wx, z = alongX ? p.wz : p.rz0 + u;
    const sx = alongX ? w : .3, sz = alongX ? .3 : w;
    const bottom = row === 0 ? p.low : y;
    Object.assign(c, { x0:x - sx/2, x1:x + sx/2, z0:z - sz/2, z1:z + sz/2, y0:bottom, y1:y + h });
    mesh.position.set(x, (bottom + y + h) / 2, z); mesh.scale.set(sx, y + h - bottom, sz);
  } else {
    Object.assign(c, { x0:p.rx0 + qx*half, x1:p.rx0 + (qx+1)*half, z0:p.rz0 + qz*half, z1:p.rz0 + (qz+1)*half });
    const x = c.x0 + half/2, z = c.z0 + half/2;
    if (p.type === 'floor') {
      Object.assign(c, { y0:p.base - .15, y1:p.base + .15 });
      mesh.position.set(x, p.base, z); mesh.scale.set(half, .3, half);
    } else if (p.type === 'stairs') {
      c.kind = 'ramp'; c.y0 = p.base; c.y1 = p.base + WALL_H;
      mesh.position.set(x, surfY(c, x, z) - .12, z);
      mesh.scale.set(half, .24, Math.hypot(half, WALL_H/2));
      mesh.rotation.set(Math.atan2(WALL_H, CELL), p.dir * Math.PI/2, 0, 'YXZ');
    } else {
      c.kind = 'roof'; c.y0 = p.base; c.y1 = p.base + ROOF_H;
      mesh.geometry = ROOF_GEO;
      mesh.position.set(p.rx0 + half, p.base, p.rz0 + half); mesh.scale.set(CELL, ROOF_H, CELL);
      mesh.rotation.y = [Math.PI, Math.PI/2, -Math.PI/2, 0][i];   // rotate the quarter into corner i
    }
  }
  mesh.updateMatrixWorld();
  return { c, mesh };
}

/** Compute the grid-snapped piece in front of an actor, facing `yaw`. */
function planBuild(a, type, yaw, pitch) {
  const dir = ((Math.round(yaw / (Math.PI/2)) % 4) + 4) % 4;      // 0:-z 1:-x 2:+z 3:+x
  const fx = [0, -1, 0, 1][dir], fz = [-1, 0, 1, 0][dir];
  let gx = Math.floor(a.pos.x / CELL), gz = Math.floor(a.pos.z / CELL);
  const own = (type === 'floor' && pitch < -.7) || (type === 'roof' && pitch > .45);
  if (!own) { gx += fx; gz += fz; }

  // Vertical snap: continue stairs we are standing on, or align with neighbours
  let base = Math.round(a.pos.y * 2) / 2;
  const on = [...nearby(a.pos.x, a.pos.z)].find(c => c.kind === 'ramp' && a.pos.x >= c.x0 && a.pos.x <= c.x1 &&
    a.pos.z >= c.z0 && a.pos.z <= c.z1 && Math.abs(surfY(c, a.pos.x, a.pos.z) - a.pos.y) < .6);
  if (on) base = on.dir === dir ? on.base + WALL_H : on.base;
  else {
    for (const c of nearby((gx + .5) * CELL, (gz + .5) * CELL, CELL))
      if (c.build && Math.abs(c.build.base - base) < 1.3) { base = c.build.base; break; }
  }
  if (pitch > .45 || type === 'roof') base += WALL_H;      // looking up builds a storey higher

  const p = { type, dir, base, rx0:gx * CELL, rz0:gz * CELL };
  if (type === 'wall') {                        // wall sits on the near edge of the target cell
    const alongX = dir % 2 === 0;
    p.wx = (gx + .5) * CELL - fx * CELL/2; p.wz = (gz + .5) * CELL - fz * CELL/2;
    const lowG = Math.min(groundAt(p.wx - (alongX ? 2 : 0), p.wz - (alongX ? 0 : 2)), groundAt(p.wx + (alongX ? 2 : 0), p.wz + (alongX ? 0 : 2)), groundAt(p.wx, p.wz));
    p.low = lowG < base && base - lowG < 2.5 ? lowG : base;   // extend down to meet uneven ground
    p.key = `w${Math.round(p.wx*10)},${base},${Math.round(p.wz*10)}`;
  } else p.key = `${type}${gx},${base},${gz}`;
  return p;
}
/** Timber framing, braces, stair treads and ridge caps (looks only, no collision). */
function detail(b, i, beams) {
  const c = tile(b, i).c, T = .17;
  if (b.type === 'wall') {
    const col = i % 3, row = i / 3 | 0, alongX = b.dir % 2 === 0;
    const u0 = (alongX ? c.x0 : c.z0), u1 = (alongX ? c.x1 : c.z1), v0 = c.y0, v1 = c.y1;
    const put = (u, v, len, h, depth = .42) => alongX ? beams.box(u, v, b.wz, len, h, depth, 0xffffff) : beams.box(b.wx, v, u, depth, h, len, 0xffffff);
    const open = (x, y) => x < 0 || x > 2 || y < 0 || y > 2 || b.off.has(y * 3 + x);
    if (open(col - 1, row)) put(u0 + T/2, (v0 + v1)/2, T, v1 - v0);
    if (open(col + 1, row)) put(u1 - T/2, (v0 + v1)/2, T, v1 - v0);
    if (open(col, row - 1)) put((u0 + u1)/2, v0 + T/2, u1 - u0, T, .44);
    if (open(col, row + 1)) put((u0 + u1)/2, v1 - T/2, u1 - u0, T, .44);
    if (!b.off.size && i === 4) {                       // X brace across a full wall
      const h = WALL_H - .3, w = CELL - .3, len = Math.hypot(w, h), ang = Math.atan2(h, w), mid = b.base + WALL_H/2;
      for (const s of [-1, 1]) alongX ? beams.add(BOX, M.compose(V(b.rx0 + CELL/2, mid, b.wz), Q.setFromEuler(new THREE.Euler(0, 0, s * ang)), V(len, .13, .37)), 0xffffff)
        : beams.add(BOX, M.compose(V(b.wx, mid, b.rz0 + CELL/2), Q.setFromEuler(new THREE.Euler(s * ang, 0, 0)), V(.37, .13, len)), 0xffffff);
    }
    return;
  }
  const qx = i % 2, qz = i >> 1, open = (x, z) => x < 0 || x > 1 || z < 0 || z > 1 || b.off.has(z * 2 + x);
  const mx = (c.x0 + c.x1)/2, mz = (c.z0 + c.z1)/2, half = CELL/2;
  if (b.type === 'floor') {
    for (const s of [-1, 1]) {
      if (open(qx + s, qz)) beams.box(mx + s * (half - T)/2, b.base, mz, T, .38, half, 0xffffff);
      if (open(qx, qz + s)) beams.box(mx, b.base, mz + s * (half - T)/2, half, .38, T, 0xffffff);
    }
  } else if (b.type === 'stairs') {
    const alongZ = b.dir % 2 === 0, n = 3;
    for (let k = 0; k < n; k++) {                        // treads sit on the ramp surface
      const f = (k + .5) / n * half;
      const x = alongZ ? mx : c.x0 + f, z = alongZ ? c.z0 + f : mz;
      beams.box(x, surfY(c, x, z), z, alongZ ? half : .34, .11, alongZ ? .34 : half, 0xffffff);
    }
    const slope = Math.atan2(WALL_H, CELL), len = Math.hypot(half, WALL_H/2), side = alongZ ? qx : qz;
    const off = side ? half - T/2 : T/2, x = alongZ ? c.x0 + off : mx, z = alongZ ? mz : c.z0 + off;
    beams.box(x, surfY(c, x, z) - .06, z, T, .3, len, 0xffffff, b.dir * Math.PI/2, slope);   // side rail
  } else {                                               // roof: ridge down each hip corner
    const sx = qx ? 1 : -1, sz = qz ? 1 : -1, cx = b.rx0 + half, cz = b.rz0 + half;
    const from = V(cx, b.base + ROOF_H + .03, cz), to = V(cx + sx * half, b.base + .03, cz + sz * half);
    const m = new THREE.Matrix4().lookAt(from, to, UP).setPosition(from.clone().lerp(to, .5)).scale(V(.17, .13, from.distanceTo(to)));
    beams.add(BOX, m, 0xffffff);
    beams.box(cx + sx * half/2, b.base + .03, cz + sz * (half - .06), half, .16, .16, 0xffffff);
    beams.box(cx + sx * (half - .06), b.base + .03, cz + sz * half/2, .16, .16, half, 0xffffff);
  }
}
const clearBuildMesh = b => { b.mesh.children.forEach(m => m.geometry.dispose()); b.mesh.clear(); };
/** (Re)create a build's colliders and its two meshes (planks + framing). */
function construct(b) {
  b.cols.forEach(removeCollider); b.cols = []; clearBuildMesh(b);
  const planks = new Batch(), beams = new Batch();
  for (let i = 0; i < tileCount(b.type); i++) {
    if (b.off.has(i)) continue;
    const { c, mesh } = tile(b, i);
    mesh.updateMatrix();
    planks.add(mesh.geometry, mesh.matrix, 0xffffff, mesh.geometry === ROOF_GEO ? null : mesh.scale, 1 / 1.5);
    detail(b, i, beams);
    c.build = b;
    b.cols.push(addCollider(c));
  }
  b.skin = new THREE.Mesh(planks.build(), b.hp < BUILD_HP * .5 ? woodDark : wood);
  for (const m of [b.skin, new THREE.Mesh(beams.build(), beamMat)]) { m.castShadow = m.receiveShadow = true; b.mesh.add(m); }
}
/** Move everyone out of a changed build. False (nobody moved) if someone would be sealed in. */
function shoveActors(b) {
  const moved = [];
  for (const a of actors) {
    if (!a.alive || !b.cols.some(c => stuckIn(c, a.pos.x, a.pos.y, a.pos.z, bodyHeight(a)))) continue;
    moved.push([a, a.pos.clone()]);
    if (!depenetrate(a)) { for (const [m, at] of moved) m.pos.copy(at); return false; }
    a.mantle = null; a.prev.copy(a.pos);
  }
  return true;
}
function buildValid(a, p) {
  if (a.mats < COST || builds.has(p.key)) return false;
  if (Math.abs(p.rx0) > HALF - 10 || Math.abs(p.rz0) > HALF - 10) return false;
  const top = p.base + (p.type === 'floor' ? .2 : WALL_H);
  return top > Math.min(groundAt(p.rx0, p.rz0), groundAt(p.rx0 + CELL, p.rz0), groundAt(p.rx0, p.rz0 + CELL), groundAt(p.rx0 + CELL, p.rz0 + CELL)) - .1;
}
function placeBuild(a, p) {
  if (!buildValid(a, p)) return false;
  a.mats -= COST;
  const b = { ...p, owner:a, hp:BUILD_HP, off:new Set(), cols:[], mesh:new THREE.Group(), shake:0 };
  world.add(b.mesh); builds.set(b.key, b);
  construct(b);
  if (!shoveActors(b)) {
    b.cols.forEach(removeCollider); clearBuildMesh(b); builds.delete(b.key); world.remove(b.mesh);
    a.mats += COST;
    return false;
  }
  b.grow = 1;                                    // rises into place
  sfx('build', a.isPlayer ? null : a.pos);
  burst(V(b.rx0 + CELL/2, b.base + 1, b.rz0 + CELL/2), 0xe8c18a, 6, 3);
  return true;
}
function showGhost(p) {
  const key = p && p.key + p.dir;
  if (key !== ghostKey) {
    ghostKey = key;
    if (ghost) scene.remove(ghost);
    ghost = null;
    if (p) {
      ghost = new THREE.Group();
      for (let i = 0; i < tileCount(p.type); i++) { const m = tile(p, i).mesh; m.material = ghostMat; ghost.add(m); }
      scene.add(ghost);
    }
  }
  if (p) ghostMat.color.set(buildValid(player, p) ? 0x3aa8ff : 0xff4444);
}

// ---------------- Editing ----------------
const picker = new THREE.Raycaster();
function startEdit() {
  const hit = lookHit(9);
  const b = hit.col?.build;
  if (!b) return;
  if (b.owner !== player) return flash('YOU CAN ONLY EDIT YOUR OWN BUILDS', 1.2, 20);
  edit = { b, sel:new Set(b.off), path:[], painting:null, dir:b.dir, group:new THREE.Group(), last:-1 };
  for (let i = 0; i < tileCount(b.type); i++) {
    const m = tile(b, i).mesh;
    m.material = keepMat; m.userData.i = i; m.renderOrder = 5;
    m.scale.multiplyScalar(.9);
    if (m.geometry === ROOF_GEO) m.position.y += .15;
    m.updateMatrixWorld();
    edit.group.add(m);
  }
  scene.add(edit.group);
  b.mesh.visible = false;
  showGhost(null);
  sfx('click');
  refreshEdit();
}
function refreshEdit() {
  for (const m of edit.group.children) m.material = edit.sel.has(m.userData.i) || edit.path.includes(m.userData.i) ? selMat : keepMat;
}
function updateEdit() {
  const b = edit.b;
  if (Math.hypot(b.rx0 + CELL/2 - player.pos.x, b.rz0 + CELL/2 - player.pos.z) > 11) return endEdit(false);
  picker.setFromCamera({ x:0, y:0 }, camera);
  const hit = picker.intersectObjects(edit.group.children, false)[0];
  if (edit.painting === null || !hit) return;
  const i = hit.object.userData.i;
  if (i === edit.last) return;
  edit.last = i;
  if (b.type === 'stairs') edit.path.push(i);
  else edit.painting ? edit.sel.add(i) : edit.sel.delete(i);
  sfx('click');
  refreshEdit();
}
function editPress() {
  picker.setFromCamera({ x:0, y:0 }, camera);
  const hit = picker.intersectObjects(edit.group.children, false)[0];
  edit.painting = hit ? !edit.sel.has(hit.object.userData.i) : true;
  edit.last = -1;
  if (edit.b.type === 'stairs') edit.path = [];
}
function editRelease() {
  if (!edit) return;
  edit.painting = null; edit.last = -1;
  if (cfg.releaseConfirm) endEdit(true);
}
function resetEdit() {
  edit.sel.clear(); edit.path = []; edit.painting = null;
  refreshEdit(); sfx('reload');
}
function endEdit(confirm) {
  if (!edit) return;
  const { b, sel, path, group } = edit;
  edit = null;
  scene.remove(group);
  b.mesh.visible = true;
  if (!confirm || !builds.has(b.key) || sel.size >= tileCount(b.type)) return;
  const oldOff = b.off, oldDir = b.dir;
  if (b.type === 'stairs' && path.length > 1) {
    // Uphill runs from the first tile dragged over toward the last
    const a = path[0], z = path[path.length - 1], dx = z % 2 - a % 2, dz = (z >> 1) - (a >> 1);
    if (dx || dz) b.dir = Math.abs(dz) >= Math.abs(dx) ? (dz < 0 ? 0 : 2) : (dx < 0 ? 1 : 3);
  }
  b.off = b.type === 'stairs' ? new Set() : new Set(sel);
  construct(b);
  if (!shoveActors(b)) { b.off = oldOff; b.dir = oldDir; construct(b); return flash('SOMEONE IS IN THE WAY', 1.2, 20); }
  sfx('build');
}

