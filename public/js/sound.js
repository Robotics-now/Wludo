// Lightweight synthesized SFX in the spirit of Ludo King's cheerful beeps.
// No audio files needed -- everything is generated with the Web Audio API.

const Sound = (() => {
  let ctx = null;
  let muted = false;

  function ensureCtx() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, start, dur, { type = 'sine', gain = 0.2, glideTo = null } = {}) {
    if (muted) return;
    const ac = ensureCtx();
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, start + dur);
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(gain, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  // Cache one noise buffer and reuse (making fresh ones per call is wasteful)
  let noiseBuf = null;
  function noiseBuffer() {
    const ac = ensureCtx();
    if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf;
    const len = ac.sampleRate * 1; // 1 second of noise, we just grab short slices of it
    const buffer = ac.createBuffer(1, len, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    noiseBuf = buffer;
    return buffer;
  }

  // A short burst of filtered noise -- the building block for dice clatter and hiss
  function noiseBurst(start, dur, { filterType = 'bandpass', freq = 1500, q = 1, gain = 0.3 } = {}) {
    if (muted) return;
    const ac = ensureCtx();
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer();
    src.loopStart = 0;
    src.loopEnd = dur;
    const filter = ac.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter).connect(g).connect(ac.destination);
    // start at a random offset into the noise buffer so repeated bursts don't sound identical
    const offset = Math.random() * 0.5;
    src.start(start, offset, dur);
  }

  return {
    setMuted(v) { muted = v; },
    isMuted() { return muted; },

    diceRoll() {
      // A dice-in-a-cup style clatter: quick irregular knocks that settle down,
      // built from filtered noise bursts (sounds like plastic/wood rattling)
      // plus a couple of sharp "tap" transients for the actual bounces.
      if (muted) return;
      const ac = ensureCtx();
      const now = ac.currentTime;
      let t = now;
      const hits = 7;
      for (let i = 0; i < hits; i++) {
        const settle = i / hits; // 0 -> 1, spacing grows as it settles
        const dur = 0.05 + settle * 0.03;
        noiseBurst(t, dur, { filterType: 'bandpass', freq: 1200 + Math.random() * 2200, q: 0.8, gain: 0.28 });
        tone(1800 + Math.random() * 1400, t, 0.02, { type: 'square', gain: 0.05 });
        t += 0.05 + settle * 0.045;
      }
    },

    diceResult(value) {
      const ac = ensureCtx();
      const now = ac.currentTime;
      tone(440 + value * 40, now, 0.18, { type: 'triangle', gain: 0.18, glideTo: 660 + value * 40 });
    },

    move() {
      const ac = ensureCtx();
      tone(520, ac.currentTime, 0.09, { type: 'sine', gain: 0.15 });
    },

    capture() {
      // A short sharp hiss, like a piece getting knocked off with a snap
      if (muted) return;
      const ac = ensureCtx();
      const now = ac.currentTime;
      noiseBurst(now, 0.32, { filterType: 'highpass', freq: 2800, q: 0.7, gain: 0.3 });
      noiseBurst(now + 0.02, 0.22, { filterType: 'bandpass', freq: 5000, q: 1.5, gain: 0.18 });
      tone(180, now, 0.1, { type: 'sawtooth', gain: 0.12, glideTo: 80 });
    },

    tokenHome() {
      const ac = ensureCtx();
      const now = ac.currentTime;
      [523, 659, 784].forEach((f, i) => tone(f, now + i * 0.09, 0.16, { type: 'triangle', gain: 0.18 }));
    },

    win() {
      const ac = ensureCtx();
      const now = ac.currentTime;
      [523, 659, 784, 1046].forEach((f, i) => tone(f, now + i * 0.12, 0.28, { type: 'triangle', gain: 0.2 }));
    },

    turnChime() {
      const ac = ensureCtx();
      tone(660, ac.currentTime, 0.1, { type: 'sine', gain: 0.1 });
    }
  };
})();
