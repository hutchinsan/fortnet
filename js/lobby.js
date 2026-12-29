// ============================================================================
// LOBBY: tabs, locker, settings and the character on stage
// ============================================================================
const stage = new THREE.Group(); scene.add(stage);
const STAGE = V(0, 300, 0);
stage.position.copy(STAGE);
{
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.9, .4, 32), mat(0x2a4b8d));
  disc.position.y = -.2; disc.receiveShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.65, .05, 8, 48), new THREE.MeshBasicMaterial({ color:0xffd83b }));
  ring.rotation.x = Math.PI / 2;
  stage.add(disc, ring);
}
let lobbyGuy;
function dressLobby() {
  if (lobbyGuy) stage.remove(lobbyGuy.model.root);
  const model = makeModel(SKINS[cfg.skin]);
  model.hand.add(gunModel(1));
  stage.add(model.root);
  lobbyGuy = { model, pos:V(), vel:V(), yaw:0, pitch:-.35, grounded:true, slide:0, air:0, land:0, walk:0, stepDist:0,
    swing:0, slot:1, inv:[newGun(0)], cool:0, reloading:0, drink:0, crouch:false };
}
function renderLocker() {
  const hex = c => '#' + c.toString(16).padStart(6, '0');
  $('skins').innerHTML = SKINS.map((k, i) => `<div class="card${i === cfg.skin ? ' on' : ''}" data-i="${i}">
    <i style="background:linear-gradient(120deg,${hex(k.top)} 50%,${hex(k.accent)} 50% 65%,${hex(k.pants)} 65%)"></i>${k.name}</div>`).join('');
}
$('skins').onclick = e => {
  const card = e.target.closest('.card');
  if (!card) return;
  cfg.skin = +card.dataset.i; save(); renderLocker(); dressLobby();
};
function showTab(tab) {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('playtab').classList.toggle('hidden', tab !== 'play');
  $('locker').classList.toggle('hidden', tab !== 'locker');
  $('settings').classList.toggle('hidden', tab !== 'settings');
  if (tab === 'settings') renderSettings();
}
document.querySelectorAll('.tab').forEach(b => b.onclick = () => showTab(b.dataset.tab));

function renderSettings() {
  const range = (k, label, min, max, step) => `<div class="row">${label} <b>${cfg[k]}</b><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${cfg[k]}"></div>`;
  const check = (k, label) => `<div class="row">${label}<input type="checkbox" data-k="${k}" ${cfg[k] ? 'checked' : ''}></div>`;
  $('settings').innerHTML = '<h3>MOUSE AND VIDEO</h3>' +
    range('sens', 'Sensitivity', .2, 3, .05) + range('ads', 'Aim multiplier', .2, 1.5, .05) +
    range('fov', 'Field of view', 60, 100, 1) + range('volume', 'Volume', 0, 1, .05) +
    check('shadows', 'Shadows (off = more fps)') + check('fullscreen', 'Fullscreen in matches') +
    check('autoRes', 'Auto resolution (stays smooth)') + check('showFps', 'Show FPS') + check('rawMouse', 'Raw mouse input') +
    '<h3>GAMEPLAY</h3>' + check('turbo', 'Turbo building') + check('releaseConfirm', 'Confirm edit on release') + check('toggleCrouch', 'Toggle crouch') +
    '<h3>KEYBINDS</h3>' + BINDS.map(([id, label]) =>
      `<div class="row">${label}<button data-bind="${id}">${rebinding === id ? 'press a key…' : keyName(cfg.binds[id])}</button></div>`).join('') +
    '<div class="row"><button data-reset="1">Reset to defaults</button></div>';
}
function applyVideo() {
  renderer.shadowMap.enabled = cfg.shadows; sun.castShadow = cfg.shadows;
  if (master) master.gain.value = cfg.volume;
}
$('settings').addEventListener('input', e => {
  const k = e.target.dataset.k;
  if (!k) return;
  cfg[k] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value;
  if (e.target.type === 'range') e.target.parentElement.querySelector('b').textContent = cfg[k];
  save(); applyVideo();
});
$('settings').addEventListener('click', e => {
  if (e.target.dataset.reset) { cfg = { ...structuredClone(DEFAULTS), skin:cfg.skin }; save(); applyVideo(); renderSettings(); }
  const id = e.target.dataset.bind;
  if (id && !rebinding) setTimeout(() => { rebinding = id; renderSettings(); });
});
function finishRebind(code) {
  const id = rebinding;
  rebinding = null;
  if (code) {
    // Swap with whatever already used this input (aim and reset may share)
    const rmb = ['aim', 'reset', 'material'], shares = (a, b) => rmb.includes(a) && rmb.includes(b);
    for (const [other] of BINDS) if (other !== id && cfg.binds[other] === code && !shares(id, other)) cfg.binds[other] = cfg.binds[id];
    cfg.binds[id] = code; save();
  }
  // Wait out the click that bound a mouse button before redrawing
  setTimeout(renderSettings, 150);
}

