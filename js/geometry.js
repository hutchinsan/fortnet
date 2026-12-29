// ============================================================================
// GEOMETRY + TEXTURES: procedural canvas textures, rounded shapes, and a
// batcher that welds lots of boxes into one mesh (way fewer draw calls).
// ============================================================================

/** Grayscale-ish texture painted on a canvas; vertex/material colours tint it. */
function canvasTexture(paint, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  paint(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}
const gray = (v, a = 1) => `rgba(${v},${v},${v},${a})`;
function speckle(g, s, n, lo, hi, size = 2) {
  for (let i = 0; i < n; i++) { g.fillStyle = gray(rand(lo, hi) | 0, .5); g.fillRect(rand(0, s), rand(0, s), size, size); }
}
/** Horizontal boards with seams, grain and nails. */
function paintPlanks(g, s, rows = 4) {
  const h = s / rows;
  for (let r = 0; r < rows; r++) {
    g.fillStyle = gray(rand(215, 250) | 0); g.fillRect(0, r * h, s, h);
    for (let i = 0; i < 9; i++) { g.fillStyle = gray(150, .22); g.fillRect(rand(-20, s), r * h + rand(3, h - 3), rand(14, 55), 1); }
    g.fillStyle = gray(90, .75); g.fillRect(0, r * h, s, 2);
    g.fillStyle = gray(255, .8); g.fillRect(0, r * h + 2, s, 1);
    const joint = rand(12, s - 12);
    g.fillStyle = gray(90, .7); g.fillRect(joint, r * h, 2, h);
    g.fillStyle = gray(70, .8);
    for (const dx of [-6, 7]) g.fillRect(joint + dx, r * h + h / 2 - 1, 3, 3);
  }
}
const TEX = {
  plain:canvasTexture((g, s) => speckle(g, s, 500, 205, 255, 3)),
  planks:canvasTexture(paintPlanks),
  cracked:canvasTexture((g, s) => {
    paintPlanks(g, s);
    g.strokeStyle = gray(40, .85); g.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      let x = rand(10, s - 10), y = rand(10, s - 10);
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 4; k++) g.lineTo(x += rand(-18, 18), y += rand(-14, 14));
      g.stroke();
    }
  }),
  brick:canvasTexture((g, s) => {
    g.fillStyle = gray(170); g.fillRect(0, 0, s, s);
    const h = s / 6, w = s / 3;
    for (let r = 0; r < 6; r++) for (let c = -1; c < 3; c++) {
      g.fillStyle = gray(rand(215, 255) | 0); g.fillRect(c * w + (r % 2) * w / 2 + 2, r * h + 2, w - 3, h - 3);
    }
    speckle(g, s, 250, 170, 235);
  }),
  shingle:canvasTexture((g, s) => {
    const h = s / 5, w = s / 6;
    for (let r = 0; r < 5; r++) for (let c = -1; c < 7; c++) {
      const x = c * w + (r % 2) * w / 2;
      g.fillStyle = gray(rand(195, 250) | 0); g.fillRect(x, r * h, w, h);
      g.fillStyle = gray(100, .8); g.fillRect(x, r * h, 2, h);
      g.fillStyle = gray(90, .7); g.fillRect(x, r * h + h - 4, w, 4);
    }
  }),
  grass:canvasTexture((g, s) => {
    speckle(g, s, 900, 190, 255, 3);
    g.strokeStyle = gray(170, .45);
    for (let i = 0; i < 260; i++) { const x = rand(0, s), y = rand(0, s); g.beginPath(); g.moveTo(x, y); g.lineTo(x + rand(-2, 2), y - rand(3, 7)); g.stroke(); }
  })
};

/** Box with rounded edges, built once and scaled per use. */
function roundedBox(r = .18, seg = 4) {
  const g = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg), p = g.attributes.position, n = g.attributes.normal;
  const v = V(), inner = V(), lim = .5 - r;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    inner.set(clamp(v.x, -lim, lim), clamp(v.y, -lim, lim), clamp(v.z, -lim, lim));
    v.sub(inner).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    v.multiplyScalar(r).add(inner);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/**
 * Collects transformed geometry into one vertex-coloured BufferGeometry.
 * Box UVs follow real size, so textures never look stretched.
 */
class Batch {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; }
  add(geo, matrix, color, size, density = .5) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    const c = new THREE.Color(color), nm = new THREE.Matrix3().getNormalMatrix(matrix), v = V();
    for (let i = 0; i < p.count; i++) {
      if (size) {                                   // project by face direction, in world units
        const x = p.getX(i) * size.x, y = p.getY(i) * size.y, z = p.getZ(i) * size.z;
        const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
        if (ax >= ay && ax >= az) this.uv.push(z * density, y * density);
        else if (ay >= az) this.uv.push(x * density, z * density);
        else this.uv.push(x * density, y * density);
      } else this.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      v.fromBufferAttribute(p, i).applyMatrix4(matrix); this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); this.nor.push(v.x, v.y, v.z);
      this.col.push(c.r, c.g, c.b);
    }
    g.dispose();
  }
  /** Shortcut: an axis-aligned (or rotated) box by centre and size. */
  box(x, y, z, w, h, d, color, rot = 0, pitch = 0) {
    const size = V(w, h, d);
    const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, rot, 0, 'YXZ')), size);
    this.add(BOX, m, color, size);
  }
  build() {
    const g = new THREE.BufferGeometry();
    for (const [name, data, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['uv', this.uv, 2]])
      g.setAttribute(name, new THREE.Float32BufferAttribute(data, n));
    g.computeBoundingSphere();
    return g;
  }
}
/** One shared vertex-coloured material per texture. */
const surfaceCache = new Map();
function surface(tex) {
  if (!surfaceCache.has(tex)) surfaceCache.set(tex, new THREE.MeshLambertMaterial({ map:TEX[tex], vertexColors:true }));
  return surfaceCache.get(tex);
}
