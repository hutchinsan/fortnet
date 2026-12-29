// ============================================================================
// BUILDING AND EDITING
// Everything sits on one 3D grid: cells CELL wide, storeys WALL_H tall.
// Player builds AND houses are the same pieces, so all of it can be broken.
// Pieces: wall (3x3 edit tiles), floor / ramp / cone (2x2 edit tiles).
// Anything no longer connected to the ground collapses.
// Finished pieces are welded into one mesh per map chunk to stay fast.
// ============================================================================
const GRID_Y = 2;                                  // height of storey 0 (town ground)
const PIECES = ['wall', 'floor', 'stairs', 'roof'];
const PIECE_NAMES = { wall:'WALL', floor:'FLOOR', stairs:'RAMP', roof:'CONE' };
const MAT_IDS = ['wood', 'brick', 'metal'];
/** hp = health when placed, max = fully built, time = seconds to get there. */
const MATERIALS = {
  wood:  { name:'WOOD',  hp:90,  max:150, time:4,  tex:'planks',     color:0xd99a55, frame:0x6f431f, chip:0xc98b4a },
  brick: { name:'BRICK', hp:100, max:300, time:11, tex:'brick',      color:0xbd654c, frame:0xcfc6b8, chip:0xbd654c },
  metal: { name:'METAL', hp:110, max:400, time:17, tex:'metalPlate', color:0xaebdcb, frame:0x46525f, chip:0x9fb0c0 }
};
TEX.metalPlate = canvasTexture((g, s) => {
  g.fillStyle = gray(225); g.fillRect(0, 0, s, s);
  for (let i = 0; i < 160; i++) { g.fillStyle = gray(rand(190, 255) | 0, .5); g.fillRect(rand(0, s), rand(0, s), rand(6, 30), 1); }
  g.fillStyle = gray(120); g.fillRect(0, 0, s, 3); g.fillRect(0, 0, 3, s); g.fillRect(0, s/2, s, 2);
  g.fillStyle = gray(90);
  for (const x of [8, s/2, s - 10]) for (const y of [8, s/2 - 8, s/2 + 8, s - 10]) g.fillRect(x, y, 3, 3);
});

const ghostMat = new THREE.MeshBasicMaterial({ color:0x3aa8ff, transparent:true, opacity:.38, depthWrite:false, side:THREE.DoubleSide });
const selMat = new THREE.MeshBasicMaterial({ color:0x1d8bff, transparent:true, opacity:.8, depthTest:false, side:THREE.DoubleSide });
const keepMat = new THREE.MeshBasicMaterial({ color:0xdff3ff, transparent:true, opacity:.3, depthTest:false, side:THREE.DoubleSide });
const buildMats = new Map();
function buildMat(tex, cracked) {
  const key = tex + cracked;
  if (!buildMats.has(key)) {
    let map = TEX[tex];
    if (cracked) {                                  // same texture with cracks drawn over it
      map = canvasTexture((g, s) => {
        g.drawImage(TEX[tex].image, 0, 0, s, s);
        g.strokeStyle = gray(30, .85); g.lineWidth = 2;
        for (let i = 0; i < 7; i++) {
          let x = rand(10, s - 10), y = rand(10, s - 10);
          g.beginPath(); g.moveTo(x, y);
          for (let k = 0; k < 4; k++) g.lineTo(x += rand(-18, 18), y += rand(-14, 14));
          g.stroke();
        }
      });
    }
    buildMats.set(key, new THREE.MeshLambertMaterial({ map, vertexColors:true, side:THREE.DoubleSide }));
  }
  return buildMats.get(key);
}

let ghost = null, ghostKey = '', edit = null;
let cellMap, chunks, raising, collapsing, supportDirty, collapseAt;
function resetBuilding() {
  cellMap = new Map(); chunks = new Map(); raising = new Set(); collapsing = []; supportDirty = false; collapseAt = 0;
}

// One quarter of a unit pyramid (+x,+z corner)
const ROOF_GEO = new THREE.BufferGeometry();
ROOF_GEO.setAttribute('position', new THREE.Float32BufferAttribute([0,1,0, .5,0,.5, .5,0,0,  0,1,0, 0,0,.5, .5,0,.5], 3));
ROOF_GEO.setAttribute('uv', new THREE.Float32BufferAttribute([1,2, 2,0, 1,0,  1,2, 0,0, 1,0], 2));
ROOF_GEO.computeVertexNormals();
shared.add(ROOF_GEO);

const tileCount = type => type === 'wall' ? 9 : 4;
/** Collider and mesh transform for edit tile i of a piece. */
function tile(p, i) {
  const c = { kind:'build', base:p.base, dir:p.dir, rx0:p.rx0, rz0:p.rz0 };
  const mesh = new THREE.Mesh(BOX, ghostMat), half = CELL/2, qx = i % 2, qz = i >> 1;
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
      mesh.rotation.y = [Math.PI, Math.PI/2, -Math.PI/2, 0][i];
    }
  }
  mesh.updateMatrixWorld();
  return { c, mesh };
}
/** One collider for an untouched piece: cheaper, and nothing to snag on. */
function fullCollider(b) {
  const c = tile(b, 0).c;
  if (b.type === 'wall') {
    const last = tile(b, 8).c;
    Object.assign(c, { x1:last.x1, z1:last.z1, y1:last.y1 });
  } else Object.assign(c, { x1:b.rx0 + CELL, z1:b.rz0 + CELL });
  return c;
}

// ---------------- Triangle wall edits ----------------
/**
 * Removing a corner + its two neighbours (3 tiles) slices that corner off.
 * Removing the whole 6-tile staircase turns the wall into a triangle.
 */
function diagonalEdit(off) {
  if (off.size !== 3 && off.size !== 6) return null;
  const limit = off.size === 3 ? 1 : 2;
  for (const cx of [0, 2]) for (const cy of [0, 2]) {
    if ([...off].every(i => Math.abs(i % 3 - cx) + Math.abs((i / 3 | 0) - cy) <= limit))
      return { cx:cx / 2, cy:cy / 2, leg:off.size === 3 ? 2/3 : 1 };
  }
  return null;
}
function diagonalShape(b, cut) {
  const alongX = b.dir % 2 === 0, u = x => cut.cx ? CELL - x : x, v = y => cut.cy ? WALL_H - y : y;
  const a = cut.leg * CELL, h = cut.leg * WALL_H;
  const pts = cut.leg === 1 ? [[0, h], [a, 0], [CELL, 0], [CELL, WALL_H]] : [[0, h], [a, 0], [CELL, 0], [CELL, WALL_H], [0, WALL_H]];
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(u(x), v(y))));
  const geo = new THREE.ExtrudeGeometry(shape, { depth:.3, bevelEnabled:false }).translate(0, 0, -.15);
  const m = new THREE.Matrix4().makeRotationY(alongX ? 0 : -Math.PI/2)
    .setPosition(alongX ? b.rx0 : b.wx, b.base, alongX ? b.wz : b.rz0);
  // Collision: a few thin columns following the slope
  const cols = [], N = 9, w = CELL / N;
  for (let k = 0; k < N; k++) {
    const du = (k + .5) * w, gone = Math.max(0, h * (1 - du / a)), from = u(k * w), to = u((k + 1) * w);
    const lo = Math.min(from, to), y0 = b.base + (cut.cy ? 0 : gone), y1 = b.base + WALL_H - (cut.cy ? gone : 0);
    if (y1 - y0 < .1) continue;
    cols.push(alongX ? { kind:'build', x0:b.rx0 + lo, x1:b.rx0 + lo + w, z0:b.wz - .15, z1:b.wz + .15, y0, y1 }
      : { kind:'build', x0:b.wx - .15, x1:b.wx + .15, z0:b.rz0 + lo, z1:b.rz0 + lo + w, y0, y1 });
  }
  const edge = [V(u(0), v(h), 0).applyMatrix4(m), V(u(a), v(0), 0).applyMatrix4(m)];
  return { geo, m, cols, edge };
}

// ---------------- Piece geometry ----------------
function beamBetween(batch, from, to, thick, color) {
  const m = new THREE.Matrix4().lookAt(from, to, UP).setPosition(from.clone().lerp(to, .5)).scale(V(thick, thick, from.distanceTo(to)));
  batch.add(BOX, m, color);
}
/** Framing, braces, window bars, ramp treads and cone ridges (looks only). */
function detail(b, i, beams, color) {
  const c = tile(b, i).c, T = .17;
  if (b.type === 'wall') {
    const col = i % 3, row = i / 3 | 0, alongX = b.dir % 2 === 0;
    const u0 = alongX ? c.x0 : c.z0, u1 = alongX ? c.x1 : c.z1, v0 = c.y0, v1 = c.y1;
    const put = (u, v, len, h, depth = .42) => alongX ? beams.box(u, v, b.wz, len, h, depth, color) : beams.box(b.wx, v, u, depth, h, len, color);
    const open = (x, y) => x < 0 || x > 2 || y < 0 || y > 2 || b.off.has(y * 3 + x);
    if (open(col - 1, row)) put(u0 + T/2, (v0 + v1)/2, T, v1 - v0);
    if (open(col + 1, row)) put(u1 - T/2, (v0 + v1)/2, T, v1 - v0);
    if (open(col, row - 1)) put((u0 + u1)/2, v0 + T/2, u1 - u0, T, .44);
    if (open(col, row + 1)) put((u0 + u1)/2, v1 - T/2, u1 - u0, T, .44);
    if (!b.off.size && i === 4) {                       // braces across a full wall
      const at = (u, v) => alongX ? V(b.rx0 + u, b.base + v, b.wz) : V(b.wx, b.base + v, b.rz0 + u);
      if (b.mat === 'wood') { beamBetween(beams, at(.15, .15), at(CELL - .15, WALL_H - .15), .34, color); beamBetween(beams, at(.15, WALL_H - .15), at(CELL - .15, .15), .34, color); }
      else if (b.mat === 'metal') for (const k of [1, 2]) beamBetween(beams, at(k * CELL/3, .1), at(k * CELL/3, WALL_H - .1), .36, color);
      else beamBetween(beams, at(.1, WALL_H/2), at(CELL - .1, WALL_H/2), .36, color);
    }
    return;
  }
  const qx = i % 2, qz = i >> 1, open = (x, z) => x < 0 || x > 1 || z < 0 || z > 1 || b.off.has(z * 2 + x);
  const mx = (c.x0 + c.x1)/2, mz = (c.z0 + c.z1)/2, half = CELL/2;
  if (b.type === 'floor') {
    for (const s of [-1, 1]) {
      if (open(qx + s, qz)) beams.box(mx + s * (half - T)/2, b.base, mz, T, .36, half, color);
      if (open(qx, qz + s)) beams.box(mx, b.base, mz + s * (half - T)/2, half, .36, T, color);
    }
  } else if (b.type === 'stairs') {
    const alongZ = b.dir % 2 === 0, n = 3;
    for (let k = 0; k < n; k++) {
      const f = (k + .5) / n * half, x = alongZ ? mx : c.x0 + f, z = alongZ ? c.z0 + f : mz;
      beams.box(x, surfY(c, x, z), z, alongZ ? half : .24, .09, alongZ ? .24 : half, color);
    }
    const side = alongZ ? qx : qz;
    if (open(alongZ ? qx + (side ? 1 : -1) : qx, alongZ ? qz : qz + (side ? 1 : -1))) {
      const off = side ? half - T/2 : T/2, x = alongZ ? c.x0 + off : mx, z = alongZ ? mz : c.z0 + off;
      beams.box(x, surfY(c, x, z) - .06, z, T, .28, Math.hypot(half, WALL_H/2), color, b.dir * Math.PI/2, Math.atan2(WALL_H, CELL));
    }
  } else {
    const sx = qx ? 1 : -1, sz = qz ? 1 : -1, cx = b.rx0 + half, cz = b.rz0 + half;
    beamBetween(beams, V(cx, b.base + ROOF_H + .03, cz), V(cx + sx * half, b.base + .03, cz + sz * half), .15, color);
    beams.box(cx + sx * half/2, b.base + .03, cz + sz * (half - .06), half, .15, .15, color);
    beams.box(cx + sx * (half - .06), b.base + .03, cz + sz * half/2, .15, .15, half, color);
  }
}
const cracked = b => b.hp < b.max * .5 && !raising.has(b);
/** Geometry batches for a piece's current shape. */
function pieceParts(b) {
  const def = MATERIALS[b.mat], skin = new Batch(), beams = new Batch();
  const tint = b.tint ?? def.color, cut = b.type === 'wall' && diagonalEdit(b.off);
  if (cut) {
    const d = diagonalShape(b, cut);
    skin.add(d.geo, d.m, tint, V(1, 1, 1), 1 / 1.5);
    beamBetween(beams, d.edge[0], d.edge[1], .36, def.frame);
    d.geo.dispose();
  } else for (let i = 0; i < tileCount(b.type); i++) {
    if (b.off.has(i)) continue;
    const { mesh } = tile(b, i);
    mesh.updateMatrix();
    skin.add(mesh.geometry, mesh.matrix, tint, mesh.geometry === ROOF_GEO ? null : mesh.scale, 1 / 1.5);
    detail(b, i, beams, def.frame);
  }
  return [[def.tex, skin], ['plain', beams]];
}
function makeColliders(b) {
  const cut = b.type === 'wall' && diagonalEdit(b.off);
  let cols;
  if (cut) { const d = diagonalShape(b, cut); d.geo.dispose(); cols = d.cols; }
  else if (!b.off.size) cols = [fullCollider(b)];
  else { cols = []; for (let i = 0; i < tileCount(b.type); i++) if (!b.off.has(i)) cols.push(tile(b, i).c); }
  return cols;
}

// ---------------- Chunked rendering ----------------
function chunkOf(b) {
  const key = chunkKey(b.rx0, b.rz0);
  if (!chunks.has(key)) chunks.set(key, { group:new THREE.Group(), pieces:new Set(), dirty:false });
  const ch = chunks.get(key);
  if (!ch.group.parent) world.add(ch.group);
  return ch;
}
function meshFrom(batch, tex, isCracked) {
  const m = new THREE.Mesh(batch.build(), buildMat(tex, isCracked));
  m.castShadow = m.receiveShadow = true;
  return m;
}
/** Rebuild merged meshes for chunks that changed. Called once per frame. */
function flushChunks() {
  for (const ch of chunks.values()) {
    if (!ch.dirty) continue;
    ch.dirty = false;
    ch.group.children.forEach(m => m.geometry.dispose()); ch.group.clear();
    const merged = new Map();
    for (const b of ch.pieces) {
      if (raising.has(b) || b === edit?.b) continue;
      const bad = cracked(b);
      for (const [tex, src] of b.parts) {
        const key = tex + '|' + (bad ? 1 : 0);
        if (!merged.has(key)) merged.set(key, new Batch());
        const out = merged.get(key);
        for (const k of ['pos', 'nor', 'col', 'uv']) { const to = out[k]; for (const n of src[k]) to.push(n); }
      }
    }
    for (const [key, batch] of merged) { const [tex, bad] = key.split('|'); if (batch.pos.length) ch.group.add(meshFrom(batch, tex, +bad)); }
  }
}
function dropSolo(b) {
  if (!b.solo) return;
  world.remove(b.solo); b.solo.children.forEach(m => m.geometry.dispose()); b.solo = null;
}
/** A piece that is still building gets its own mesh so it can rise into place. */
function showSolo(b) {
  dropSolo(b);
  b.solo = new THREE.Group();
  for (const [tex, batch] of b.parts) if (batch.pos.length) b.solo.add(meshFrom(batch, tex, 0));
  b.solo.position.y = -b.grow * b.grow * 1.2;
  world.add(b.solo);
}
/** (Re)create colliders and geometry from a piece's shape. */
function construct(b) {
  b.cols.forEach(removeCollider);
  b.cols = makeColliders(b).map(c => { c.build = b; return addCollider(c); });
  b.parts = pieceParts(b);
  chunkOf(b).dirty = true;
  if (raising.has(b)) showSolo(b);
}

// ---------------- Grid, support and collapse ----------------
const cellKey = (gx, gz) => gx + ',' + gz;
function makePiece(type, gx, gz, level, dir, mat) {
  const base = GRID_Y + level * WALL_H;
  const p = { type, dir, mat, gx, gz, level, base, rx0:gx * CELL, rz0:gz * CELL };
  if (type === 'wall') {                       // dir says which edge of the cell
    const fx = [0, -1, 0, 1][dir], fz = [-1, 0, 1, 0][dir], alongX = dir % 2 === 0;
    p.wx = (gx + .5) * CELL + fx * CELL/2; p.wz = (gz + .5) * CELL + fz * CELL/2;
    const low = Math.min(...[-1, 0, 1].map(s => groundAt(p.wx + (alongX ? s * 2 : 0), p.wz + (alongX ? 0 : s * 2))));
    p.low = low < base && base - low < 2.5 ? low : base;
    p.key = alongX ? `wx${gx},${Math.round(p.wz / CELL)},${level}` : `wz${Math.round(p.wx / CELL)},${gz},${level}`;
  } else p.key = `${type}${gx},${gz},${level}`;
  return p;
}
/** Bounding box used to decide what touches what. */
function bounds(p) {
  if (p.type === 'wall') {
    const alongX = p.dir % 2 === 0;
    return [alongX ? p.rx0 : p.wx, p.base, alongX ? p.wz : p.rz0, alongX ? p.rx0 + CELL : p.wx, p.base + WALL_H, alongX ? p.wz : p.rz0 + CELL];
  }
  const h = p.type === 'floor' ? 0 : p.type === 'roof' ? ROOF_H : WALL_H;
  return [p.rx0, p.base, p.rz0, p.rx0 + CELL, p.base + h, p.rz0 + CELL];
}
/** Pieces joined to p: boxes that share more than a single point. */
function neighbours(p) {
  const A = bounds(p), out = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of cellMap.get(cellKey(p.gx + i, p.gz + j)) || []) {
    if (o === p) continue;
    const B = bounds(o);
    let touching = true, long = 0;
    for (let k = 0; k < 3; k++) {
      const overlap = Math.min(A[k+3], B[k+3]) - Math.max(A[k], B[k]);
      if (overlap < -.2) touching = false;
      else if (overlap > .2) long++;
    }
    if (touching && long >= 1) out.push(o);
  }
  return out;
}
/** Is the terrain holding this piece up? */
function grounded(p) {
  const [x0, , z0, x1, , z1] = bounds(p);
  const top = Math.max(groundAt(x0, z0), groundAt(x1, z0), groundAt(x0, z1), groundAt(x1, z1), groundAt((x0+x1)/2, (z0+z1)/2));
  return top >= p.base - (p.type === 'wall' ? 2.5 : 1);
}
function updateSupport(dt) {
  if (supportDirty) {
    supportDirty = false;
    const held = new Set([...builds.values()].filter(grounded)), queue = [...held];
    while (queue.length) for (const n of neighbours(queue.pop())) if (!held.has(n)) { held.add(n); queue.push(n); }
    collapsing = [...builds.values()].filter(b => !held.has(b)).sort((a, b) => a.base - b.base);
  }
  if (collapsing.length && (collapseAt -= dt) <= 0) { collapseAt = .05; destroyBuild(collapsing.shift()); }
}
function register(b) {
  builds.set(b.key, b);
  const k = cellKey(b.gx, b.gz);
  if (!cellMap.has(k)) cellMap.set(k, new Set());
  cellMap.get(k).add(b);
  chunkOf(b).pieces.add(b);
}
function destroyBuild(b) {
  if (builds.get(b.key) !== b) return;
  if (edit?.b === b) endEdit(false);
  b.cols.forEach(removeCollider); builds.delete(b.key);
  cellMap.get(cellKey(b.gx, b.gz))?.delete(b);
  const ch = chunkOf(b); ch.pieces.delete(b); ch.dirty = true;
  raising.delete(b); dropSolo(b);
  supportDirty = true;
  const [x0, y0, z0, x1, y1, z1] = bounds(b), mid = V((x0+x1)/2, (y0+y1)/2, (z0+z1)/2);
  burst(mid, MATERIALS[b.mat].chip, 16, 5); sfx('break', mid);
  for (const l of [...loot, ...chests])                       // things resting on it fall
    if (Math.hypot(l.pos.x - mid.x, l.pos.z - mid.z) < CELL && l.pos.y > b.base - .2) {
      const lift = l.body ? .6 : 0;
      l.pos.y = floorBelow(l.pos.x, l.pos.y - lift - .3, l.pos.z) + lift;
    }
}
/** House pieces: full health, no build-up animation. */
function worldPiece(type, gx, gz, level, dir, mat, tint, off = []) {
  const p = makePiece(type, gx, gz, level, dir, mat);
  if (builds.has(p.key)) return;
  const b = { ...p, owner:null, hp:MATERIALS[mat].max, max:MATERIALS[mat].max, tint, off:new Set(off), cols:[], grow:0, solo:null };
  register(b); construct(b);
}
function updateRaising(dt) {
  for (const b of raising) {
    const def = MATERIALS[b.mat], was = b.grow;
    b.grow = Math.max(0, b.grow - dt * 6);
    if (b.solo && was > 0) b.solo.position.y = -b.grow * b.grow * 1.2;
    b.age += dt;
    b.hp = Math.min(b.max, b.hp + (def.max - def.hp) / def.time * dt);
    if (b.age >= def.time) { raising.delete(b); dropSolo(b); chunkOf(b).dirty = true; }
  }
}

// ---------------- Placing ----------------
/** The piece an actor is aiming to place, snapped to the grid. */
function planBuild(a, type, yaw, pitch) {
  const dir = ((Math.round(yaw / (Math.PI/2)) % 4) + 4) % 4;      // 0:-z 1:-x 2:+z 3:+x
  const fx = [0, -1, 0, 1][dir], fz = [-1, 0, 1, 0][dir];
  let gx = Math.floor(a.pos.x / CELL), gz = Math.floor(a.pos.z / CELL);
  let level = Math.floor((a.pos.y - GRID_Y + .7) / WALL_H);
  // Standing on a ramp? Stack from its storey so ramp rushes climb cleanly
  const ramp = [...nearby(a.pos.x, a.pos.z)].find(c => c.kind === 'ramp' && inside(c, a.pos.x, a.pos.z) && Math.abs(surfY(c, a.pos.x, a.pos.z) - a.pos.y) < .6);
  if (ramp) level = Math.round((ramp.base - GRID_Y) / WALL_H);
  const climbing = ramp && ramp.dir === dir;
  if (type === 'wall') { if (pitch > .55) level++; }
  else {
    const own = pitch < -.8 || (type === 'roof' && pitch > .45);
    if (!own) { gx += fx; gz += fz; }
    if (climbing && !own) level++;
    else if (pitch > .5) level++;
  }
  const mat = a.mat;
  let p = makePiece(type, gx, gz, level, dir, mat);
  if (!builds.has(p.key) && !grounded(p) && !neighbours(p).length) {   // nothing to hold it: try a storey lower
    const lower = makePiece(type, gx, gz, level - 1, dir, mat);
    if (grounded(lower) || neighbours(lower).length) p = lower;
  }
  return p;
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
  if (a.mats[p.mat] < COST || builds.has(p.key)) return false;
  if (Math.abs(p.rx0) > HALF - 10 || Math.abs(p.rz0) > HALF - 10) return false;
  const top = p.base + (p.type === 'floor' ? .2 : WALL_H);
  if (top < Math.min(groundAt(p.rx0, p.rz0), groundAt(p.rx0 + CELL, p.rz0), groundAt(p.rx0, p.rz0 + CELL), groundAt(p.rx0 + CELL, p.rz0 + CELL)) + .1) return false;
  return grounded(p) || neighbours(p).length > 0;
}
function placeBuild(a, p) {
  if (!buildValid(a, p)) return false;
  const def = MATERIALS[p.mat];
  const b = { ...p, owner:a, hp:def.hp, max:def.max, off:new Set(), cols:[], grow:1, age:0, solo:null };
  a.mats[p.mat] -= COST;
  register(b); raising.add(b); construct(b);
  if (!shoveActors(b)) { destroyBuild(b); a.mats[p.mat] += COST; return false; }
  sfx('build', a.isPlayer ? null : a.pos);
  return true;
}
function showGhost(p) {
  if (p && builds.has(p.key)) p = null;
  const key = p && p.key + p.dir;
  if (key !== ghostKey) {
    ghostKey = key;
    if (ghost) scene.remove(ghost);
    ghost = null;
    if (p) {
      ghost = new THREE.Group();
      for (let i = 0; i < tileCount(p.type); i++) ghost.add(tile(p, i).mesh);
      scene.add(ghost);
    }
  }
  if (p) ghostMat.color.set(buildValid(player, p) ? 0x3aa8ff : 0xff4444);
}

// ---------------- Editing ----------------
const picker = new THREE.Raycaster();
function startEdit() {
  const b = lookHit(9).col?.build;
  if (!b) return;
  if (b.owner !== player) return flash('YOU CAN ONLY EDIT YOUR OWN BUILDS', 1.2, 20);
  edit = { b, sel:new Set(b.off), path:[], painting:null, group:new THREE.Group(), last:-1 };
  for (let i = 0; i < tileCount(b.type); i++) {
    const m = tile(b, i).mesh;
    m.material = keepMat; m.userData.i = i; m.renderOrder = 5;
    m.scale.multiplyScalar(.9);
    if (m.geometry === ROOF_GEO) m.position.y += .15;
    m.updateMatrixWorld();
    edit.group.add(m);
  }
  scene.add(edit.group);
  chunkOf(b).dirty = true; if (b.solo) b.solo.visible = false;
  showGhost(null);
  sfx('click');
  refreshEdit();
}
function refreshEdit() {
  for (const m of edit.group.children) m.material = edit.sel.has(m.userData.i) || edit.path.includes(m.userData.i) ? selMat : keepMat;
}
function pickTile() {
  picker.setFromCamera({ x:0, y:0 }, camera);
  return picker.intersectObjects(edit.group.children, false)[0]?.object.userData.i;
}
function updateEdit() {
  const b = edit.b;
  if (Math.hypot(b.rx0 + CELL/2 - player.pos.x, b.rz0 + CELL/2 - player.pos.z) > 11) return endEdit(false);
  if (edit.painting === null) return;
  const i = pickTile();
  if (i === undefined || i === edit.last) return;
  edit.last = i;
  if (b.type === 'stairs') { if (!edit.path.includes(i)) edit.path.push(i); }
  else edit.painting ? edit.sel.add(i) : edit.sel.delete(i);
  sfx('click');
  refreshEdit();
}
function editPress() {
  const i = pickTile();
  edit.painting = i !== undefined ? !edit.sel.has(i) : true;
  edit.last = -1;
  if (edit.b.type === 'stairs') { edit.path = []; edit.sel.clear(); }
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
  chunkOf(b).dirty = true; if (b.solo) b.solo.visible = true;
  if (!confirm || builds.get(b.key) !== b || sel.size >= tileCount(b.type)) return;
  const oldOff = b.off, oldDir = b.dir;
  if (b.type !== 'stairs') b.off = new Set(sel);
  else if (path.length > 1) {                     // drag: ramp goes up from first tile to last
    const a = path[0], z = path[path.length - 1], dx = z % 2 - a % 2, dz = (z >> 1) - (a >> 1);
    b.dir = Math.abs(dz) >= Math.abs(dx) ? (dz < 0 ? 0 : 2) : (dx < 0 ? 1 : 3);
    b.off = new Set();
  } else if (path.length === 1) {                 // tap one side: half ramp
    const i = path[0];
    b.off = new Set(b.dir % 2 === 0 ? [i % 2, i % 2 + 2] : [(i >> 1) * 2, (i >> 1) * 2 + 1]);
  } else b.off = new Set(sel);
  construct(b);
  if (!shoveActors(b)) { b.off = oldOff; b.dir = oldDir; construct(b); return flash('SOMEONE IS IN THE WAY', 1.2, 20); }
  sfx('build');
}
