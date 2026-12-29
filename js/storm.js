// ============================================================================
// STORM
// ============================================================================
// [seconds waiting, seconds shrinking, final radius, damage per second]
const PHASES = [[60, 50, 240, 1], [40, 45, 130, 2], [30, 35, 70, 4], [25, 25, 32, 6], [20, 20, 13, 8], [15, 25, 0, 10]];
const storm = { x:0, z:0, r:520, i:0, t:0, shrinking:false, tick:0, from:null, next:null };
const stormUni = { time:{ value:0 } };
const stormWall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 220, 128, 1, true), new THREE.ShaderMaterial({
  transparent:true, side:THREE.DoubleSide, depthWrite:false, uniforms:stormUni,
  vertexShader:'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader:`uniform float time; varying vec2 v;
    void main(){ float w=sin(v.x*260.+sin(v.y*14.+time)*3.)*sin(v.y*24.-time*2.);
    gl_FragColor=vec4(.55+w*.15,.15,.95,(.27+w*.07)*(1.-smoothstep(.6,1.,v.y))); }`
}));
stormWall.position.y = 90; scene.add(stormWall);

function pickNext() {
  const r = PHASES[storm.i][2], slack = Math.max(0, Math.min(storm.r, 340) - r) * .8;
  const a = rand(0, 7), d = Math.sqrt(Math.random()) * slack;
  storm.next = { x:storm.x + Math.cos(a) * d, z:storm.z + Math.sin(a) * d, r };
}
function resetStorm() {
  Object.assign(storm, { x:0, z:0, r:520, i:0, t:PHASES[0][0], shrinking:false, tick:1 });
  pickNext();
}
function updateStorm(dt) {
  storm.t -= dt;
  if (storm.i < PHASES.length) {
    const [, dur] = PHASES[storm.i];
    if (storm.shrinking) {
      const k = clamp(1 - storm.t / dur, 0, 1), f = storm.from, n = storm.next;
      storm.x = lerp(f.x, n.x, k); storm.z = lerp(f.z, n.z, k); storm.r = lerp(f.r, n.r, k);
    }
    if (storm.t <= 0) {
      if (!storm.shrinking) {
        storm.shrinking = true; storm.t = dur; storm.from = { x:storm.x, z:storm.z, r:storm.r };
        flash('THE STORM IS SHRINKING', 2.5);
      } else {
        storm.shrinking = false;
        if (++storm.i < PHASES.length) { storm.t = PHASES[storm.i][0]; pickNext(); }
      }
    }
  }
  stormWall.position.x = storm.x; stormWall.position.z = storm.z;
  stormWall.scale.set(Math.max(.1, storm.r), 1, Math.max(.1, storm.r));
  stormUni.time.value += dt;
  if ((storm.tick -= dt) <= 0) {
    storm.tick = 1;
    const dps = PHASES[Math.min(storm.i, PHASES.length - 1)][3];
    for (const a of actors) if (a.alive && inStorm(a.pos)) damage(a, dps, null, 'storm');
  }
}
const inStorm = p => Math.hypot(p.x - storm.x, p.z - storm.z) > storm.r;

