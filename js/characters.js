// ============================================================================
// ACTORS: jointed human characters shared by the player, bots and the lobby.
// ============================================================================
const skinMat = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:.72, metalness:.04 });
const PRIM = {
  box:roundedBox(.14, 3),
  ball:new THREE.SphereGeometry(.5, 18, 14),
  tube:new THREE.CylinderGeometry(.5, .41, 1, 16),
  cone:new THREE.ConeGeometry(.5, 1, 12),
  ring:new THREE.TorusGeometry(.5, .09, 8, 20).rotateX(Math.PI / 2)
};
/** Merge [shape, color, x,y,z, w,h,d, rz, rx] parts into one vertex-coloured geometry (one draw call). */
function merge(parts) {
  const batch = new Batch(), e = new THREE.Euler(), m = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (const [shape, color, x, y, z, w, h, d, rz = 0, rx = 0] of parts)
    batch.add(PRIM[shape], m.compose(V(x, y, z), q.setFromEuler(e.set(rx, 0, rz)), V(w, h, d)), color);
  return batch.build();
}
const shade = (hex, l) => new THREE.Color(hex).offsetHSL(0, 0, l).getHex();
const skinCache = new Map();
function skinGeos(k) {
  if (skinCache.has(k)) return skinCache.get(k);
  const hat = {
    cap:   [['ball',k.accent, 0,.3,.015, .35,.21,.36], ['box',k.accent, 0,.3,-.19, .24,.03,.18, 0,-.08], ['ball',shade(k.accent,-.2), 0,.405,.015, .05,.035,.05], ['ball',k.hair, 0,.2,.12, .28,.2,.12]],
    helmet:[['ball',k.pants, 0,.29,.01, .41,.3,.42], ['ring',k.accent, 0,.27,.01, .43,.3,.44], ['box',shade(k.pants,.1), 0,.38,-.15, .1,.07,.07], ['box',0x222222, -.17,.14,-.02, .02,.2,.03], ['box',0x222222, .17,.14,-.02, .02,.2,.03]],
    hood:  [['ball',k.top, 0,.25,.06, .43,.44,.4], ['ball',shade(k.top,-.08), 0,.06,.17, .3,.24,.16], ['box',k.accent, 0,.205,-.158, .23,.055,.025]],
    hair:  [['ball',k.hair, 0,.28,.045, .37,.3,.37], ['ball',k.hair, 0,.1,.15, .27,.38,.17], ['ball',k.hair, -.07,.34,-.1, .2,.1,.14, .35], ['ball',k.hair, .09,.33,-.09, .16,.09,.13, -.4], ['ball',k.accent, 0,.22,.2, .09,.09,.09], ['ball',k.hair, 0,.06,.25, .11,.3,.1, 0,-.35]],
    beanie:[['ball',k.accent, 0,.3,.01, .37,.31,.38], ['ring',shade(k.accent,-.15), 0,.29,.01, .37,.6,.38], ['ball',k.hair, 0,.48,.01, .11,.11,.11]],
    horns: [['ball',k.hair, 0,.28,.02, .35,.22,.36], ['cone',k.accent, -.13,.45,0, .08,.22,.08,.45], ['cone',k.accent, .13,.45,0, .08,.22,.08,-.45]]
  }[k.hat];
  const dark = 0x20242c, lip = shade(k.skin, -.22), eyes = [];
  for (const s of [-1, 1]) eyes.push(
    ['ball',0xffffff, s*.066,.213,-.141, .065,.045,.035], ['ball',k.accent, s*.064,.212,-.157, .034,.036,.014],
    ['ball',0x101010, s*.064,.212,-.163, .018,.022,.008], ['ball',0xffffff, s*.058,.219,-.167, .008,.008,.004],
    ['box',k.hair, s*.068,.258,-.152, .082,.018,.022, s*-.1], ['box',shade(k.skin,-.1), s*.066,.236,-.155, .07,.01,.014],
    ['ball',k.skin, s*.157,.19,.005, .05,.095,.07], ['ball',lip, s*.166,.19,.0, .025,.045,.03]);
  const geos = {
    hips:  merge([['box',k.pants, 0,0,0, .35,.2,.24], ['box',dark, 0,.09,0, .37,.055,.26], ['box',k.accent, 0,.09,-.132, .07,.05,.02],
                  ['box',shade(k.pants,-.08), -.19,-.02,.02, .06,.13,.12], ['box',shade(k.pants,-.08), .19,-.02,.02, .06,.13,.12], ['box',dark, .2,-.14,-.01, .05,.18,.09]]),
    torso: merge([['tube',k.top, 0,.17,0, .35,.3,.235], ['box',k.top, 0,.36,0, .46,.27,.27], ['ball',k.top, 0,.47,0, .5,.17,.265],
                  ['ball',k.top, -.11,.37,-.075, .23,.18,.16], ['ball',k.top, .11,.37,-.075, .23,.18,.16],
                  ['box',shade(k.top,-.12), 0,.28,-.14, .025,.42,.02], ['box',k.accent, 0,.43,-.15, .03,.05,.018],
                  ['box',k.accent, -.11,.38,-.152, .1,.07,.02], ['box',shade(k.top,-.1), -.09,.16,-.12, .11,.09,.02], ['box',shade(k.top,-.1), .09,.16,-.12, .11,.09,.02],
                  ['ring',shade(k.top,-.14), 0,.535,0, .19,.4,.17], ['ring',dark, 0,.06,0, .36,.3,.25],
                  ['box',dark, -.13,.38,-.133, .05,.34,.03], ['box',dark, .13,.38,-.133, .05,.34,.03],
                  ['box',k.pants, 0,.31,.18, .27,.36,.11], ['box',shade(k.pants,.09), 0,.23,.243, .19,.15,.035], ['box',k.accent, 0,.45,.185, .28,.12,.13],
                  ['box',dark, 0,.42,.255, .05,.06,.02], ['tube',k.accent, 0,.535,.18, .085,.29,.085, Math.PI/2], ['box',shade(k.pants,-.1), -.155,.24,.17, .06,.16,.08], ['box',shade(k.pants,-.1), .155,.24,.17, .06,.16,.08]]),
    head:  merge([['tube',k.skin, 0,.03,0, .12,.13,.12], ['ball',k.skin, 0,.2,0, .31,.34,.32], ['ball',k.skin, 0,.13,-.035, .24,.2,.24],
                  ['ball',k.skin, 0,.172,-.163, .048,.065,.062], ['ball',lip, 0,.112,-.148, .085,.024,.028], ['ball',shade(lip,-.15), 0,.114,-.158, .065,.006,.012], ...eyes, ...hat]),
    upArm: merge([['ball',k.top, 0,-.01,0, .17,.17,.17], ['tube',k.top, 0,-.16,0, .135,.32,.135], ['ring',k.accent, 0,-.1,0, .13,.35,.13]]),
    foreArm: merge([['ball',k.top, 0,0,0, .115,.115,.115], ['tube',k.top, 0,-.07,0, .112,.14,.112], ['tube',k.skin, 0,-.19,0, .092,.22,.092],
                    ['tube',dark, 0,-.27,0, .098,.07,.098], ['box',k.accent, 0,-.27,-.046, .045,.04,.015],
                    ['box',dark, 0,-.335,0, .1,.1,.072], ['box',k.skin, 0,-.395,-.012, .092,.05,.05], ['ball',k.skin, -.052,-.345,-.035, .038,.075,.04, -.4]]),
    thigh: merge([['ball',k.pants, 0,0,0, .22,.22,.22], ['tube',k.pants, 0,-.22,0, .215,.45,.215], ['box',shade(k.pants,-.08), 0,-.22,-.096, .12,.14,.04]]),
    shin:  merge([['ball',k.pants, 0,0,0, .172,.172,.172], ['tube',k.pants, 0,-.18,0, .168,.36,.168], ['box',dark, 0,-.04,-.082, .13,.13,.05],
                  ['box',k.shoes, 0,-.34,0, .18,.13,.19], ['ring',k.accent, 0,-.29,0, .172,.4,.18]]),
    foot:  merge([['box',k.shoes, 0,-.01,-.055, .155,.11,.29], ['box',shade(k.shoes,-.18), 0,.0,-.175, .14,.085,.07], ['box',0x1c1c1c, 0,-.065,-.055, .17,.035,.31],
                  ['box',0xffffff, 0,.048,-.09, .08,.012,.025], ['box',0xffffff, 0,.052,-.045, .08,.012,.025]])
  };
  Object.values(geos).forEach(g => shared.add(g));
  skinCache.set(k, geos);
  return geos;
}
const gunCache = [];
/** Item models by slot: 0 pickaxe, 1 AR, 2 shotgun, 3 SMG, 4 potion. */
function gunModel(slot) {
  if (!gunCache[slot]) {
    const dark = 0x2b2f38, tan = 0xc98b4a;
    gunCache[slot] = merge([
      [['tube',0x8a5a2b, 0,0,-.25, .06,.88,.06, 0,Math.PI/2], ['tube',dark, 0,0,.1, .072,.2,.072, 0,Math.PI/2], ['ball',tan, 0,0,.2, .08,.08,.08],
       ['box',0x9aa0a8, 0,0,-.67, .08,.18,.12], ['box',0xb9c0ca, 0,.19,-.66, .055,.22,.085], ['box',0xb9c0ca, 0,-.19,-.66, .055,.22,.085],
       ['cone',0xe2e7ee, 0,.35,-.65, .055,.13,.085], ['cone',0xe2e7ee, 0,-.35,-.65, .055,.13,.085, Math.PI], ['ring',0xffd83b, 0,0,-.58, .085,.3,.085, 0,Math.PI/2]],
      [['box',dark, 0,0,-.15, .08,.12,.55], ['tube',0x555c6b, 0,.02,-.62, .045,.42,.045, 0,Math.PI/2], ['tube',dark, 0,.02,-.85, .065,.09,.065, 0,Math.PI/2],
       ['box',tan, 0,-.01,-.48, .09,.095,.22], ['box',tan, 0,-.14,-.23, .058,.21,.11, 0,-.25], ['box',dark, 0,.08,-.3, .03,.04,.34],
       ['tube',dark, 0,.13,-.12, .065,.17,.065, 0,Math.PI/2], ['ball',0x66ccff, 0,.13,-.205, .05,.05,.015], ['box',dark, 0,-.01,.2, .07,.14,.22], ['box',tan, 0,-.01,.32, .075,.16,.04], ['box',dark, 0,-.11,.01, .05,.15,.07, 0,.3]],
      [['box',0x7a3f20, 0,-.03,.15, .08,.12,.32, 0,-.12], ['box',dark, 0,0,-.11, .09,.11,.3], ['tube',dark, 0,.035,-.52, .062,.56,.062, 0,Math.PI/2],
       ['tube',0x555c6b, 0,-.025,-.48, .048,.48,.048, 0,Math.PI/2], ['box',tan, 0,-.035,-.42, .1,.085,.2], ['box',0xffd83b, 0,.03,-.11, .096,.02,.18], ['ball',0xffd83b, 0,.075,-.76, .02,.025,.02], ['box',dark, 0,-.11,.03, .045,.12,.06, 0,.3]],
      [['box',0x3e6bb5, 0,0,-.14, .095,.14,.36], ['box',dark, 0,.08,-.14, .06,.035,.3], ['tube',dark, 0,.02,-.4, .05,.18,.05, 0,Math.PI/2], ['tube',0x555c6b, 0,.02,-.47, .068,.06,.068, 0,Math.PI/2],
       ['box',dark, 0,-.17,-.19, .05,.24,.07], ['box',dark, 0,-.11,.0, .05,.13,.07, 0,.3], ['box',dark, 0,-.09,-.33, .045,.09,.05], ['box',dark, 0,.0,.12, .025,.025,.18], ['box',dark, 0,-.05,.21, .05,.13,.03]],
      [['tube',0x2a9dff, 0,.02,-.05, .2,.22,.2], ['ball',0x2a9dff, 0,.13,-.05, .2,.1,.2], ['tube',0xcfe9ff, 0,.19,-.05, .085,.07,.085], ['tube',0x8a5a2b, 0,.245,-.05, .1,.05,.1], ['ring',0xffffff, 0,.0,-.05, .21,.5,.21]]
    ][slot]);
    shared.add(gunCache[slot]);
  }
  const m = new THREE.Mesh(gunCache[slot], skinMat);
  m.castShadow = true;
  return m;
}
function makeModel(skin) {
  const g = skinGeos(skin), meshes = [];
  const joint = (parent, x, y, z, geo) => {
    const j = new THREE.Group(); j.position.set(x, y, z); parent.add(j);
    if (geo) { const m = new THREE.Mesh(geo, skinMat); m.castShadow = true; j.add(m); meshes.push(m); }
    return j;
  };
  const root = new THREE.Group(), body = joint(root, 0, 0, 0), hips = joint(body, 0, .98, 0, g.hips);
  const spine = joint(hips, 0, .06, 0, g.torso), head = joint(spine, 0, .55, 0, g.head);
  const leg = x => { const thigh = joint(hips, x, -.02, 0, g.thigh); const shin = joint(thigh, 0, -.46, 0, g.shin); return { thigh, shin, foot:joint(shin, 0, -.42, 0, g.foot) }; };
  const arm = x => { const up = joint(spine, x, .46, 0, g.upArm); return { up, fore:joint(up, 0, -.31, 0, g.foreArm), x }; };
  const gunPivot = joint(spine, .15, .36, 0);      // weapon pitches around the shoulder
  const hand = joint(gunPivot, 0, 0, -.32);
  body.scale.set(.82, .92, .82);                  // slim enough to slip through edits
  return { root, body, hips, spine, head, legL:leg(-.11), legR:leg(.11), armL:arm(-.27), armR:arm(.27), gunPivot, hand, meshes, shadow:true };
}

// Two-bone inverse kinematics: bend an arm so its hand reaches `target` (spine space).
const DOWN = V(0, -1, 0), ikA = V(), ikB = V(), ikC = V(), qUp = new THREE.Quaternion(), qFore = new THREE.Quaternion();
function reach(arm, target) {
  const L1 = .31, L2 = .33, S = arm.up.position;
  const dir = ikA.copy(target).sub(S);
  const d = clamp(dir.length(), .1, L1 + L2 - .005); dir.normalize();
  const cos = clamp((L1*L1 + d*d - L2*L2) / (2 * L1 * d), -1, 1);
  const pole = ikB.set(arm.x > 0 ? .6 : -.6, -1, .3);
  pole.addScaledVector(dir, -pole.dot(dir)).normalize();
  const elbowDir = ikC.copy(dir).multiplyScalar(cos).addScaledVector(pole, Math.sqrt(1 - cos*cos));
  qUp.setFromUnitVectors(DOWN, elbowDir);
  const fore = ikB.copy(dir).multiplyScalar(d).addScaledVector(elbowDir, -L1).normalize();
  qFore.setFromUnitVectors(DOWN, fore);
  arm.up.quaternion.copy(qUp);
  arm.fore.quaternion.copy(qUp.invert().multiply(qFore));
}

function makeActor(name, x, z, isPlayer, skin) {
  const model = makeModel(skin);
  world.add(model.root);
  const a = {
    name, isPlayer, model, pos:V(x, groundAt(x, z), z), prev:V(), view:V(), vel:V(), yaw:rand(-3.1, 3.1), pitch:0,
    hp:100, shield:isPlayer ? 0 : rand(0, 50) | 0, alive:true, kills:0,
    mat:'wood', mats:{ wood:isPlayer ? 100 : 120, brick:0, metal:0 },
    inv:isPlayer ? Array(SLOTS).fill(null) : [newGun(0, rollTier()), newGun(1, rollTier()), newGun(2, rollTier()), null, null],
    ammo:isPlayer ? [0, 0, 0] : [999, 999, 999],
    crouch:false, grounded:true, slide:0, air:0, jumpBuf:0, land:0, fallV:0, mantle:null, walk:rand(0, 6), stepDist:0, swing:0, slot:-1,
    cool:0, reloading:0, drink:0, dead:0
  };
  setSlot(a, isPlayer ? PICK : 1 + (Math.random() * 3 | 0));
  return a;
}
function setSlot(a, s) {
  if (a.slot === s) return;
  a.slot = s; a.reloading = 0; a.drink = 0;
  const it = s === PICK ? null : a.inv[s - 1];
  a.cool = Math.max(.2, (it?.readyAt || 0) - time);   // each gun keeps its own fire delay
  a.model.hand.clear();
  if (s === PICK) a.model.hand.add(gunModel(0));
  else if (it) a.model.hand.add(gunModel(it.kind === 'gun' ? it.id + 1 : 4));
}

const low = a => a.crouch || a.slide > 0;
const headHeight = a => low(a) ? 1.15 : 1.66;
