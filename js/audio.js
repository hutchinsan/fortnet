// ============================================================================
// AUDIO: everything is synthesized with the Web Audio API.
// ============================================================================
let AC, master, noiseBuf;
function initAudio() {
  if (!AC) {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = cfg.volume;
    master.connect(AC.createDynamicsCompressor()).connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  AC.resume();
}
function env(vol, dur) {
  const g = AC.createGain();
  g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(.001, AC.currentTime + dur);
  g.connect(master);
  return g;
}
function noise(vol, dur, freq, type = 'lowpass') {
  const s = AC.createBufferSource(), f = AC.createBiquadFilter();
  s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
  s.connect(f).connect(env(vol, dur));
  s.start(0, Math.random() * .5, dur);
}
function tone(vol, dur, from, to, type = 'square') {
  const o = AC.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(from, AC.currentTime);
  o.frequency.exponentialRampToValueAtTime(to, AC.currentTime + dur);
  o.connect(env(vol, dur));
  o.start(); o.stop(AC.currentTime + dur);
}
/** Play a named effect. `pos` makes it quieter with distance. */
function sfx(name, pos) {
  if (!AC) return;
  let v = 1;
  if (pos && player) v = 1 / (1 + (pos.distanceTo(player.pos) / 18) ** 2);
  if (v < .02) return;
  switch (name) {
    case 'gun0':   noise(.55*v, .16, 2500); tone(.25*v, .12, 180, 50); break;
    case 'gun1':   noise(.9*v, .35, 1300);  tone(.45*v, .25, 110, 35); break;
    case 'gun2':   noise(.35*v, .09, 3800); tone(.15*v, .07, 260, 90); break;
    case 'hit':    tone(.25*v, .07, 1400, 900); break;
    case 'head':   tone(.35*v, .18, 2200, 1100, 'triangle'); break;
    case 'hurt':   tone(.3*v, .15, 220, 80, 'sawtooth'); break;
    case 'build':  tone(.3*v, .12, 300, 520, 'triangle'); noise(.25*v, .08, 900); break;
    case 'break':  noise(.5*v, .3, 700); break;
    case 'chop':   noise(.4*v, .07, 1800, 'bandpass'); tone(.25*v, .09, 190, 100, 'triangle'); break;
    case 'step':   noise(.18*v, .07, 450); break;
    case 'jump':   tone(.12*v, .12, 180, 360, 'sine'); break;
    case 'pickup': tone(.2*v, .14, 600, 1300, 'sine'); break;
    case 'reload': noise(.2*v, .05, 3000, 'highpass'); tone(.1*v, .08, 500, 300); break;
    case 'drink':  tone(.15*v, .25, 350, 600, 'sine'); break;
    case 'click':  tone(.1*v, .03, 900, 700); break;
  }
}

