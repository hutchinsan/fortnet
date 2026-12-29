// ============================================================================
// WORLD: terrain, props, buildings and loot. Rebuilt on every match.
// ============================================================================
let world;            // THREE.Group holding everything match-specific
let heights;          // terrain vertex heights
let hash;             // Map: spatial hash key -> Set of colliders
let colliders, builds, loot, chests, actors, player;
let boxBatch;         // pending static boxes, turned into InstancedMeshes

// Seeded value noise
let seed = 1;
const hashN = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7 + seed) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hashN(xi, zi), hashN(xi+1, zi), u), lerp(hashN(xi, zi+1), hashN(xi+1, zi+1), u), v);
}
function rawHeight(x, z) {
  let h = vnoise(x/90, z/90) * 16 + vnoise(x/30, z/30) * 4 - 5;
  h += Math.max(0, 1 - Math.hypot(x + 80, z - 90) / 90) ** 2 * 30;      // a big hill
  h += Math.max(0, 1 - Math.hypot(x - 110, z + 40) / 70) ** 2 * 18;
  h = Math.max(h, .6);
  for (const p of POIS) {               // flatten points of interest
    const t = clamp((Math.hypot(x - p.x, z - p.z) - 30) / 24, 0, 1);
    h = lerp(2, h, t);
  }
  return lerp(h, -3, clamp((Math.hypot(x, z) - 345) / 40, 0, 1));       // coast
}
/** Terrain height, interpolated exactly like the rendered triangles. */
function groundAt(x, z) {
  const gx = clamp((x + HALF) / TSTEP, 0, TN - .001), gz = clamp((z + HALF) / TSTEP, 0, TN - .001);
  const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, W = TN + 1;
  const a = heights[j*W + i], b = heights[j*W + i + 1], c = heights[(j+1)*W + i], d = heights[(j+1)*W + i + 1];
  return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
}
function roadDist(x, z) {
  let best = 1e9;
  for (const [i, j] of ROADS) {
    const a = POIS[i], b = POIS[j], dx = b.x - a.x, dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx*dx + dz*dz), 0, 1);
    best = Math.min(best, Math.hypot(x - a.x - dx*t, z - a.z - dz*t));
  }
  return best;
}

const terrainMat = new THREE.MeshLambertMaterial({ map:TEX.grass, vertexColors:true, flatShading:true });
function makeTerrain() {
  const W = TN + 1, C = 25;                  // quads per chunk side
  heights = new Float32Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++)
    heights[j*W + i] = rawHeight(i * TSTEP - HALF, j * TSTEP - HALF);
  const c = new THREE.Color();
  const vert = (i, j) => [i * TSTEP - HALF, heights[j*W + i], j * TSTEP - HALF];
  for (let cz = 0; cz < TN; cz += C) for (let cx = 0; cx < TN; cx += C) {
    const pos = [], col = [], uv = [];
    for (let j = cz; j < cz + C; j++) for (let i = cx; i < cx + C; i++) {
      const a = vert(i, j), b = vert(i+1, j), d = vert(i+1, j+1), e = vert(i, j+1);
      for (const tri of [[a, e, b], [b, e, d]]) {
        const h = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
        const road = roadDist((tri[0][0]+tri[1][0]+tri[2][0])/3, (tri[0][2]+tri[1][2]+tri[2][2])/3) < 4.5;
        c.set(h < .4 ? 0xe8d28a : road ? 0xb99a6b : h > 24 ? 0xe9eef2 : h > 16 ? 0x8a8f7a : h > 8 ? 0x5fae48 : 0x72c653);
        const tx = tri[0][0], tz = tri[0][2];
        c.offsetHSL((vnoise(tx/45, tz/45) - .5) * (road ? 0 : .05), 0, (vnoise(tx/17 + 9, tz/17) - .5) * .09 + rand(-.012, .012) + .025);
        for (const p of tri) { pos.push(...p); col.push(c.r, c.g, c.b); uv.push(p[0] / 7, p[2] / 7); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, terrainMat);
    m.receiveShadow = true;
    world.add(m);
  }
  sea = new THREE.Mesh(new THREE.CircleGeometry(1400, 48), seaMat);
  sea.rotation.x = -Math.PI / 2; sea.position.y = -.7;
  world.add(sea);
}

// ---------------- Colliders and spatial hash ----------------
function hashKeys(c) {
  const keys = [];
  for (let i = Math.floor(c.x0/HASH); i <= Math.floor(c.x1/HASH); i++)
    for (let j = Math.floor(c.z0/HASH); j <= Math.floor(c.z1/HASH); j++) keys.push(i * 1000 + j);
  return keys;
}
function addCollider(c) {
  colliders.add(c);
  for (const k of hashKeys(c)) { if (!hash.has(k)) hash.set(k, new Set()); hash.get(k).add(c); }
  return c;
}
function removeCollider(c) {
  colliders.delete(c);
  for (const k of hashKeys(c)) hash.get(k)?.delete(c);
}
function nearby(x, z, r = 1) {
  const out = new Set();
  for (let i = Math.floor((x-r)/HASH); i <= Math.floor((x+r)/HASH); i++)
    for (let j = Math.floor((z-r)/HASH); j <= Math.floor((z+r)/HASH); j++)
      hash.get(i * 1000 + j)?.forEach(c => out.add(c));
  return out;
}
/** Walking surface height of sloped colliders (stairs and roofs). r* = full piece bounds. */
function surfY(c, x, z) {
  if (c.kind === 'roof') {
    const d = Math.max(Math.abs(x - (c.rx0 + CELL/2)), Math.abs(z - (c.rz0 + CELL/2))) / (CELL/2);
    return c.base + clamp(1 - d, 0, 1) * ROOF_H;
  }
  const t = c.dir === 0 ? (c.rz0 + CELL - z) / CELL : c.dir === 1 ? (c.rx0 + CELL - x) / CELL
          : c.dir === 2 ? (z - c.rz0) / CELL : (x - c.rx0) / CELL;
  return c.base + clamp(t, 0, 1) * WALL_H;
}
const sloped = c => c.kind === 'ramp' || c.kind === 'roof';

// ---------------- Props (chunked instanced trees and rocks) ----------------
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = V(0, 1, 0);
const PINE_GEO = [
  new THREE.CylinderGeometry(.28, .48, 3, 9).translate(0, 1.5, 0),
  new THREE.ConeGeometry(2.3, 2.6, 10).translate(0, 3.4, 0),
  new THREE.ConeGeometry(1.8, 2.3, 10).translate(0, 4.7, 0),
  new THREE.ConeGeometry(1.2, 2, 10).translate(0, 5.9, 0)
];
const OAK_GEO = [
  new THREE.CylinderGeometry(.3, .5, 3.6, 9).translate(0, 1.8, 0),
  new THREE.IcosahedronGeometry(1.9, 1).translate(0, 4.4, 0),
  new THREE.IcosahedronGeometry(1.35, 1).translate(1.2, 3.8, .4),
  new THREE.IcosahedronGeometry(1.25, 1).translate(-1.1, 4, -.5)
];
const ROCK_GEO = new THREE.DodecahedronGeometry(1.2, 0);
const shared = new Set([BOX, ...PINE_GEO, ...OAK_GEO, ROCK_GEO]);   // never disposed
const chunkKey = (x, z) => Math.floor(x / CHUNK) + ',' + Math.floor(z / CHUNK);
/** items: [{pos, scale(Vector3), rot, pitch}] -> one InstancedMesh */
function instanceMesh(geo, material, items) {
  const m = new THREE.InstancedMesh(geo, material, items.length), e = new THREE.Euler();
  items.forEach((it, i) => m.setMatrixAt(i, M.compose(it.pos, Q.setFromEuler(e.set(it.pitch || 0, it.rot || 0, 0, 'YXZ')), it.scale)));
  m.castShadow = m.receiveShadow = true;
  m.computeBoundingSphere();
  world.add(m);
  return m;
}
function group(map, key) { if (!map.has(key)) map.set(key, []); return map.get(key); }
function clearSpot(x, z, pad) {
  return Math.hypot(x, z) < 350 && groundAt(x, z) > .5 && roadDist(x, z) > 6 &&
    POIS.every(p => Math.hypot(x - p.x, z - p.z) > 30 + pad);
}
function makeProps() {
  const pines = new Map(), oaks = new Map(), rocks = new Map();
  const forest = p => vnoise(p.x/60 + 40, p.z/60 + 40);
  for (let n = 0, tries = 0; n < 1900 && tries < 20000; tries++) {
    const x = rand(-HALF, HALF), z = rand(-HALF, HALF);
    if (!clearSpot(x, z, 1) || (forest({x, z}) < .45 && Math.random() < .8)) continue;
    const s = rand(.8, 1.4), y = groundAt(x, z) - .2;
    group(vnoise(x/120, z/120 + 7) > .5 ? oaks : pines, chunkKey(x, z)).push({ pos:V(x, y, z), scale:V(s, s, s), rot:rand(0, 6),
      col:{ kind:'tree', hp:100, x0:x-.45*s, x1:x+.45*s, z0:z-.45*s, z1:z+.45*s, y0:y, y1:y+5.5*s } });
    n++;
  }
  for (let n = 0, tries = 0; n < 550 && tries < 6000; tries++) {
    const x = rand(-HALF, HALF), z = rand(-HALF, HALF);
    if (!clearSpot(x, z, 1)) continue;
    const s = rand(.8, 2.2), y = groundAt(x, z) + .3 * s;
    group(rocks, chunkKey(x, z)).push({ pos:V(x, y, z), scale:V(s, s, s), rot:rand(0, 6),
      col:{ kind:'rock', hp:150, x0:x-.95*s, x1:x+.95*s, z0:z-.95*s, z1:z+.95*s, y0:y-s*1.5, y1:y+s } });
    n++;
  }
  const add = (items, meshes) => items.forEach((it, i) => { Object.assign(it.col, { idx:i, meshes }); addCollider(it.col); });
  for (const [map, geos, cols] of [[pines, PINE_GEO, [0x8a5a2b, 0x2a7d3b, 0x34944a, 0x44ab55]], [oaks, OAK_GEO, [0x7a5232, 0x55a83d, 0x66bb47, 0x489637]]])
    for (const items of map.values()) add(items, cols.map((c, k) => instanceMesh(geos[k], mat(c), items)));
  for (const items of rocks.values()) add(items, [instanceMesh(ROCK_GEO, mat(0x9aa0a8), items)]);
  const puff = new THREE.IcosahedronGeometry(1, 2), cloudMat = new THREE.MeshBasicMaterial({ color:0xffffff, transparent:true, opacity:.88 });
  for (let i = 0; i < 34; i++) {                        // puffy clouds
    const batch = new Batch();
    for (let k = 0; k < 7; k++) batch.add(puff, M.compose(V(k * 6 - 18, rand(-1, 2), rand(-6, 6)), Q.identity(), V(rand(6, 12), rand(3, 6), rand(5, 10))), 0xffffff);
    const cloud = new THREE.Mesh(batch.build(), cloudMat);
    cloud.position.set(rand(-600, 600), rand(120, 175), rand(-600, 600));
    world.add(cloud);
  }
  puff.dispose();
}

// ---------------- Buildings (static, indestructible, instanced) ----------------
function visual(x, y, z, w, h, d, color, rot = 0, pitch = 0, tex = 'plain') {
  const key = tex + '|' + chunkKey(x, z);
  if (!boxBatch.has(key)) boxBatch.set(key, new Batch());
  boxBatch.get(key).box(x, y, z, w, h, d, color, rot, pitch);
}
function solid(x, y, z, w, h, d, color, tex = 'plain') {
  visual(x, y + h/2, z, w, h, d, color, 0, 0, tex);
  addCollider({ kind:'solid', x0:x-w/2, x1:x+w/2, y0:y, y1:y+h, z0:z-d/2, z1:z+d/2 });
}
const FRAME = 0x5b3b24, TRIM = 0xf4ecd8;
const HOUSE_STYLES = [
  ['wood', 0xe6b876], ['wood', 0x8fc3d1], ['wood', 0xf1e3c6], ['wood', 0x9cc98a],
  ['brick', 0xc96a50], ['brick', 0xd9a066], ['brick', 0xb9b2a8], ['metal', 0xaebdcb], ['metal', 0x8fa6c9]
];
const WINDOW = [4], DOOR = [1, 4];
/** A house built on the grid: nx by nz cells. Every wall, floor, ramp and roof can be broken. */
function house(x, z, nx, nz, floors = 1) {
  const [mat, tint] = pickOf(HOUSE_STYLES), roofTint = pickOf(ROOFS);
  const gx = Math.round(x / CELL - nx / 2), gz = Math.round(z / CELL - nz / 2), door = nx >> 1;
  for (let f = 0; f < floors; f++) {
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++)
      if (!(f && i === 0 && j === 0)) worldPiece('floor', gx + i, gz + j, f, 0, 'wood', 0xb98a58);   // gap for the ramp
    for (let i = 0; i < nx; i++) {
      worldPiece('wall', gx + i, gz, f, 0, mat, tint, !f && i === door ? DOOR : WINDOW);
      worldPiece('wall', gx + i, gz + nz - 1, f, 2, mat, tint, !f && i === door ? DOOR : (i + f) % 2 ? [] : WINDOW);
    }
    for (let j = 0; j < nz; j++) {
      worldPiece('wall', gx, gz + j, f, 1, mat, tint, j % 2 ? [] : WINDOW);
      worldPiece('wall', gx + nx - 1, gz + j, f, 3, mat, tint, j % 2 ? [] : WINDOW);
    }
    if (f < floors - 1) worldPiece('stairs', gx, gz, f, 2, 'wood', 0xc99a66);
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    worldPiece('floor', gx + i, gz + j, floors, 0, 'wood', 0x9a7048);
    worldPiece('roof', gx + i, gz + j, floors, 0, mat === 'metal' ? 'metal' : 'wood', roofTint);
  }
  // Furniture, kept clear of the doors and the ramp
  const right = (gx + nx) * CELL - 1, back = (gz + nz) * CELL - .6, mid = (gz + nz/2) * CELL;
  visual((gx + nx/2) * CELL, 2.17, mid, nx * CELL * .4, .03, nz * CELL * .35, roofTint);
  solid(right, 2.15, mid + .5, 1, .5, 2.1, 0x6e4a30, 'planks');
  visual(right, 2.72, mid + .35, .94, .16, 1.7, pickOf(WALLS));
  visual(right, 2.76, mid + 1.25, .8, .16, .4, 0xffffff);
  visual(right - 2, 3.25, back + .2, 1.3, 2.2, .35, FRAME, 0, 0, 'planks');
  for (let i = 0; i < 9; i++) visual(right - 2.45 + (i % 3) * .45, 2.7 + (i / 3 | 0) * .65, back + .04, .3, .4, .2, pickOf(WALLS));
  chestSpots.push([right - .2, GRID_Y + (floors - 1) * WALL_H + .15, back - .7]);
}
/** Lookout tower: one cell, two storeys, half walls on top. */
function tower(x, z) {
  const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
  for (let f = 0; f < 2; f++) for (let d = 0; d < 4; d++) worldPiece('wall', gx, gz, f, d, 'wood', 0xb5793a, d === 0 && !f ? DOOR : [3, 4, 5]);
  worldPiece('stairs', gx, gz, 0, 0, 'wood', 0xc99a66);
  worldPiece('floor', gx, gz, 2, 0, 'wood', 0xb5793a);
  for (let d = 0; d < 4; d++) worldPiece('wall', gx, gz, 2, d, 'wood', 0xb5793a, [3, 4, 5, 6, 7, 8]);
  chestSpots.push([(gx + .5) * CELL, GRID_Y + 2 * WALL_H + .15, (gz + .5) * CELL]);
}
let chestSpots;
const WALLS = [0xd9744a, 0xe8c15a, 0x6fb7c9, 0xaab4bf, 0xc4453c, 0xf1e3c6, 0x8e6bd1, 0x7bb661];
const ROOFS = [0x8c3b2a, 0x3d5a73, 0x4a5866, 0x6a7f4a, 0xb0563b];
const pickOf = a => a[Math.random() * a.length | 0];
function makeBuildings() {
  boxBatch = new Map(); chestSpots = [];
  POIS.forEach((p, i) => {
    const lots = [[-17,-15], [15,-17], [-15,15], [17,16], [0,0], [-1,-23]];
    lots.forEach(([dx, dz], k) => {
      const x = p.x + dx, z = p.z + dz;
      if (k === 5 && i % 2) return tower(x, z);
      if (k === 4 && i % 3 === 0) return house(x, z, 3, 2, 2);
      if (k === 5) return;
      house(x, z, 2, 2, Math.random() < .4 ? 2 : 1);
    });
    for (let k = 0; k < 6; k++) {                       // fences and crates in the yards
      const x = p.x + rand(-28, 28), z = p.z + rand(-28, 28);
      if ([...nearby(x, z, 4)].some(c => c.x0 < x+3 && c.x1 > x-3 && c.z0 < z+3 && c.z1 > z-3)) continue;
      if (k % 2) {
        solid(x, 2, z, 1.5, 1.1, 1.5, 0xb5793a, 'planks');
        for (const s of [-1, 1]) { visual(x, 2.55 + s * .5, z, 1.58, .12, 1.58, FRAME); }
      } else {                                          // picket fence
        addCollider({ kind:'solid', x0:x-2.5, x1:x+2.5, y0:2, y1:3.1, z0:z-.15, z1:z+.15 });
        for (let n = -5; n <= 5; n++) visual(x + n * .48, 2.55, z, .22, 1.1, .1, TRIM);
        for (const y of [2.35, 2.85]) visual(x, y, z, 5, .1, .16, TRIM);
      }
    }
  });
  makeStreets();
  for (const [key, batch] of boxBatch) {
    const m = new THREE.Mesh(batch.build(), surface(key.split('|')[0]));
    m.castShadow = m.receiveShadow = true;
    world.add(m);
  }
}
function makeChests() {
  for (const [x, y, z] of chestSpots) {
    if (Math.random() < .2) continue;
    const g = new THREE.Group();
    box(g, 1, .55, .7, 0xa0682a, 0, .28); box(g, 1.06, .2, .76, 0xc98b4a, 0, .65); box(g, .8, .12, .6, 0xc98b4a, 0, .8);
    for (const x of [-.4, .4]) box(g, .11, .82, .78, 0xffd83b, x, .42);
    box(g, 1.08, .07, .78, 0xffd83b, 0, .55); box(g, .18, .24, .06, 0xfff3b0, 0, .5, .39);
    g.position.set(x, y, z); world.add(g);
    chests.push({ g, pos:g.position });
  }
}
function openChest(ch) {
  world.remove(ch.g); chests.splice(chests.indexOf(ch), 1);
  burst(ch.pos.clone().setY(ch.pos.y + .7), 0xffd83b, 20, 4);
  sfx('pickup', ch.pos);
  [['weapon', newGun(Math.random() * 3 | 0, 1 + (Math.random() * 3 | 0))], ['potion', null], ['mats', { mat:pickOf(MAT_IDS), n:40 }]]
    .forEach(([t, data], i) => spawnLoot(ch.pos.x + (i - 1) * .9, ch.pos.z + .9, t, data, ch.pos.y));
}

// ---------------- Loot ----------------
const LOOT_COL = { potion:0x2a9dff, mats:0xc98b4a };
function spawnLoot(x, z, type, data, atY) {
  const g = new THREE.Group(), body = new THREE.Group();
  if (type === 'weapon') body.add(gunModel(data.id + 1));
  else if (type === 'potion') body.add(gunModel(4));
  else for (let i = 0; i < 3; i++) box(body, .9, .14, .22, MATERIALS[data.mat].chip, 0, i * .16, 0).rotation.y = i * .5;
  body.scale.setScalar(1.3);
  g.add(body);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, 2.6, 6),
    new THREE.MeshBasicMaterial({ color:type === 'weapon' ? RARITY[data.tier].hex : LOOT_COL[type], transparent:true, opacity:.45, depthWrite:false }));
  beam.position.y = 1.1; g.add(beam);
  const y = atY === undefined ? groundAt(x, z) : floorBelow(x, atY, z);
  g.position.set(x, y + .6, z);
  world.add(g);
  loot.push({ type, data, g, body, pos:g.position, delay:0 });
}
function removeLoot(l) {
  world.remove(l.g);
  l.g.children.at(-1).geometry.dispose(); l.g.children.at(-1).material.dispose();
  loot.splice(loot.indexOf(l), 1);
}
function makeLoot() {
  for (let i = 0; i < 420; i++) {
    let x, z;
    if (i < 170) { const p = POIS[i % POIS.length]; x = p.x + rand(-28, 28); z = p.z + rand(-28, 28); }
    else do { x = rand(-330, 330); z = rand(-330, 330); } while (groundAt(x, z) < .5 || Math.hypot(x, z) > 345);
    const kind = i % 3;
    if (kind === 0) spawnLoot(x, z, 'weapon', newGun(Math.random() * 3 | 0, rollTier()));
    else if (kind === 1) spawnLoot(x, z, 'potion', null);
    else spawnLoot(x, z, 'mats', { mat:pickOf(MAT_IDS), n:30 });
  }
}
function updateLoot(t, dt) {
  for (let i = loot.length - 1; i >= 0; i--) {
    const l = loot[i];
    l.body.rotation.y = t * 1.5 + i;
    l.body.position.y = Math.sin(t * 2.5 + i) * .12;
    if ((l.delay -= dt) > 0) continue;
    for (const a of actors) {
      if (!a.alive || Math.hypot(a.pos.x - l.pos.x, a.pos.z - l.pos.z) > 1.5 || Math.abs(a.pos.y + .6 - l.pos.y) > 2) continue;
      // Bots only grab materials, potions and better versions of their guns
      let text = null;
      if (!a.isPlayer && l.type === 'weapon') {
        const own = a.inv.find(it => it?.kind === 'gun' && it.id === l.data.id);
        if (own && own.tier < l.data.tier) { own.tier = l.data.tier; text = ''; }
      } else text = collect(a, l);
      if (text === null) continue;
      if (a.isPlayer) { sfx('pickup'); flash(text, 1, 18); }
      removeLoot(l);
      break;
    }
  }
}

