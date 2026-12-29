// ============================================================================
// INPUT, PLAYER AND CAMERA
// ============================================================================
let state = 'menu';          // menu | play | pause | over
let time = 0, matchTime = 0, skill = 1;
let building = false, piece = 'wall';
let clicked = false, camY = 0, recoil = 0, crouchOn = false, rebinding = null;
const keys = new Set();      // codes currently held (keyboard and mouse)
const down = a => keys.has(cfg.binds[a]);

const SLOT_BINDS = ['pickaxe', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5'];
/** Loot under your feet that only fits if you drop what you're holding. */
function swapTarget() {
  if (player.slot === PICK || player.inv.includes(null)) return null;
  return loot.find(l => l.type !== 'mats' && l.pos.distanceTo(player.pos) < 2.2);
}
function press(code) {
  keys.add(code);
  const is = a => cfg.binds[a] === code, p = player;
  if (is('inventory')) return toggleInventory();
  if (is('map')) mapOpen = !mapOpen;
  if (edit) {                                  // editing takes over fire / reset / edit
    if (is('fire')) return editPress();
    if (is('reset')) return resetEdit();
    if (is('edit')) return endEdit(true);
  }
  if (is('edit')) return startEdit();
  if (is('fire')) clicked = true;
  if (building && is('material')) {
    p.mat = MAT_IDS[(MAT_IDS.indexOf(p.mat) + 1) % 3]; sfx('click');
  }
  if (is('jump')) p.jumpBuf = JUMP_BUFFER;
  if (is('crouch')) {
    crouchOn = !crouchOn;
    if (p.grounded && Math.hypot(p.vel.x, p.vel.z) > 7.5) {        // sprint + crouch = slide
      p.slide = .9; p.vel.x *= 1.3; p.vel.z *= 1.3; sfx('jump');
    }
  }
  const slot = SLOT_BINDS.findIndex(is);
  if (slot >= 0) { endEdit(false); building = false; setSlot(p, slot); }
  const pick = PIECES.find(is);
  if (pick) { endEdit(false); building = true; piece = pick; p.reloading = p.drink = 0; }
  if (is('build')) { endEdit(false); building = !building; p.reloading = p.drink = 0; }
  if (is('reload') && !building) startReload(p);
  if (is('use')) {
    const c = chests.find(c => c.pos.distanceTo(p.pos) < 2.6), swap = swapTarget();
    if (c) openChest(c);
    else if (swap) {                                  // full inventory: trade the held item
      const i = p.slot - 1;
      dropItem(p, i);
      const text = collect(p, swap);
      if (text !== null) { removeLoot(swap); setSlot(p, i + 1); flash(text, 1, 18); sfx('pickup'); }
    }
  }
}
function release(code) {
  keys.delete(code);
  if (code === cfg.binds.fire) editRelease();
}
function clearInput() { keys.clear(); clicked = false; if (edit) edit.painting = null; }

function lockPointer() {
  // Some browsers return a promise that rejects if re-locked too quickly
  // Raw input skips OS mouse acceleration; fall back if the browser says no
  const el = renderer.domElement, plain = () => el.requestPointerLock()?.catch?.(() => {});
  if (!cfg.rawMouse) return plain();
  el.requestPointerLock({ unadjustedMovement:true })?.catch?.(e => { if (e.name === 'NotSupportedError') plain(); });
}
function goFullscreen() {
  // Fullscreen + Keyboard Lock stops Ctrl+W closing the tab (Chrome and Edge only)
  if (!cfg.fullscreen) return;
  const lock = () => navigator.keyboard?.lock?.(Object.values(cfg.binds).filter(c => !c.startsWith('Mouse'))).catch(() => {});
  if (document.fullscreenElement) lock();
  else document.documentElement.requestFullscreen?.().then(lock).catch(() => {});
}
function setState(s) {
  state = s;
  $('lobby').classList.toggle('hidden', s !== 'menu');
  $('pause').classList.toggle('hidden', s !== 'pause');
  $('end').classList.toggle('hidden', s !== 'over');
  $('hud').classList.toggle('hidden', s === 'menu');
  $('settings').classList.add('hidden');
  if (s !== 'play') { toggleInventory(false); clearInput(); showGhost(null); endEdit(false); mapOpen = false; }
}
function beginPlay() { initAudio(); master.gain.value = cfg.volume; goFullscreen(); lockPointer(); setState('play'); }
function startMatch() {
  newMatch(+$('mode').value, +$('skill').value);
  beginPlay();
  flash('DROPPED IN. LOOT UP!', 2.5);
}
function toLobby() {
  document.exitPointerLock();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  setState('menu'); showTab('play');
}
$('drop').onclick = startMatch;
$('restart').onclick = startMatch;
$('tolobby').onclick = toLobby;
$('quit').onclick = toLobby;
$('resume').onclick = beginPlay;
$('opts').onclick = () => { renderSettings(); $('settings').classList.toggle('hidden'); };
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && state === 'play' && !invOpen) setState('pause');
});
addEventListener('beforeunload', e => { if (state === 'play' || state === 'pause') e.preventDefault(); });
function endMatch(won, place, by, cause) {
  setState('over');
  document.exitPointerLock();
  $('endtitle').textContent = won ? '🏆 VICTORY ROYALE' : 'GAME OVER';
  $('endtitle').style.color = won ? '#ffd83b' : '#ff7777';
  $('endinfo').textContent = `Placed #${place} of ${actors.length} · ${player.kills} eliminations` +
    (won ? '' : by ? ` · taken out by ${by.name}` : cause === 'fall' ? ' · fall damage' : ' · the storm got you');
}

// ---------------- Raw input ----------------
addEventListener('keydown', e => {
  if (rebinding) { e.preventDefault(); return finishRebind(e.code === 'Escape' ? null : e.code); }
  if (state !== 'play') return;
  if (invOpen) {
    e.preventDefault();
    if (e.code === 'Escape' || e.code === cfg.binds.inventory) toggleInventory(false);
    return;
  }
  if (e.code === 'Escape') return document.exitPointerLock();
  e.preventDefault();
  if (!e.repeat) press(e.code);
});
addEventListener('keyup', e => release(e.code));
addEventListener('blur', clearInput);
addEventListener('mousedown', e => {
  if (rebinding) { e.preventDefault(); return finishRebind('Mouse' + e.button); }
  if (state !== 'play' || invOpen || e.target.tagName === 'BUTTON') return;
  e.preventDefault();
  if (!document.pointerLockElement) lockPointer();
  press('Mouse' + e.button);
});
addEventListener('mouseup', e => { release('Mouse' + e.button); if (e.button > 2) e.preventDefault(); });
addEventListener('contextmenu', e => e.preventDefault());
let lobbySpin = .35;
addEventListener('mousemove', e => {
  if (state === 'menu' && e.buttons & 1 && e.target === renderer.domElement) lobbySpin += e.movementX * .01;
  if (state !== 'play' || !document.pointerLockElement) return;
  const s = .0023 * cfg.sens * (player.aiming ? cfg.ads : 1);
  player.yaw -= e.movementX * s;
  player.pitch = clamp(player.pitch - e.movementY * s, -1.35, 1.35);
});
let wheelAt = 0;
addEventListener('wheel', e => {
  if (state !== 'play' || time < wheelAt || edit || invOpen) return;
  wheelAt = time + .08;
  building = false;
  setSlot(player, (player.slot + (e.deltaY > 0 ? 1 : SLOTS)) % (SLOTS + 1));
});

const lookDir = () => V(
  -Math.sin(player.yaw) * Math.cos(player.pitch), Math.sin(player.pitch), -Math.cos(player.yaw) * Math.cos(player.pitch));
function playerSpread() {
  const speed = Math.hypot(player.vel.x, player.vel.z);
  return (!player.grounded ? .03 : speed > 7 ? .018 : speed > 1 ? .006 : 0) - (player.aiming ? .006 : 0) - (player.crouch ? .004 : 0);
}
/** Raycast under the crosshair, ignoring anything between camera and player. */
function lookHit(max) {
  const d = V(); camera.getWorldDirection(d);
  const skip = Math.max(0, V(player.pos.x, player.pos.y + 1.6, player.pos.z).sub(camera.position).dot(d));
  const o = camera.position.clone().addScaledVector(d, skip);
  const h = raycast(o, d, max, player);
  h.point = o.addScaledVector(d, h.t);
  return h;
}
const aimPoint = () => lookHit(350).point;

function updatePlayer(dt) {
  const p = player;
  let f = (down('forward') ? 1 : 0) - (down('back') ? 1 : 0);
  let s = (down('right') ? 1 : 0) - (down('left') ? 1 : 0);
  const len = Math.hypot(f, s) || 1; f /= len; s /= len;
  p.aiming = down('aim') && !building && !edit && gunIndex(p) >= 0;
  p.crouch = cfg.toggleCrouch ? crouchOn : down('crouch');
  const sprint = down('sprint') && f > 0 && !p.crouch && !p.aiming && !(p.drink > 0);
  const speed = p.drink > 0 ? 3 : p.crouch ? 3 : sprint ? 9.6 : p.aiming ? 3.8 : 6.2;
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
  const wx = (-sin * f + cos * s) * speed, wz = (-cos * f - sin * s) * speed;
  if (p.slide > 0) {
    // Momentum carries the slide; slopes speed it up or slow it down
    p.slide -= dt;
    const v = Math.hypot(p.vel.x, p.vel.z) || 1, ux = p.vel.x / v, uz = p.vel.z / v;
    const slope = p.grounded ? p.pos.y - floorBelow(p.pos.x + ux, p.pos.y + .4, p.pos.z + uz) : 0;   // builds count too
    const nv = Math.min(17, v + (p.grounded ? clamp(slope, -1, 1) * 22 - 7 : 0) * dt);
    if (slope > .08 && p.crouch) p.slide = Math.max(p.slide, .3);
    p.vel.x = ux * nv; p.vel.z = uz * nv;
    if (nv < 4) p.slide = 0;
  } else if (p.grounded) {
    const rate = f || s ? 11 : 14;                       // accelerate, then brake
    p.vel.x = damp(p.vel.x, wx, rate, dt); p.vel.z = damp(p.vel.z, wz, rate, dt);
  } else if (f || s) {                                   // air control keeps momentum
    p.vel.x = damp(p.vel.x, wx, 2.5, dt); p.vel.z = damp(p.vel.z, wz, 2.5, dt);
  }
  // Jump buffering and coyote time make jumps forgiving
  p.jumpBuf -= dt;
  if (p.jumpBuf > 0 && !p.mantle) {
    if (f > 0 && tryMantle(p, -sin, -cos)) { p.jumpBuf = 0; p.slide = 0; sfx('jump'); }
    else if (p.grounded || (p.air < COYOTE && p.vel.y <= 0)) {
      p.vel.y = JUMP; p.grounded = false; p.air = 1; p.jumpBuf = 0; p.slide = 0; crouchOn = false; sfx('jump');
    }
  }
  physics(p, dt);
  updateGun(p, dt);
}
function updatePlayerActions(dt) {
  const p = player, firing = down('fire'), item = heldItem(p);
  showGhost(building && !edit ? planBuild(p, piece, p.yaw, p.pitch) : null);
  if (edit) updateEdit();
  else if (building) {
    if (firing && (cfg.turbo || clicked) && p.cool <= 0) {
      if (p.mats[p.mat] < COST) {                     // out of this one: switch to what you have
        const next = MAT_IDS.find(m => p.mats[m] >= COST);
        if (next) p.mat = next; else if (clicked) flash('NO MATERIALS. PICKAXE SOMETHING', 1.2, 20);
      }
      if (placeBuild(p, planBuild(p, piece, p.yaw, p.pitch))) p.cool = .15;
    }
  } else if (p.slot === PICK) {
    if (firing) swingPickaxe(p, aimPoint().sub(V(p.pos.x, p.pos.y + 1.4, p.pos.z)).normalize());
  } else if (item?.kind === 'potion') {
    if (firing && p.shield < 100 && p.drink <= 0) { p.drink = 2; sfx('drink'); }
    if (p.drink > 0 && (p.drink -= dt) <= 0) {
      p.shield = Math.min(100, p.shield + 50); sfx('pickup');
      if (--item.n <= 0) { p.inv[p.slot - 1] = null; refreshHeld(p); }
    }
  } else if (item && firing && (WEAPONS[item.id].auto || clicked)) {
    if (fire(p, aimPoint(), playerSpread())) recoil += WEAPONS[item.id].kick;
  }
  clicked = false;
}
let camDist = 4;
/** Place the third-person camera behind `pos` without letting it enter geometry. */
function cameraPose(pos, dt = 0) {
  const p = player, dir = lookDir(), right = V(Math.cos(p.yaw), 0, -Math.sin(p.yaw)), up = V(0, 1, 0);
  // Start inside the body and rise toward the head, so a low ceiling can't swallow the pivot
  const base = V(pos.x, Math.min(camY, pos.y + 1.1), pos.z);
  const lift = Math.max(0, camY - base.y);
  const roof = raycast(base, up, lift + .2, p, false);
  const head = base.clone().setY(base.y + clamp(roof.t - .2, 0, lift));
  const off = right.clone().multiplyScalar(p.aiming ? .65 : .9).addScaledVector(dir, p.aiming ? -1.9 : -3.9);
  off.y += .2;
  const dist = off.length(), ray = off.clone().divideScalar(dist);
  // Five rays act as a fat probe, so the near plane doesn't slice through corners
  let free = dist;
  for (const [u, v] of [[0, 0], [.25, 0], [-.25, 0], [0, .25], [0, -.25]]) {
    const end = off.clone().addScaledVector(right, u); end.y += v;
    const len = end.length();
    const hit = raycast(head, end.divideScalar(len), len, p, false);
    if (hit.solid) free = Math.min(free, Math.max(0, hit.t - .2) * dist / len);
  }
  // Pull in instantly, ease back out
  camDist = free < camDist ? free : damp(camDist, free, 8, dt);
  camera.position.copy(head).addScaledVector(ray, camDist);
  camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
  camera.updateMatrixWorld();
  return head;
}
function updateCamera(dt) {
  const p = player, at = p.view;
  // Recoil nudges the view up, then settles back
  const kick = recoil * Math.min(1, dt * 20); recoil -= kick;
  p.pitch = clamp(p.pitch + kick * .35, -1.35, 1.35);
  const h = p.slide > 0 ? 1.2 : p.crouch ? 1.4 : 1.9;
  camY = Math.abs(camY - (at.y + h)) > 5 ? at.y + h : damp(camY, at.y + h - p.land * .12, 18, dt);
  const head = cameraPose(at, dt);
  const run = Math.hypot(p.vel.x, p.vel.z) > 8 ? 5 : 0;
  const fov = p.aiming ? cfg.fov - 22 : cfg.fov + run;
  if (Math.abs(camera.fov - fov) > .05) { camera.fov = damp(camera.fov, fov, 12, dt); camera.updateProjectionMatrix(); }
  p.model.root.visible = camera.position.distanceTo(head) > 1.1;
}

