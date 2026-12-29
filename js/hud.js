// ============================================================================
// HUD
// ============================================================================
let hurt = 0, hitT = 0, msgT = 0;
const numbers = Array.from({ length:30 }, () => {
  const el = document.createElement('div'); el.className = 'dmg hidden'; $('numbers').appendChild(el);
  return { el, pos:V(), life:0 };
});
let ni = 0;
function damageNumber(pos, value, color) {
  const n = numbers[ni++ % numbers.length];
  n.pos.copy(pos); n.pos.x += rand(-.3, .3); n.life = .8;
  n.el.textContent = value; n.el.style.color = color;
}
function hitmarker(big) {
  hitT = .2; $('hitmark').style.color = big ? '#ff3b3b' : '#fff';
}
function flash(text, dur = 2, size = 26) {
  msgT = dur; $('msg').textContent = text; $('msg').style.fontSize = size + 'px';
}
function feed(html) {
  const d = document.createElement('div'); d.innerHTML = html;
  $('feed').appendChild(d);
  if ($('feed').children.length > 6) $('feed').firstChild.remove();
  setTimeout(() => d.remove(), 7000);
}

const mini = $('mini').getContext('2d'), big = $('bigmap').getContext('2d');
let miniBg, mapOpen = false;
const MAP = 800;                                  // pre-rendered map size in pixels
const toMap = v => (v + HALF) / (HALF * 2) * MAP;
function paintMiniBg() {
  miniBg = document.createElement('canvas'); miniBg.width = miniBg.height = MAP;
  const c = miniBg.getContext('2d');
  for (let y = 0; y < MAP; y += 4) for (let x = 0; x < MAP; x += 4) {
    const wx = x / MAP * HALF*2 - HALF, wz = y / MAP * HALF*2 - HALF, h = groundAt(wx, wz);
    c.fillStyle = h < -.5 ? '#2f9fd8' : h < .5 ? '#e8d28a' : roadDist(wx, wz) < 4.5 ? '#b99a6b'
      : h > 24 ? '#e9eef2' : h > 16 ? '#8a8f7a' : `hsl(105,45%,${36 + h * 1.6}%)`;
    c.fillRect(x, y, 4, 4);
  }
  c.font = 'bold 17px sans-serif'; c.textAlign = 'center'; c.lineWidth = 4;
  for (const p of POIS) {
    c.fillStyle = '#7a5a48'; c.fillRect(toMap(p.x) - 14, toMap(p.z) - 14, 28, 28);
    c.strokeText(p.name, toMap(p.x), toMap(p.z) - 19); c.fillStyle = '#fff'; c.fillText(p.name, toMap(p.x), toMap(p.z) - 19);
  }
}
/** Draw the map into ctx. `view` = how many map pixels are visible across. */
function drawMap(ctx, view) {
  const size = ctx.canvas.width, k = size / view;
  const cx = view >= MAP ? MAP/2 : toMap(player.pos.x), cz = view >= MAP ? MAP/2 : toMap(player.pos.z);
  ctx.fillStyle = '#2f9fd8'; ctx.fillRect(0, 0, size, size);
  ctx.save();
  ctx.scale(k, k); ctx.translate(view/2 - cx, view/2 - cz);
  ctx.drawImage(miniBg, 0, 0);
  const circle = (x, z, r) => { ctx.beginPath(); ctx.arc(toMap(x), toMap(z), r / (HALF*2) * MAP, 0, 7); };
  ctx.fillStyle = '#8a2be280';                     // purple outside the circle
  circle(storm.x, storm.z, storm.r); ctx.rect(MAP * 2, -MAP, -MAP * 3, MAP * 3); ctx.fill('evenodd');
  ctx.lineWidth = 2 / k; ctx.strokeStyle = '#c07bff'; circle(storm.x, storm.z, storm.r); ctx.stroke();
  if (storm.i < PHASES.length) { ctx.strokeStyle = '#fff'; circle(storm.next.x, storm.next.z, storm.next.r); ctx.stroke(); }
  ctx.translate(toMap(player.pos.x), toMap(player.pos.z));
  ctx.rotate(-player.yaw); ctx.scale(1/k, 1/k);
  ctx.fillStyle = '#ffd83b'; ctx.strokeStyle = '#000';
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 6); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

let hudCache = '';
function updateHud(dt) {
  const p = player;
  $('hpbar').style.width = p.hp + '%'; $('shbar').style.width = p.shield + '%';
  $('hptxt').textContent = Math.ceil(p.hp) + ' HP'; $('shtxt').textContent = Math.ceil(p.shield) + ' SHIELD';
  hurt = Math.max(0, hurt - dt * 2); $('hurtfx').style.opacity = hurt;
  hitT = Math.max(0, hitT - dt); $('hitmark').style.opacity = hitT * 6;
  msgT -= dt; $('msg').style.opacity = clamp(msgT * 2, 0, 1);
  $('stormfx').style.opacity = inStorm(p.pos) ? 1 : 0;

  for (const n of numbers) {
    if (n.life <= 0) { n.el.classList.add('hidden'); continue; }
    n.life -= dt; n.pos.y += dt * 1.4;
    const s = n.pos.clone().project(camera);
    n.el.classList.toggle('hidden', s.z > 1);
    n.el.style.left = (s.x + 1) / 2 * innerWidth + 'px';
    n.el.style.top = (1 - s.y) / 2 * innerHeight + 'px';
    n.el.style.opacity = Math.min(1, n.life * 3);
  }

  const gi = gunIndex(p), w = WEAPONS[gi], g = heldItem(p);
  const gap = 4 + (w && !building ? (w.spread + playerSpread()) * 500 : 0);
  $('cross').children[0].style.top = -gap - 9 + 'px'; $('cross').children[1].style.top = gap + 'px';
  $('cross').children[2].style.left = -gap - 9 + 'px'; $('cross').children[3].style.left = gap + 'px';

  const chest = chests.find(c => c.pos.distanceTo(p.pos) < 2.6);
  const prompt = edit ? `${edit.b.type === 'stairs' ? 'Drag across tiles to turn' : 'Select tiles to remove'} · [${keyName(cfg.binds.edit)}] confirm · [${keyName(cfg.binds.reset)}] reset`
    : chest ? `[${keyName(cfg.binds.use)}] OPEN CHEST` : swapTarget() ? `[${keyName(cfg.binds.use)}] SWAP FOR HELD ITEM` : p.drink > 0 ? 'DRINKING…' : '';
  const left = Math.max(0, Math.ceil(storm.t));
  const stats = `👥 ${actors.filter(a => a.alive).length} ALIVE<br>🎯 ${p.kills} ELIMS<br>` +
    (storm.i < PHASES.length ? `🌀 ${storm.shrinking ? 'SHRINKING' : 'STORM IN'} ${left}s` : '🌀 FINAL STORM') +
    (inStorm(p.pos) ? '<br><span style="color:#d49bff">GET TO THE CIRCLE!</span>' : '');
  const slots = SLOT_BINDS.map((b, i) => {
    const active = !building && p.slot === i ? ' on' : '', it = p.inv[i - 1];
    const label = i === PICK ? 'PICKAXE<p>⛏</p>' : !it ? '<p>–</p>' : it.kind === 'potion' ? `POTION<p>${it.n}</p>` : `${WEAPONS[it.id].name}<p>${it.ammo}</p>`;
    const edge = it?.kind === 'gun' ? ` style="border-bottom-color:${RARITY[it.tier].color}"` : '';
    return `<div class="slot${active}"${edge}><small>${keyName(cfg.binds[b])}</small>${label}</div>`;
  }).join('');
  const ammo = building || !w ? '' : p.reloading > 0 ? 'RELOADING…' : `${g.ammo} / ${p.ammo[gi]}`;
  const icons = { wood:'🪵', brick:'🧱', metal:'⚙️' };
  const mats = MAT_IDS.map(m => `<span class="${m === p.mat ? 'cur' : ''}">${icons[m]} ${p.mats[m]}</span>`).join('');
  const bar = building ? PIECES.map(t => (t === piece ? '▶ ' : '') + `[${keyName(cfg.binds[t])}] ${PIECE_NAMES[t]}`).join('  ') + `  ·  [${keyName(cfg.binds.material)}] material`
    : `[${keyName(cfg.binds.build)}] build  ·  [${keyName(cfg.binds.inventory)}] inventory`;
  const key = stats + slots + ammo + mats + bar + prompt;
  if (key !== hudCache) {                             // only touch the DOM on change
    hudCache = key;
    $('stats').innerHTML = stats; $('slots').innerHTML = slots; $('prompt').textContent = prompt;
    $('ammo').textContent = ammo; $('mats').innerHTML = mats; $('buildbar').textContent = bar;
  }
  drawMap(mini, 200);
  $('bigmap').classList.toggle('hidden', !mapOpen);
  if (mapOpen) drawMap(big, MAP);
}

