const $ = id => document.getElementById(id);
// ---------------- Constants ----------------
const HALF = 400;             // island spans -HALF..HALF
const TSTEP = 4;              // terrain vertex spacing
const TN = HALF * 2 / TSTEP;  // terrain quads per side
const CELL = 4.5, WALL_H = 3.6, ROOF_H = 1.8;   // building grid
const COST = 10, BUILD_HP = 150;
const HASH = 8;               // collision spatial hash cell size
const CHUNK = 100;            // instancing chunk size, for frustum culling
const WEAPONS = [
  { name:'AR',      mag:30, rate:.16,  dmg:30, pellets:1, spread:.012, reload:2.1, near:80, far:300, auto:true,  kick:.009 },
  { name:'SHOTGUN', mag:5,  rate:.9,   dmg:12, pellets:9, spread:.052, reload:3.0, near:10, far:40,  auto:false, kick:.05 },
  { name:'SMG',     mag:35, rate:.075, dmg:16, pellets:1, spread:.022, reload:1.8, near:25, far:90,  auto:true,  kick:.005 }
];
// Inventory slots: 0 pickaxe, 1-3 guns, 4 shield potion
const PICK = 0;
const POIS = [
  { name:'Middle Mart',  x:0,    z:0 },     { name:'Rusty Roofs',  x:-200, z:-180 },
  { name:'Palm Depot',   x:190,  z:-150 },  { name:'Lookout Farm', x:20,   z:210 },
  { name:'Neon Square',  x:-230, z:60 },    { name:'Frosty Docks', x:235,  z:80 },
  { name:'Crate Yard',   x:40,   z:-255 },  { name:'Quiet Acres',  x:-150, z:235 },
  { name:'Tall Pines',   x:170,  z:230 },   { name:'Dusty Diner',  x:-60,  z:-90 }
];
const ROADS = [[0,9],[9,1],[0,2],[0,3],[0,4],[0,5],[2,6],[3,7],[3,8],[4,1],[5,8],[6,1]];
const BOT_A = ['NoScope','Crumb','Wifi','Sir','Bush','Toasted','Pixel','Soup','Ramp','Grass','Drip','AFK','Sweaty','Nap','Turbo','Mega'];
const BOT_B = ['Nana','Goblin','Warrior','Lagger','Camper','Sock','Pigeon','Enjoyer','Rat','Toucher','Duck','Kevin','Pete','Time','Llama','Gremlin'];

// Original outfits. hat: cap | helmet | hood | hair | beanie | horns
const SKINS = [
  { name:'Rookie Blue', skin:0xf0b88a, hair:0x4a2c17, top:0x2563eb, pants:0x1e293b, shoes:0xf1f5f9, accent:0xffd83b, hat:'cap' },
  { name:'Night Shift', skin:0x8d5a3b, hair:0x111111, top:0x1f2430, pants:0x11141c, shoes:0x333844, accent:0x22d3ee, hat:'hood' },
  { name:'Lava Lynx',   skin:0xd99a6c, hair:0xe0461f, top:0xb91c1c, pants:0x2b1b1b, shoes:0x111111, accent:0xff9d2e, hat:'hair' },
  { name:'Moss Ranger', skin:0xc68a5e, hair:0x3b2a14, top:0x4d6b2f, pants:0x3a3a24, shoes:0x5b3a1e, accent:0xc2a86b, hat:'helmet' },
  { name:'Bubblegum',   skin:0xffd2b3, hair:0xff6fb5, top:0xf9a8d4, pants:0x7c3aed, shoes:0xffffff, accent:0x67e8f9, hat:'hair' },
  { name:'Frostbite',   skin:0xe8c4a8, hair:0xdbeafe, top:0xe2e8f0, pants:0x3b82a6, shoes:0x1e3a5f, accent:0x38bdf8, hat:'beanie' },
  { name:'Gold Rush',   skin:0xa86f47, hair:0x1a1a1a, top:0xeab308, pants:0x292524, shoes:0xfacc15, accent:0xfff3b0, hat:'cap' },
  { name:'Void Imp',    skin:0x7c6ca8, hair:0x1b0f33, top:0x2e1065, pants:0x170b2e, shoes:0x0f0720, accent:0xc084fc, hat:'horns' }
];

// ---------------- Settings and keybinds (saved in localStorage) ----------------
const BINDS = [
  ['forward','Move forward','KeyW'], ['back','Move back','KeyS'], ['left','Strafe left','KeyA'], ['right','Strafe right','KeyD'],
  ['jump','Jump / mantle','Space'], ['sprint','Sprint','ShiftLeft'], ['crouch','Crouch / slide','ControlLeft'],
  ['fire','Fire / place / select','Mouse0'], ['aim','Aim down sights','Mouse2'], ['reload','Reload','KeyR'], ['use','Use / open chest','KeyE'],
  ['pickaxe','Harvesting tool','Digit1'], ['slot1','Item slot 1','Digit2'], ['slot2','Item slot 2','Digit3'],
  ['slot3','Item slot 3','Digit4'], ['slot4','Item slot 4','Digit5'], ['slot5','Item slot 5','Digit6'], ['inventory','Inventory','Tab'],
  ['build','Build / combat toggle','KeyQ'], ['wall','Wall','KeyZ'], ['floor','Floor','KeyX'], ['stairs','Stairs','KeyC'], ['roof','Roof','KeyV'],
  ['edit','Edit / confirm edit','KeyG'], ['reset','Reset edit','Mouse2'], ['material','Change material (building)','Mouse2'], ['map','Map','KeyM']
];
const DEFAULTS = { sens:1, ads:.65, fov:75, volume:.5, shadows:true, turbo:true, releaseConfirm:false, toggleCrouch:false,
  fullscreen:true, autoRes:true, showFps:false, rawMouse:true, skin:0, binds:Object.fromEntries(BINDS.map(b => [b[0], b[2]])) };
let cfg = structuredClone(DEFAULTS);
try {
  const saved = JSON.parse(localStorage.getItem('squall-cfg'));
  if (saved) cfg = { ...cfg, ...saved, binds:{ ...cfg.binds, ...saved.binds } };
} catch { /* storage unavailable: use defaults */ }
const save = () => { try { localStorage.setItem('squall-cfg', JSON.stringify(cfg)); } catch {} };
const keyName = c => c.replace(/^Key|^Digit/, '').replace('Mouse0', 'Left Click').replace('Mouse1', 'Middle Click')
  .replace('Mouse2', 'Right Click').replace('Mouse3', 'Mouse 4').replace('Mouse4', 'Mouse 5')
  .replace('ControlLeft', 'L Ctrl').replace('ShiftLeft', 'L Shift');

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------- Renderer, scene, lights ----------------
const renderer = new THREE.WebGLRenderer({ antialias:true, powerPreference:'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = cfg.shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbfe3ff, 200, 650);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, .1, 1500);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

scene.add(new THREE.HemisphereLight(0xdcefff, 0x55704a, 1.6));
const sun = new THREE.DirectionalLight(0xfff1d0, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left:-60, right:60, top:60, bottom:-60, near:1, far:250 });
sun.shadow.bias = -.0005; sun.shadow.normalBias = .05;
scene.add(sun, sun.target);
const SUN_DIR = V(.5, .8, .35).normalize();

// Gradient sky dome with a sun disc. It follows the camera.
const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 24, 12), new THREE.ShaderMaterial({
  side:THREE.BackSide, depthWrite:false, fog:false,
  uniforms:{ sunDir:{ value:SUN_DIR } },
  vertexShader:'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader:`uniform vec3 sunDir; varying vec3 d;
    void main(){ vec3 c=mix(vec3(.75,.89,1.),vec3(.18,.5,.95),clamp(d.y*1.8,0.,1.));
    float s=max(dot(normalize(d),sunDir),0.); c+=vec3(1.,.9,.6)*(pow(s,900.)*2.+pow(s,20.)*.2);
    gl_FragColor=vec4(c,1.); }`
}));
scene.add(sky);

// ---------------- Shared geometry and materials ----------------
const BOX = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map();
function mat(color) {
  if (!matCache.has(color)) matCache.set(color, new THREE.MeshLambertMaterial({ color, flatShading:true }));
  return matCache.get(color);
}
function box(parent, w, h, d, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(BOX, mat(color));
  m.scale.set(w, h, d); m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
