// ============================================================================
// SCENERY: street lamps, parked cars, grass, flowers, bushes and water motion.
// ============================================================================
let tufts = [], sea;

/** Lamps along the roads and cars parked around town. Uses the building batches. */
function makeStreets() {
  for (const [i, j] of ROADS) {
    const a = POIS[i], b = POIS[j], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
    for (let d = 36, n = 0; d < len - 36; d += 26, n++) {
      const s = n % 2 ? 1 : -1, x = a.x + ux * d - uz * s * 5.5, z = a.z + uz * d + ux * s * 5.5, y = groundAt(x, z);
      if (y < .7) continue;
      solid(x, y - .2, z, .24, 4.4, .24, 0x3b424d);
      [...colliders].at(-1).harvest = 'metal';
      visual(x + uz * s * .45, y + 4.15, z - ux * s * .45, .5, .22, .5, 0x3b424d);
      visual(x + uz * s * .45, y + 3.98, z - ux * s * .45, .34, .14, .34, 0xffe9a0);
    }
  }
  for (const p of POIS) for (let k = 0; k < 2; k++) {
    for (let tries = 0; tries < 20; tries++) {
      const x = p.x + rand(-29, 29), z = p.z + rand(-29, 29);
      if ([...nearby(x, z, 4)].some(c => c.x0 < x+4 && c.x1 > x-4 && c.z0 < z+4 && c.z1 > z-4)) continue;
      car(x, z, pickOf([0xd83a3a, 0x2f7be0, 0xf2c230, 0x3fb56b, 0xe9edf2, 0x8e5bd0]));
      break;
    }
  }
}
function car(x, z, color) {
  const before = new Set(colliders);
  solid(x, 2.35, z, 2.1, .75, 4.2, color);
  solid(x, 3.1, z + .3, 1.9, .7, 2.1, 0x9fd6f5);
  for (const c of colliders) if (!before.has(c)) c.harvest = 'metal';
  visual(x, 3.86, z + .3, 1.98, .14, 2.18, color);
  for (const s of [-1, 1]) {
    for (const k of [-.72, .3, 1.32]) visual(x + s * .95, 3.45, z + k, .1, .72, .12, color);
    for (const k of [-1.35, 1.35]) { visual(x + s * 1.02, 2.4, z + k, .3, .78, .78, 0x1c1e24); visual(x + s * 1.19, 2.4, z + k, .06, .36, .36, 0xc8ced8); }
    visual(x + s * .65, 2.82, z - 2.12, .42, .2, .06, 0xfff2b0);
    visual(x + s * .7, 2.82, z + 2.12, .42, .2, .06, 0xff3b30);
  }
  for (const s of [-1, 1]) visual(x, 2.48, z + s * 2.14, 2.2, .24, .2, 0x2b2f38);
}

/** A clump of crossed blades, lit like the ground (normals point up). */
function tuftGeo() {
  const pos = [], col = [];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = .06 + (i % 4) * .09, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = .28 + (i % 3) * .11, wx = Math.cos(a + 1.6) * .045, wz = Math.sin(a + 1.6) * .045;
    pos.push(x - wx, 0, z - wz,  x + wx, 0, z + wz,  x + Math.cos(a) * .14, h, z + Math.sin(a) * .14);
    col.push(.62,.62,.62, .62,.62,.62, 1,1,1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  return g;
}
const TUFT = tuftGeo(), PETAL = new THREE.IcosahedronGeometry(.09, 0).translate(0, .34, 0), BUSH = new THREE.IcosahedronGeometry(.7, 1);
shared.add(TUFT).add(PETAL).add(BUSH);
const tuftMat = new THREE.MeshLambertMaterial({ color:0x86d65c, vertexColors:true, side:THREE.DoubleSide });

function makeScenery() {
  const grass = new Map(), flowers = new Map(), bushes = new Map();
  const open = (x, z) => { const h = groundAt(x, z); return h > .7 && h < 15.5 && roadDist(x, z) > 5.5; };
  const put = (map, x, z, s, sink = .02) => group(map, chunkKey(x, z)).push({ pos:V(x, groundAt(x, z) - sink, z), scale:V(s, s, s), rot:rand(0, 6) });
  for (let n = 0; n < 17000; n++) { const x = rand(-340, 340), z = rand(-340, 340); if (open(x, z)) put(grass, x, z, rand(.8, 1.5)); }
  const hues = [0xffffff, 0xffd83b, 0xff7fb0, 0x8fb8ff];
  for (let n = 0; n < 420; n++) {                        // flower patches
    const x = rand(-330, 330), z = rand(-330, 330), c = hues[n % hues.length];
    for (let k = 0; k < 7; k++) { const fx = x + rand(-1.6, 1.6), fz = z + rand(-1.6, 1.6); if (open(fx, fz)) put(flowers, fx, fz, rand(.8, 1.3), .08); }
    for (const items of flowers.values()) for (const it of items) it.color ??= c;
  }
  for (let n = 0; n < 800; n++) { const x = rand(-340, 340), z = rand(-340, 340); if (open(x, z) && clearSpot(x, z, 1)) put(bushes, x, z, rand(.6, 1.2), -.15); }

  tufts = [];
  const scatter = (map, geo, material, far) => {
    for (const items of map.values()) {
      const m = instanceMesh(geo, material, items);
      m.castShadow = false;
      if (items[0].color !== undefined) items.forEach((it, i) => m.setColorAt(i, new THREE.Color(it.color)));
      tufts.push({ m, far, x:m.boundingSphere.center.x, z:m.boundingSphere.center.z });
    }
  };
  scatter(grass, TUFT, tuftMat, 130);
  scatter(flowers, PETAL, mat(0xfefefe), 130);
  scatter(bushes, BUSH, mat(0x3f9a45), 320);
}

/** Hide far-off ground clutter and drift the water. */
let waterTime = 0;
function updateScenery(dt) {
  waterTime += dt;
  for (const t of tufts) t.m.visible = Math.hypot(t.x - camera.position.x, t.z - camera.position.z) < t.far;
  if (sea) { sea.material.map.offset.set(waterTime * .012, waterTime * .007); sea.position.y = -.7 + Math.sin(waterTime * .8) * .08; }
}
const seaMat = new THREE.MeshLambertMaterial({ color:0x39b4ea, map:canvasTexture((g, s) => {
  g.fillStyle = gray(225); g.fillRect(0, 0, s, s);
  g.lineWidth = 3;
  for (let i = 0; i < 26; i++) { g.strokeStyle = gray(i % 2 ? 255 : 195, .9); const x = rand(0, s), y = rand(0, s); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 9, y - 6, x + 20, y); g.stroke(); }
}) });
seaMat.map.repeat.set(120, 120);
