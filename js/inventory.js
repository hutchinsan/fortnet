// ============================================================================
// INVENTORY: five item slots, shared ammo per gun type, three materials.
// ============================================================================
const SLOTS = 5, MAT_MAX = 999;
const RARITY = [
  { name:'Common', color:'#aab4bf', hex:0xaab4bf }, { name:'Uncommon', color:'#57d657', hex:0x57d657 },
  { name:'Rare', color:'#3aa8ff', hex:0x3aa8ff }, { name:'Epic', color:'#c56bff', hex:0xc56bff }
];
const newGun = (id, tier = 0) => ({ kind:'gun', id, tier, ammo:WEAPONS[id].mag, readyAt:0 });
const heldItem = a => a.inv[a.slot - 1] || null;
const gunIndex = a => heldItem(a)?.kind === 'gun' ? heldItem(a).id : -1;
const rollTier = () => { const r = Math.random(); return r < .5 ? 0 : r < .78 ? 1 : r < .93 ? 2 : 3; };

/** Re-equip after the inventory changes under the actor's hand. */
function refreshHeld(a) {
  const s = a.slot; a.slot = -1; setSlot(a, s);
}
/** Try to take a loot item. Returns a message, or null if it stays on the floor. */
function collect(a, l) {
  if (l.type === 'mats') {
    if (a.mats[l.data.mat] >= MAT_MAX) return null;
    a.mats[l.data.mat] = Math.min(MAT_MAX, a.mats[l.data.mat] + l.data.n);
    return `+${l.data.n} ${MATERIALS[l.data.mat].name}`;
  }
  const empty = a.inv.indexOf(null);
  if (l.type === 'potion') {
    const stack = a.inv.find(it => it?.kind === 'potion' && it.n < 3);
    if (stack) stack.n++;
    else if (empty < 0) return null;
    else { a.inv[empty] = { kind:'potion', n:1 }; if (empty === a.slot - 1) refreshHeld(a); }
    return '+1 SHIELD POTION';
  }
  const it = l.data;
  if (empty < 0) return null;
  a.inv[empty] = it;
  a.ammo[it.id] += WEAPONS[it.id].mag * 2;
  if (a.slot === PICK && a.isPlayer) setSlot(a, empty + 1); else if (empty === a.slot - 1) refreshHeld(a);
  return `${RARITY[it.tier].name} ${WEAPONS[it.id].name}`;
}
/** Throw the item in slot i (0-4) on the floor in front of the actor. */
function dropItem(a, i) {
  const it = a.inv[i];
  if (!it) return;
  a.inv[i] = null;
  const x = a.pos.x - Math.sin(a.yaw) * 2, z = a.pos.z - Math.cos(a.yaw) * 2;
  if (it.kind === 'gun') spawnLoot(x, z, 'weapon', it, a.pos.y);
  else for (let n = 0; n < it.n; n++) spawnLoot(x + n * .3, z, 'potion', null, a.pos.y);
  loot.slice(it.kind === 'gun' ? -1 : -it.n).forEach(l => l.delay = 1.5);
  if (a.slot === i + 1) refreshHeld(a);
}

// ---------------- Inventory screen ----------------
let invOpen = false, invPick = -1;
function itemLabel(it) {
  if (!it) return '<em>empty</em>';
  if (it.kind === 'potion') return `<b style="color:#3aa8ff">Shield Potion</b><p>x${it.n}</p>`;
  return `<b style="color:${RARITY[it.tier].color}">${WEAPONS[it.id].name}</b><p>${it.ammo} / ${player.ammo[it.id]}</p><i>${RARITY[it.tier].name}</i>`;
}
function renderInventory() {
  const p = player;
  $('invslots').innerHTML = p.inv.map((it, i) => `<div class="card inv${i === invPick ? ' on' : ''}" data-i="${i}">${itemLabel(it)}
    ${it ? `<button data-drop="${i}">DROP</button>` : ''}</div>`).join('');
  $('invmats').innerHTML = MAT_IDS.map(m => `<div class="card${p.mat === m ? ' on' : ''}" data-mat="${m}"><b>${MATERIALS[m].name}</b><p>${p.mats[m]}</p></div>`).join('');
  $('invammo').textContent = 'AMMO   ' + WEAPONS.map((w, i) => `${w.name} ${p.ammo[i]}`).join('   ');
}
function toggleInventory(open = !invOpen) {
  if (open === invOpen) return;
  invOpen = open; invPick = -1;
  $('inventory').classList.toggle('hidden', !open);
  clearInput();
  if (open) { endEdit(false); showGhost(null); renderInventory(); document.exitPointerLock(); }
  else if (state === 'play') lockPointer();
}
$('inventory').addEventListener('click', e => {
  const t = e.target;
  if (t.id === 'invclose') return toggleInventory(false);
  if (t.dataset.drop !== undefined) { dropItem(player, +t.dataset.drop); invPick = -1; return renderInventory(); }
  const mat = t.closest('[data-mat]'), slot = t.closest('[data-i]');
  if (mat) player.mat = mat.dataset.mat;
  else if (slot) {                                 // click two slots to swap them
    const i = +slot.dataset.i;
    if (invPick < 0) invPick = i;
    else {
      [player.inv[i], player.inv[invPick]] = [player.inv[invPick], player.inv[i]];
      invPick = -1; refreshHeld(player);
    }
  } else return;
  sfx('click'); renderInventory();
});
