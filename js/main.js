// ============================================================================
// MATCH SETUP AND MAIN LOOP
// ============================================================================
function newMatch(botCount = 29, botSkill = 1) {
  endEdit(false); showGhost(null);
  if (world) {
    scene.remove(world);
    world.traverse(o => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
    });
  }
  world = new THREE.Group(); scene.add(world);
  hash = new Map(); colliders = new Set(); builds = new Map(); loot = []; chests = []; actors = [];
  seed = rand(0, 1000); skill = botSkill;
  matchTime = 0; hurt = hitT = msgT = recoil = 0; building = false; crouchOn = false; mapOpen = false;
  $('feed').innerHTML = ''; hudCache = '';
  numbers.forEach(n => n.life = 0);

  makeTerrain(); makeBuildings(); makeProps(); makeLoot(); makeChests(); makeScenery();
  resetStorm();

  const spot = () => {
    for (let i = 0; i < 500; i++) {
      const x = rand(-300, 300), z = rand(-300, 300);
      if (groundAt(x, z) > .6 && Math.hypot(x, z) < 335 && ![...nearby(x, z, 2)].some(c => x > c.x0-1 && x < c.x1+1 && z > c.z0-1 && z < c.z1+1)
          && actors.every(a => Math.hypot(a.pos.x - x, a.pos.z - z) > (a.isPlayer ? 70 : 35))) return [x, z];
    }
    return [rand(-200, 200), rand(-200, 200)];
  };
  // The player lands just outside a random named location
  const p = pickOf(POIS), ang = rand(0, 7);
  player = makeActor('You', p.x + Math.cos(ang) * 33, p.z + Math.sin(ang) * 33, true, SKINS[cfg.skin]);
  player.yaw = Math.atan2(player.pos.x - p.x, player.pos.z - p.z);   // face the town
  player.pitch = -.08;
  actors.push(player);
  for (let i = 0; i < botCount; i++) {
    let name;
    do name = pickOf(BOT_A) + pickOf(BOT_B); while (actors.some(a => a.name === name));
    const b = makeActor(name, ...spot(), false, pickOf(SKINS));
    b.ai = { think:rand(0, .3), target:null, visible:false, lastSeen:0, react:.6, strafe:1, strafeAt:0,
      wallAt:0, goal:V(), prev:b.pos.clone(), check:1, pauseAt:0, holdUntil:0 };
    actors.push(b);
    newWander(b);
  }
  for (const a of actors) { depenetrate(a); a.prev.copy(a.pos); a.view.copy(a.pos); }
  camY = player.pos.y + 2; camDist = 4; acc = 0;
  paintMiniBg();
}

/** One fixed simulation step of a live match. */
function step(dt) {
  time += dt; matchTime += dt;
  for (const a of actors) a.prev.copy(a.pos);
  updatePlayer(dt);
  for (const a of actors) if (!a.isPlayer && a.alive) updateBot(a, dt);
  updateStorm(dt);
  updateLoot(time);
  if (state !== 'play') return;
  cameraPose(player.pos);                    // aim from the simulated position
  updatePlayerActions(dt);
}
/** Per rendered frame: interpolate between the last two steps, then animate. */
function present(dt, alpha) {
  for (const a of actors) {
    if (!a.alive) { if (a.dead < 2.6) animateDead(a, dt); continue; }
    a.view.lerpVectors(a.prev, a.pos, alpha);
    if (!a.isPlayer) {                       // skip work and draw calls for distant bots
      const d = a.pos.distanceTo(player.pos);
      a.model.root.visible = d < 260;
      const shadow = d < 60;
      if (shadow !== a.model.shadow) { a.model.shadow = shadow; a.model.meshes.forEach(m => m.castShadow = shadow); }
      if (d >= 260) continue;
    }
    animate(a, dt);
  }
  updateCamera(dt);
  for (const b of builds.values()) {
    if (b.shake > 0) { b.shake -= dt; b.mesh.position.x = b.shake > 0 ? rand(-.05, .05) : 0; }
    if (b.grow > 0) { b.grow = Math.max(0, b.grow - dt * 7); b.mesh.position.y = -b.grow * b.grow * 1.1; }
  }
}

let last = performance.now(), acc = 0;
// Smoothness: drop render resolution when frames get slow, raise it when there's headroom
const MAX_RATIO = Math.min(devicePixelRatio, 1.75);
let ratio = Math.min(devicePixelRatio, 1.5), slowAvg = 1 / 60, tuneAt = 0, fpsAt = 0, frames = 0;
function tune(raw, now) {
  frames++;
  if (now - fpsAt > 500) { $('fps').textContent = cfg.showFps ? Math.round(frames * 1000 / (now - fpsAt)) + ' FPS' : ''; fpsAt = now; frames = 0; }
  if (raw > .25) return;                              // tab was hidden
  slowAvg = lerp(slowAvg, raw, .05);
  if (now < tuneAt) return;
  tuneAt = now + 1500;
  const next = !cfg.autoRes ? Math.min(devicePixelRatio, 1.5) : slowAvg > 1 / 50 ? Math.max(.7, ratio - .15) : slowAvg < 1 / 57 ? Math.min(MAX_RATIO, ratio + .1) : ratio;
  if (next !== ratio) { ratio = next; renderer.setPixelRatio(ratio); }
}
// Snap the shadow box to whole shadow texels so shadows don't shimmer while moving
const lightRight = V().crossVectors(UP, SUN_DIR).normalize(), lightUp = V().crossVectors(SUN_DIR, lightRight), snapped = V();
function placeSun(focus) {
  const texel = 120 / 2048;
  snapped.copy(focus);
  for (const axis of [lightRight, lightUp]) { const d = focus.dot(axis); snapped.addScaledVector(axis, Math.round(d / texel) * texel - d); }
  sun.position.copy(snapped).addScaledVector(SUN_DIR, 120);
  sun.target.position.copy(snapped);
}
function frame(now) {
  requestAnimationFrame(frame);
  const raw = Math.max(0, (now - last) / 1000), dt = Math.min(.05, raw); last = now;
  tune(raw, now);

  if (state === 'play') {
    for (acc += dt; acc >= FIXED && state === 'play'; acc -= FIXED) step(FIXED);
    present(dt, acc / FIXED);
  } else if (state === 'over') for (const a of actors) if (!a.alive && a.dead < 2.6) animateDead(a, dt);
  const menu = state === 'menu';
  stage.visible = menu;
  if (menu) {
    animate(lobbyGuy, dt);
    lobbyGuy.model.root.rotation.y = Math.PI + lobbySpin;
    camera.position.set(STAGE.x, STAGE.y + 1.45, STAGE.z + 4.3);
    camera.lookAt(STAGE.x, STAGE.y + 1.05, STAGE.z);
    if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
  }
  world.visible = !menu; stormWall.visible = !menu; fx.visible = !menu;
  if (state === 'play' || state === 'over') { updateFx(dt); updateHud(dt); }

  // Keep the sun's shadow box centred on the action
  placeSun(menu ? STAGE : player.view);
  if (!menu) updateScenery(dt);
  sky.position.copy(camera.position);
  renderer.render(scene, camera);
}

newMatch();
dressLobby(); renderLocker(); applyVideo();
requestAnimationFrame(frame);
$('drop').disabled = false;
$('drop').textContent = 'PLAY';

// Handle for debugging from the console
window.__game = {
  get state() { return state; }, get player() { return player; }, get actors() { return actors; },
  get builds() { return builds; }, get loot() { return loot; }, storm, damage
};
