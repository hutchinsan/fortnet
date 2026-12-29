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
const TRIM = 0xf4ecd8, FRAME = 0x5b3b24;
/** House: textured walls, trimmed doors and windows, furniture, stepped gable roof. */
function house(x, z, w, d, wallCol, roofCol, floors = 1) {
  const t = .4, h = 3.6, door = 2.4, side = (w - door) / 2, tex = Math.random() < .5 ? 'brick' : 'planks';
  const top = 2 + floors * h;
  visual(x, 1.95, z, w + .7, .3, d + .7, 0x8d8a85, 0, 0, 'brick');           // foundation
  visual(x, 2.11, z, w - .3, .05, d - .3, 0x9c6f45, 0, 0, 'planks');          // wooden floor
  for (let f = 0; f < floors; f++) {
    const y = 2 + f * h;
    for (const s of [-1, 1]) {
      const fz = z + s * d/2, fx = x + s * w/2;
      for (const e of [-1, 1]) solid(x + e * (door/2 + side/2), y, fz, side, h, t, wallCol, tex);
      solid(x, y + 2.7, fz, door, h - 2.7, t, wallCol, tex);
      for (const e of [-1, 1]) visual(x + e * door/2, y + 1.35, fz, .16, 2.7, t + .14, TRIM);   // door frame
      visual(x, y + 2.75, fz, door + .34, .18, t + .16, TRIM);
      if (!f) {                                                              // awning and lamp
        visual(x, y + 3.05, fz + s * .65, door + 1.1, .12, 1.2, roofCol, 0, s * .22, 'shingle');
        visual(x + door/2 + .45, y + 2.2, fz + s * .3, .2, .32, .2, 0xffe27a);
      }
      solid(fx, y, z, t, 1.2, d - t, wallCol, tex);
      solid(fx, y + 2.5, z, t, h - 2.5, d - t, wallCol, tex);
      for (const e of [-1, 0, 1]) solid(fx, y + 1.2, z + e * (d/2 - d/10), t, 1.3, d/5, wallCol, tex);
      for (const e of [-1, 1]) {                                             // window frames and shutters
        const wz = z + e * d/5, ww = d/5;
        visual(fx, y + 1.2, wz, t + .3, .12, ww + .2, TRIM);
        visual(fx, y + 2.52, wz, t + .2, .12, ww + .2, TRIM);
        for (const k of [-1, 1]) {
          visual(fx, y + 1.86, wz + k * ww/2, t + .12, 1.32, .1, TRIM);
          visual(fx + s * .26, y + 1.86, wz + k * (ww/2 + .3), .09, 1.34, .42, roofCol, 0, 0, 'planks');
        }
      }
      for (const e of [-1, 1]) visual(x + e * w/2, y + h/2, fz, .5, h, .5, TRIM);   // corner posts
      visual(x, y + h - .1, fz, w + .3, .2, t + .16, TRIM);
      visual(fx, y + h - .1, z, t + .16, .2, d, TRIM);
    }
    if (f < floors - 1) {                              // next floor with a stairwell on the -x side
      const sx = x - w/2 + 1.3;
      solid((sx + 1.1 + x + w/2) / 2, y + h - .3, z, x + w/2 - sx - 1.1, .3, d - t, 0xb58a5a, 'planks');
      const rz0 = z - CELL/2;
      addCollider({ kind:'ramp', dir:2, base:y, rx0:sx - 1.1, rz0, x0:sx - 1.1, x1:sx + 1.1, z0:rz0, z1:rz0 + CELL, y0:y, y1:y + WALL_H });
      visual(sx, y + h/2 - .12, z, 2.2, .25, Math.hypot(CELL, h), 0x8a5f38, Math.PI, Math.atan2(h, CELL), 'planks');
      for (let i = 0; i < 9; i++) visual(sx, y + (i + .5) * h/9, rz0 + (i + .5) * CELL/9, 2.25, .14, CELL/9 + .04, 0xc99a66, 0, 0, 'planks');
    }
    // furniture and a rug
    const back = z - d/2 + .75, right = x + w/2 - .8;
    visual(x + .4, y + .15, z, w * .4, .03, d * .34, roofCol);
    solid(right - .1, y, z + .4, 1.1, .55, 2, 0x6e4a30, 'planks');                 // bed
    visual(right - .1, y + .64, z + .55, 1.02, .18, 1.6, pickOf(WALLS));
    visual(right - .1, y + .7, z - .35, .8, .18, .4, 0xffffff);
    visual(x - door/2 - .9, y + 1.1, back - .2, 1.3, 2.2, .35, FRAME, 0, 0, 'planks');   // shelf
    for (let i = 0; i < 9; i++) visual(x - door/2 - 1.35 + (i % 3) * .45, y + .55 + (i / 3 | 0) * .65, back - .04, .3, .4, .2, pickOf(WALLS));
    if (floors === 1) {
      visual(x - w/2 + 1.3, y + .9, z, 1.4, .1, 1.4, 0xc99a66, 0, 0, 'planks');      // table
      visual(x - w/2 + 1.3, y + .45, z, .2, .9, .2, FRAME);
      for (const s of [-1, 1]) { visual(x - w/2 + 1.3, y + .5, z + s, .55, .08, .55, FRAME); visual(x - w/2 + 1.3, y + .85, z + s * 1.24, .55, .65, .08, FRAME); }
    }
  }
  // Roof: eaves, then tiers you can walk up like a gable
  solid(x, top, z, w + 1, .35, d + 1, roofCol, 'shingle');
  visual(x, top, z, w + 1.12, .14, d + 1.12, TRIM);
  for (let i = 1; i <= 3; i++) {
    const depth = (d + 1) * (1 - i * .25);
    solid(x, top + .35 + (i - 1) * .4, z, w + 1 - i * .12, .4, depth, roofCol, 'shingle');
    for (const s of [-1, 1]) visual(x, top + .35 + (i - 1) * .4, z + s * depth/2, w + 1.02 - i * .12, .1, .14, TRIM);
  }
  visual(x, top + 1.62, z, w + .7, .14, .35, FRAME);                                  // ridge beam
  solid(x - w/2 + 1.2, top + .35, z - d/5, .8, 1.9, .8, 0x9a5a48, 'brick');           // chimney
  visual(x - w/2 + 1.2, top + 2.32, z - d/5, 1, .18, 1, 0x555555);
  solid(x + w/2 - 1.2, 2, z - d/2 + 1.2, 1.2, 1.1, 1.2, 0xb5793a, 'planks');   // crate
  chestSpots.push([x + w/2 - 1.2, floors > 1 ? 2 + h : 2, floors > 1 ? z + d/2 - 1.4 : z + d/2 - 1.2]);
}
/** Lookout tower with cross bracing, railing and a canopy. */
function tower(x, z) {
  for (const a of [-1, 1]) for (const b of [-1, 1]) solid(x + a*2, 2, z + b*2, .5, 9, .5, 0x8a5a2b, 'planks');
  const len = Math.hypot(4, 4), ang = Math.atan2(4, 4);
  for (const s of [-1, 1]) for (const y of [4.5, 8.5]) for (const k of [-1, 1]) {
    visual(x, y, z + s * 2, .18, .18, len, 0x6e4522, Math.PI/2, k * ang);
    visual(x + s * 2, y, z, .18, .18, len, 0x6e4522, 0, k * ang);
  }
  solid(x, 11, z, 5.5, .4, 5.5, 0xb5793a, 'planks');
  for (const s of [-1, 1]) {
    visual(x, 12.3, z + s * 2.65, 5.5, .14, .14, FRAME); visual(x + s * 2.65, 12.3, z, .14, .14, 5.5, FRAME);
    for (let i = -2; i <= 2; i++) { visual(x + i * 1.32, 11.85, z + s * 2.65, .12, .9, .12, FRAME); visual(x + s * 2.65, 11.85, z + i * 1.32, .12, .9, .12, FRAME); }
    for (const k of [-1, 1]) visual(x + s * 2.4, 12.7, z + k * 2.4, .18, 2.6, .18, FRAME);
    visual(x, 14.35, z + s * 1.5, 6, .16, 3.2, 0x8c3b2a, 0, s * .28, 'shingle');
  }
  chestSpots.push([x, 11.4, z]);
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
      if (k === 4 && i % 3 === 0) return house(x, z, 16, 13, pickOf(WALLS), pickOf(ROOFS), 2);
      if (k === 5) return;
      house(x, z, rand(8, 12) | 0, rand(8, 11) | 0, pickOf(WALLS), pickOf(ROOFS), Math.random() < .4 ? 2 : 1);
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
  ['weapon', 'potion', 'mats'].forEach((t, i) => spawnLoot(ch.pos.x + (i - 1) * .9, ch.pos.z + .9, t, undefined, ch.pos.y));
}

// ---------------- Loot ----------------
const LOOT_COL = { weapon:0xffd83b, potion:0x2a9dff, mats:0xc98b4a };
function spawnLoot(x, z, type, slot = Math.random() * 3 | 0, atY) {
  const g = new THREE.Group(), body = new THREE.Group();
  if (type === 'weapon') body.add(gunModel(slot + 1));
  else if (type === 'potion') { box(body, .4, .5, .4, 0x2a9dff); box(body, .18, .18, .18, 0xffffff, 0, .34); }
  else for (let i = 0; i < 3; i++) box(body, .9, .14, .22, 0xc98b4a, 0, i * .16, 0).rotation.y = i * .5;
  body.scale.setScalar(1.3);
  g.add(body);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, 2.6, 6),
    new THREE.MeshBasicMaterial({ color:LOOT_COL[type], transparent:true, opacity:.4, depthWrite:false }));
  beam.position.y = 1.1; g.add(beam);
  const y = atY === undefined ? groundAt(x, z) : floorBelow(x, atY, z);
  g.position.set(x, y + .6, z);
  world.add(g);
  loot.push({ type, slot, g, body, pos:g.position });
}
function removeLoot(l) {
  world.remove(l.g);
  l.g.children.at(-1).geometry.dispose(); l.g.children.at(-1).material.dispose();
  loot.splice(loot.indexOf(l), 1);
}
function makeLoot() {
  const types = ['weapon', 'potion', 'mats'];
  for (let i = 0; i < 330; i++) {
    let x, z;
    if (i < 120) { const p = POIS[i % POIS.length]; x = p.x + rand(-28, 28); z = p.z + rand(-28, 28); }
    else do { x = rand(-330, 330); z = rand(-330, 330); } while (groundAt(x, z) < .5 || Math.hypot(x, z) > 345);
    spawnLoot(x, z, types[i % 3]);
  }
}
function updateLoot(t) {
  for (let i = loot.length - 1; i >= 0; i--) {
    const l = loot[i];
    l.body.rotation.y = t * 1.5 + i;
    l.body.position.y = Math.sin(t * 2.5 + i) * .12;
    for (const a of actors) {
      if (!a.alive || Math.hypot(a.pos.x - l.pos.x, a.pos.z - l.pos.z) > 1.5 || Math.abs(a.pos.y + .6 - l.pos.y) > 2) continue;
      if (l.type === 'potion') { if (a.potions >= 3) continue; a.potions++; }
      else if (l.type === 'mats') { if (a.mats >= 999) continue; a.mats = Math.min(999, a.mats + 30); }
      else {
        const w = a.guns[l.slot];
        w.reserve += WEAPONS[l.slot].mag * 2;
        w.tier = Math.min(3, w.tier + 1);
      }
      if (a.isPlayer) {
        sfx('pickup');
        flash(l.type === 'potion' ? '+1 SHIELD POTION' : l.type === 'mats' ? '+30 WOOD'
          : `${WEAPONS[l.slot].name} ★${a.guns[l.slot].tier} + AMMO`, 1, 18);
      }
      removeLoot(l);
      break;
    }
  }
}

