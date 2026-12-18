/**
 * KOMA — 异界：逆位记忆 · procedural audio engine
 * ============================================================================
 * 100 % procedural Web Audio. No audio files, no fetches, no third-party code.
 *
 *  ┌─ SCORE ────────────────────────────────────────────────────────────────┐
 *  │ Eight original cues, written in D minor / D Phrygian and resolved in    │
 *  │ D major: title, intro, explore, combat (3 stems), boss (3 stems),       │
 *  │ victory, death, paused. Each cue is rendered offline at init through a  │
 *  │ bespoke synth score kit (detuned ensembles, formant choir, felt piano,  │
 *  │ bowed-metal noise, brass, organ, taiko / sub booms, gongs) with a       │
 *  │ generated convolution hall and stereo ping-pong delay. Loops are made   │
 *  │ seamless by rendering (loop + reverb tail) and folding the tail back    │
 *  │ into the head — so every echo/reverb that spills past the bar folds to  │
 *  │ the downbeat of the next loop.                                          │
 *  │ The KOMA leitmotif  A–C–B♭–A–F–G–E–D  threads the score (bell/piano on  │
 *  │ title, glass fragments on explore, strings & brass in combat, a         │
 *  │ monumental low-brass/organ statement for the Eraser, and a rising       │
 *  │ D-major transformation on victory).                                     │
 *  └─────────────────────────────────────────────────────────────────────────┘
 *
 *  ┌─ REALTIME ─────────────────────────────────────────────────────────────┐
 *  │ master → glue compressor → limiter → volume → destination              │
 *  │   ├─ music: muffle LP → cue crossfade groups → stems (intensity mix)   │
 *  │   └─ sfx:   dry + generated hall reverb send, one-shot synth voices    │
 *  │ Live "boot bed" (small oscillator pad) plays the first ~1–3 s while the │
 *  │ offline cue buffers finish rendering; all cues are then pre-rendered.   │
 *  └─────────────────────────────────────────────────────────────────────────┘
 *
 * Public contract:  createAudioEngine() → { init, unlock, sfx, setMusic,
 *   setIntensity, setPaused, setVolume, getState, dispose }
 * Extras:  MUSIC_STATES, SFX_NAMES, DBG / __qa hooks for verification.
 *
 * Audio only starts after init() (call it from a user gesture). Every method
 * is defensive: safe before init, after dispose, or with unknown arguments.
 * Nothing here logs to the console.
 *
 * INTEGRATION NOTES
 *  · setMusic() may be called before init(): the request is remembered and
 *    started as soon as the matching cue buffer exists. A live D-minor "boot
 *    bed" covers the first seconds while the opening cues render.
 *  · Cue rendering runs in the background (OfflineAudioContext, 32 kHz for
 *    ambient cues / 24 kHz for the denser combat+boss+victory+death cues).
 *    `getState().cueStatus` tells you what is queued / rendering / ready.
 *    Typical idle timings: title ≈2–3 s, intro ≈0.5–1 s, explore ≈2–3 s,
 *    combat ≈2–3 s, boss ≈4–5 s, rest ≈2 s (longer while the CPU is busy).
 *    An unready setMusic() request is queued ahead of the rest and starts the
 *    moment it is ready (the previous cue keeps playing meanwhile).
 *  · setMusic('paused') fades to the dedicated soft "ПАУЗА" cue; setPaused(true)
 *    low-passes + ducks whatever cue is playing (both are supported; the lead's
 *    current flow only uses setPaused, which is enough for pause screens).
 *  · sfx() options: { pitch, volume, pan, sprint, heavy, headshot }.
 *    Rate limits are built in per sound (see SFX_DEFS.gap); unknown names are
 *    recorded in getState().unknownSfx and never throw.
 *  · getState().levels exposes master/music/sfx RMS+peak from analysers;
 *    getState().errors collects any internal exceptions (should stay empty).
 */

/* ========================================================================== */
/*  Constants                                                                 */
/* ========================================================================== */

export const MUSIC_STATES = Object.freeze([
  'title', 'intro', 'explore', 'combat', 'boss', 'victory', 'death', 'paused',
]);

export const SFX_NAMES = Object.freeze([
  'uiHover', 'uiClick', 'uiBack', 'uiOpen', 'introRise',
  'rifleFire', 'rifleTail', 'dryFire', 'reloadStart', 'reloadEnd',
  'aimIn', 'aimOut', 'hit', 'headshot', 'kill', 'playerHurt', 'playerDeath',
  'footstep', 'jump', 'land', 'ability', 'abilityReady',
  'anchorStart', 'anchorSynced', 'waveClear', 'portalOpen',
  'enemyGrowl', 'enemySwing', 'enemyHit', 'enemyDeath',
  'wardenCast', 'wardenOrbHit', 'bossRoar', 'bossHit', 'bossPhase', 'bossDeath',
  'victory', 'pickup', 'alarm',
  // convenience extras (aliases / helpers the lead may find useful)
  'waveStart', 'phasePulse', 'enemyAlert',
]);

const TWO_PI = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * Safe upper bound for OscillatorNode.frequency on a given context.
 * Chromium warns (and clamps) when an oscillator frequency is set outside ±sr/2.
 * Stay at 45 % of the sample rate so detune / vibrato can never cross Nyquist:
 * 24 kHz offline cue → 10.8 kHz · 32 kHz cue → 14.4 kHz · 48 kHz realtime → 15 kHz.
 */
function oscCeil(ctx) {
  const sr = ctx && ctx.sampleRate ? ctx.sampleRate : 48000;
  return Math.min(15000, sr * 0.45);
}

const SEMITONES = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6,
  G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};
/** Note name → Hz. e.g. nf('D2') = 73.416, nf('A4') = 440. */
function nf(name) {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(String(name));
  if (!m) return 440;
  const midi = SEMITONES[m[1]] + (parseInt(m[2], 10) + 1) * 12;
  return 440 * Math.pow(2, (midi - 69) / 12);
}
const nfs = (arr) => arr.map(nf);

/** Tiny deterministic PRNG (mulberry32). */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/* ========================================================================== */
/*  Shared DSP resources: reverb IRs, noise beds, waveshaper curves            */
/* ========================================================================== */

const _driveCache = new Map();
/** tanh soft-clip curve for drive / warmth. */
function driveCurve(drive = 2) {
  const key = drive.toFixed(2);
  let c = _driveCache.get(key);
  if (c) return c;
  const n = 1024;
  c = new Float32Array(n);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * drive) / norm;
  }
  _driveCache.set(key, c);
  return c;
}

/** Transparent-below-0.6 soft clipper: guarantees the master can never exceed ±1. */
let _softClipCurve = null;
function softClipCurve() {
  if (_softClipCurve) return _softClipCurve;
  const n = 4096;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= 0.6 ? a : 0.6 + 0.4 * Math.tanh((a - 0.6) / 0.4);
    c[i] = Math.sign(x) * y;
  }
  _softClipCurve = c;
  return c;
}

/**
 * Generate a stereo hall impulse response (noise × exponential decay, with
 * sparse early reflections and progressively darker tail). Works on any
 * BaseAudioContext (OfflineAudioContext for the score, AudioContext for SFX).
 */
function makeReverbIR(ctx, opts = {}) {
  const sr = ctx.sampleRate;
  const seconds = opts.seconds ?? 3.8;
  const decay = opts.decay ?? 2.6;
  const bright = opts.bright ?? 0.5;
  const pre = Math.max(0, Math.round((opts.preDelay ?? 0.012) * sr));
  const len = Math.max(64, Math.round(seconds * sr));
  const buf = ctx.createBuffer(2, len, sr);
  const rng = mulberry32((opts.seed ?? 17) >>> 0);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0, hp = 0;
    for (let i = pre; i < len; i++) {
      const x = (i - pre) / (len - pre);
      const env = Math.pow(1 - x, decay);
      const n = rng() * 2 - 1;
      // one-pole low-pass whose cutoff falls over the tail (darker late reverb)
      const coef = 0.16 + bright * 0.42 * (1 - 0.72 * x);
      lp += (n - lp) * coef;
      hp += (lp - hp) * 0.08;
      d[i] = (lp - hp * 0.6) * env;
    }
    // sparse early reflections for a sense of room
    const refl = 7;
    for (let k = 0; k < refl; k++) {
      const at = pre + Math.floor((0.008 + rng() * 0.085) * sr);
      if (at < len) d[at] += (rng() * 2 - 1) * (0.22 + rng() * 0.34);
    }
    // clean head & tail
    const fade = Math.max(1, Math.floor(0.01 * sr));
    for (let i = 0; i < fade; i++) { const k = i / fade; d[pre + i] *= k; }
    for (let i = 0; i < fade * 3; i++) { d[len - 1 - i] *= i / (fade * 3); }
  }
  return buf;
}

/** White-noise bed (mono) reused by every noise voice. */
function makeNoiseBuffer(ctx, seconds = 3, seed = 1) {
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.round(seconds * sr));
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const rng = mulberry32(seed >>> 0);
  for (let i = 0; i < len; i++) d[i] = rng() * 2 - 1;
  return buf;
}

/* ========================================================================== */
/*  SCORE — offline synthesis kit                                              */
/* ========================================================================== */

/**
 * Build the offline FX bus: dry sum + convolution hall + stereo ping-pong
 * delay, all converging on the OfflineAudioContext destination. Instruments
 * connect to `dry`, `revIn` and `delIn` through `route()`.
 */
function createOfflineBus(ctx, opts = {}) {
  const seed = opts.seed ?? 1;
  const dry = ctx.createGain();
  dry.gain.value = 1;
  dry.connect(ctx.destination);

  const revIn = ctx.createGain();
  revIn.gain.value = 1;
  const conv = ctx.createConvolver();
  conv.normalize = true;
  conv.buffer = makeReverbIR(ctx, {
    seconds: opts.reverbSeconds ?? 4.0,
    decay: opts.reverbDecay ?? 2.5,
    bright: opts.reverbBright ?? 0.5,
    preDelay: 0.014,
    seed: seed + 101,
  });
  const revOut = ctx.createGain();
  revOut.gain.value = opts.reverbReturn ?? 0.95;
  revIn.connect(conv);
  conv.connect(revOut);
  revOut.connect(ctx.destination);

  let delIn = null;
  if (opts.delay !== false) {
    const time = opts.delayTime ?? 0.36;
    const fb = opts.delayFeedback ?? 0.36;
    delIn = ctx.createGain();
    delIn.gain.value = 1;
    const dL = ctx.createDelay(2.0); dL.delayTime.value = time;
    const dR = ctx.createDelay(2.0); dR.delayTime.value = time * 1.48;
    const damp = ctx.createBiquadFilter(); damp.type = 'lowpass'; damp.frequency.value = opts.delayDamp ?? 2600;
    const fbL = ctx.createGain(); fbL.gain.value = fb;
    const fbR = ctx.createGain(); fbR.gain.value = fb;
    const merger = ctx.createChannelMerger(2);
    const delOut = ctx.createGain(); delOut.gain.value = opts.delayReturn ?? 0.62;
    delIn.connect(dL); delIn.connect(dR);
    dL.connect(damp);
    damp.connect(merger, 0, 0);
    dR.connect(merger, 0, 1);
    damp.connect(fbL); fbL.connect(dR);
    dR.connect(fbR); fbR.connect(dL);
    merger.connect(delOut); delOut.connect(ctx.destination);
  }

  return {
    ctx, dry, revIn, delIn, loopLen: opts.loopLen ?? 1, tailLen: opts.tailLen ?? 1,
    noise: makeNoiseBuffer(ctx, 3, seed + 37),
  };
}

/**
 * The score synth kit. Every call schedules one musical gesture on the
 * offline context; the cue builders below are pure "sheet music" in seconds.
 */
function makeScoreKit(ctx, bus, rng) {
  const K = {};

  /** Destination routing: dry + optional reverb send + optional delay send + pan. */
  function route(o = {}) {
    const rev = o.rev || 0, del = o.del || 0, pan = o.pan || 0, level = o.level ?? 1;
    // fast path: no sends, centre, unity → connect straight to the dry sum
    if (!rev && !del && !pan && level === 1) return bus.dry;
    const g = ctx.createGain();
    g.gain.value = level;
    if (rev) { const s = ctx.createGain(); s.gain.value = rev; g.connect(s); s.connect(bus.revIn); }
    if (del && bus.delIn) { const s = ctx.createGain(); s.gain.value = del; g.connect(s); s.connect(bus.delIn); }
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      g.connect(p); p.connect(bus.dry);
    } else {
      g.connect(bus.dry);
    }
    return g;
  }
  K.route = route;

  /** Raw filtered-noise burst straight into an existing destination (no routing nodes). */
  function noiseInto(dest, o = {}) {
    const {
      t, dur = 0.1, level = 0.2, attack = 0.002, hold = 0, release = null,
      ftype = 'bandpass', f0 = 1000, f1 = null, q = 0.8, curve = 'exp', offset = null,
    } = o;
    if (level <= 0) return;
    const atk = Math.max(0.0008, Math.min(attack, dur));
    const rel = release == null ? Math.max(0.01, dur - atk - hold) : Math.max(0.01, release);
    const end = t + atk + hold + rel;
    const src = ctx.createBufferSource();
    src.buffer = bus.noise; src.loop = true;
    const filt = ctx.createBiquadFilter();
    filt.type = ftype; filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 != null) filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), end);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + atk);
    if (hold > 0) g.gain.setValueAtTime(level, t + atk + hold);
    if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, end);
    else g.gain.linearRampToValueAtTime(0, end);
    src.connect(filt); filt.connect(g); g.connect(dest);
    src.start(t, offset == null ? rng() * 2.1 : offset);
    src.stop(end + 0.04);
  }
  K.noiseInto = noiseInto;

  /* ---------------------------------------------------------------------- */
  /*  noise: filtered noise gesture (wind, risers, crashes, transient dust)  */
  /* ---------------------------------------------------------------------- */
  K.noise = function (o = {}) {
    const {
      t, dur = 0.5, level = 0.2, attack = 0.003, hold = 0, release = null,
      ftype = 'bandpass', f0 = 1000, f1 = null, q = 0.8, pan = 0, rev = 0,
      del = 0, curve = 'exp', offset = null,
    } = o;
    if (level <= 0) return;
    const out = route({ rev, del, pan });
    noiseInto(out, { t, dur, level, attack, hold, release, ftype, f0, f1, q, curve, offset });
  };

  /* ---------------------------------------------------------------------- */
  /*  sine: pure sustained tone with attack / sustain / release              */
  /* ---------------------------------------------------------------------- */
  K.sine = function (o = {}) {
    const {
      t, freq, f1 = null, dur = 1, level = 0.2, attack = 0.01, release = null,
      type = 'sine', pan = 0, rev = 0, del = 0, curve = 'exp', fCurve = 'exp',
      detune = 0, filter = null,
    } = o;
    if (level <= 0 || !freq) return;
    const atk = Math.max(0.001, Math.min(attack, dur * 0.9));
    const rel = Math.max(0.008, release == null ? Math.min(dur * 0.4, 1.5) : Math.min(release, dur - atk));
    const end = t + dur;
    const sustainEnd = Math.max(t + atk, end - rel);
    const out = route({ rev, del, pan });
    const fMax = oscCeil(ctx);
    const f0s = Math.min(fMax, Math.max(1, freq));
    const f1s = f1 != null ? Math.min(fMax, Math.max(1, f1)) : null;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0s, t);
    osc.detune.value = detune;
    if (f1s != null) {
      if (fCurve === 'exp') osc.frequency.exponentialRampToValueAtTime(f1s, end);
      else osc.frequency.linearRampToValueAtTime(f1s, end);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + atk);
    g.gain.setValueAtTime(level, sustainEnd);
    if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, end);
    else g.gain.linearRampToValueAtTime(0, end);
    let tail = osc;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type || 'lowpass';
      f.frequency.setValueAtTime(filter.f0 || 1200, t);
      if (filter.f1) f.frequency.exponentialRampToValueAtTime(filter.f1, end);
      f.Q.value = filter.q ?? 0.7;
      osc.connect(f); tail = f;
    }
    tail.connect(g); g.connect(out);
    osc.start(t); osc.stop(end + 0.04);
  };

  /* ---------------------------------------------------------------------- */
  /*  ens: detuned oscillator ensemble (string pad / drone / bowed shimmer)  */
  /* ---------------------------------------------------------------------- */
  K.ens = function (o = {}) {
    const {
      t, dur, freqs, type = 'sawtooth', voices = 3, detune = 8, attack = 1.5,
      release = 2.5, level = 0.5, cutoff = 1200, cutoffEnd = null, q = 0.6,
      spread = 0.6, vibrato = 0, vibRate = 4.6, rev = 0.35, del = 0,
      cutLfo = 0, cutLfoDepth = 0.35, pan = 0, trem = 0, tremRate = 8,
      drive = 0,
    } = o;
    if (!freqs || !freqs.length || level <= 0) return;
    const fMax = oscCeil(ctx);
    const atk = Math.max(0.004, Math.min(attack, dur * 0.85));
    const rel = Math.max(0.01, Math.min(release, dur - atk));
    const end = t + dur;
    const sustainEnd = Math.max(t + atk, end - rel);
    const perVoice = level / (freqs.length * Math.sqrt(Math.max(1, voices)));
    for (let ni = 0; ni < freqs.length; ni++) {
      const f = freqs[ni];
      if (!f || f <= 0) continue;
      const nPan = freqs.length > 1
        ? pan + spread * ((ni / (freqs.length - 1)) * 2 - 1) * (0.55 + rng() * 0.45)
        : pan;
      const out = route({ rev, del, pan: clamp(nPan, -1, 1) });
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass'; filt.Q.value = q;
      filt.frequency.setValueAtTime(Math.max(30, cutoff), t);
      if (cutoffEnd) filt.frequency.exponentialRampToValueAtTime(Math.max(30, cutoffEnd), end);
      if (cutLfo > 0) {
        const lfo = ctx.createOscillator(); lfo.type = 'sine';
        lfo.frequency.value = cutLfo;
        const lg = ctx.createGain(); lg.gain.value = Math.max(10, cutoff * cutLfoDepth);
        lfo.connect(lg); lg.connect(filt.frequency);
        lfo.start(t); lfo.stop(end + 0.05);
      }
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(perVoice, t + atk);
      env.gain.setValueAtTime(perVoice, sustainEnd);
      env.gain.linearRampToValueAtTime(0, end);
      filt.connect(env);
      let last = env;
      if (drive > 0) {
        const ws = ctx.createWaveShaper(); ws.curve = driveCurve(1 + drive * 2); ws.oversample = 'none';
        last.connect(ws); last = ws;
      }
      if (trem > 0) {
        const tg = ctx.createGain(); tg.gain.value = 1 - trem;
        const lo = ctx.createOscillator(); lo.type = 'sine'; lo.frequency.value = tremRate;
        const lg = ctx.createGain(); lg.gain.value = trem;
        lo.connect(lg); lg.connect(tg.gain);
        lo.start(Math.max(0, t)); lo.stop(end + 0.05);
        last.connect(tg); last = tg;
      }
      last.connect(out);
      let vLfo = null, vLfoGain = null;
      if (vibrato > 0) {
        vLfo = ctx.createOscillator(); vLfo.type = 'sine';
        vLfo.frequency.value = vibRate * (0.9 + rng() * 0.2);
        vLfoGain = ctx.createGain(); vLfoGain.gain.value = vibrato;
        vLfo.connect(vLfoGain);
        vLfo.start(t); vLfo.stop(end + 0.05);
      }
      for (let v = 0; v < voices; v++) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = Math.min(fMax, f);
        osc.detune.value = (rng() * 2 - 1) * detune;
        if (vLfoGain) vLfoGain.connect(osc.detune);
        osc.connect(filt);
        osc.start(t); osc.stop(end + 0.05);
      }
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  choir: formant-shaped saw ensemble ("ah / oh / oo / eh")               */
  /* ---------------------------------------------------------------------- */
  const VOWELS = {
    ah: [[800, 12, 1.8], [1150, 9, 3.2], [2900, 6, 5.5]],
    oh: [[460, 12, 1.8], [820, 9, 3.2], [2830, 5, 6.0]],
    oo: [[350, 12, 1.8], [620, 8, 3.0], [2700, 4, 6.0]],
    eh: [[560, 11, 1.8], [1770, 8, 3.4], [2500, 6, 5.5]],
    ee: [[320, 11, 1.8], [2100, 7, 3.6], [2900, 6, 5.8]],
  };
  K.choir = function (o = {}) {
    const {
      t, dur, freqs, vowel = 'ah', voices = 3, detune = 10, level = 0.45,
      attack = 1.8, release = 2.4, spread = 0.75, pan = 0, rev = 0.55,
      del = 0, vibrato = 7, vibRate = 4.9, cutoff = 4200,
    } = o;
    if (!freqs || !freqs.length || level <= 0) return;
    const fMax = oscCeil(ctx);
    const V = VOWELS[vowel] || VOWELS.ah;
    const atk = Math.max(0.02, Math.min(attack, dur * 0.8));
    const rel = Math.max(0.03, Math.min(release, dur - atk));
    const end = t + dur;
    const sustainEnd = Math.max(t + atk, end - rel);
    const perNote = level / Math.sqrt(freqs.length);
    for (let ni = 0; ni < freqs.length; ni++) {
      const f = freqs[ni];
      const nPan = freqs.length > 1 ? pan + spread * ((ni / (freqs.length - 1)) * 2 - 1) * (0.6 + rng() * 0.4) : pan;
      const out = route({ rev, del, pan: clamp(nPan, -1, 1) });
      const pre = ctx.createGain(); pre.gain.value = 1 / Math.sqrt(voices);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 130; hp.Q.value = 0.5;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff; lp.Q.value = 0.5;
      pre.connect(hp); hp.connect(lp);
      let prev = lp;
      for (const [ff, gainDb, q] of V) {
        const pk = ctx.createBiquadFilter();
        pk.type = 'peaking';
        pk.frequency.value = ff * (f > 300 ? 1.0 : 0.92);
        pk.Q.value = q;
        pk.gain.value = gainDb;
        prev.connect(pk); prev = pk;
      }
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(perNote, t + atk);
      env.gain.setValueAtTime(perNote, sustainEnd);
      env.gain.linearRampToValueAtTime(0, end);
      prev.connect(env); env.connect(out);
      let vLfo = null, vLfoGain = null;
      if (vibrato > 0) {
        vLfo = ctx.createOscillator(); vLfo.type = 'sine';
        vLfo.frequency.value = vibRate * (0.88 + rng() * 0.24);
        vLfoGain = ctx.createGain(); vLfoGain.gain.value = vibrato * 0.9;
        vLfo.connect(vLfoGain);
        vLfo.start(t); vLfo.stop(end + 0.05);
      }
      for (let v = 0; v < voices; v++) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = Math.min(fMax, f);
        osc.detune.value = (rng() * 2 - 1) * detune;
        if (vLfoGain) vLfoGain.connect(osc.detune);
        osc.connect(pre);
        osc.start(t); osc.stop(end + 0.05);
      }
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  bell / piano / celesta / temple bell / gong (additive inharmonic)      */
  /* ---------------------------------------------------------------------- */
  const BELL_TYPES = {
    glass: {
      partials: [[1, 1, 1], [2.0, 0.2, 0.75], [2.76, 0.3, 0.6], [4.07, 0.15, 0.42], [5.4, 0.1, 0.3]],
      attack: 0.003,
    },
    celesta: {
      partials: [[1, 1, 1], [2.0, 0.35, 0.55], [3.0, 0.15, 0.38], [4.1, 0.09, 0.28]],
      attack: 0.003,
    },
    piano: {
      partials: [[1, 1, 1], [2.0, 0.4, 0.65], [3.0, 0.18, 0.45], [4.0, 0.1, 0.34], [5.0, 0.06, 0.26], [6.0, 0.035, 0.2]],
      attack: 0.006,
    },
    temple: {
      partials: [[0.5, 0.4, 1], [1, 1, 1], [1.48, 0.55, 0.82], [2.03, 0.4, 0.68], [2.7, 0.3, 0.55], [3.54, 0.2, 0.42], [4.6, 0.14, 0.33], [5.8, 0.09, 0.26], [7.3, 0.06, 0.2]],
      attack: 0.003,
    },
    gong: {
      partials: [[1, 0.7, 1], [1.48, 0.7, 0.9], [2.03, 0.6, 0.8], [2.62, 0.48, 0.68], [3.37, 0.4, 0.6], [4.12, 0.32, 0.5], [5.3, 0.25, 0.42], [6.7, 0.2, 0.34], [8.1, 0.15, 0.28], [9.9, 0.1, 0.22], [12.4, 0.06, 0.16]],
      attack: 0.006,
    },
  };
  K.bell = function (o = {}) {
    const {
      t, freq, dur = 3.5, level = 0.3, type = 'glass', pan = 0, rev = 0.55,
      del = 0.15, attack = null, spread = 0,
    } = o;
    if (!freq || level <= 0) return;
    const P = BELL_TYPES[type] || BELL_TYPES.glass;
    const atk = Math.max(0.001, attack == null ? P.attack : attack);
    const total = P.partials.reduce((s, p) => s + p[1], 0);
    const fMax = oscCeil(ctx);
    const out = route({ rev, del, pan: clamp(pan, -1, 1) });
    for (const [ratio, amp, dScale] of P.partials) {
      const f = freq * ratio * (1 + (rng() * 2 - 1) * 0.0009);
      // never schedule a partial above Nyquist (Chromium clamps + warns there)
      if (f > fMax || f < 24) continue;
      const osc = ctx.createOscillator();
      osc.type = 'sine'; osc.frequency.value = f;
      osc.detune.value = (rng() * 2 - 1) * 4;
      const g = ctx.createGain();
      const peak = level * (amp / total);
      const d = Math.max(0.05, dur * dScale);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + atk);
      g.gain.exponentialRampToValueAtTime(0.00008, t + atk + d);
      osc.connect(g); g.connect(out);
      osc.start(t); osc.stop(t + atk + d + 0.04);
    }
    // felt hammer / stick contact for piano-like attacks
    if (type === 'piano') {
      noiseInto(out, { t, dur: 0.028, level: level * 0.14, ftype: 'bandpass', f0: Math.min(5000, freq * 4), q: 1.2, attack: 0.001 });
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  brass: low-pass-swept saw stack with warm drive and delayed vibrato    */
  /* ---------------------------------------------------------------------- */
  K.brass = function (o = {}) {
    const {
      t, freq, dur = 1, level = 0.45, attack = 0.07, release = 0.2,
      cutoff = 1500, pan = 0, rev = 0.4, del = 0.05, drive = 0.55,
      vibrato = 5, sub = 0.5, q = 1.1, fifth = 0,
    } = o;
    if (!freq || level <= 0) return;
    const fMax = oscCeil(ctx);
    const f0s = Math.min(fMax, Math.max(1, freq));
    const atk = Math.max(0.008, Math.min(attack, dur * 0.5));
    const rel = Math.max(0.02, Math.min(release, dur * 0.6));
    const end = t + dur;
    const sustainEnd = Math.max(t + atk, end - rel);
    const out = route({ rev, del, pan });
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass'; filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(70, cutoff * 0.26), t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff), t + atk + 0.06);
    filt.frequency.exponentialRampToValueAtTime(Math.max(90, cutoff * 0.62), sustainEnd);
    const ws = ctx.createWaveShaper();
    ws.curve = driveCurve(1 + drive * 2); ws.oversample = 'none';
    filt.connect(ws);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + atk);
    env.gain.setValueAtTime(level, sustainEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    ws.connect(env); env.connect(out);
    let vLfo = null, vLfoGain = null;
    if (vibrato > 0) {
      vLfo = ctx.createOscillator(); vLfo.type = 'sine';
      vLfo.frequency.value = 4.7 + rng() * 0.6;
      vLfoGain = ctx.createGain(); vLfoGain.gain.value = vibrato;
      vLfo.connect(vLfoGain);
      vLfo.start(t + 0.12); vLfo.stop(end + 0.05);
    }
    const dets = [-6, 7];
    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth'; osc.frequency.value = f0s;
      osc.detune.value = dets[i] + (rng() * 2 - 1) * 3;
      osc.frequency.setValueAtTime(Math.min(fMax, Math.max(10, f0s * 0.985)), t);
      osc.frequency.exponentialRampToValueAtTime(f0s, t + Math.min(0.1, dur * 0.3));
      if (vLfoGain) vLfoGain.connect(osc.detune);
      osc.connect(filt); osc.start(t); osc.stop(end + 0.04);
    }
    if (sub > 0) {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth';
      osc.frequency.value = Math.min(fMax, f0s / 2); osc.detune.value = (rng() * 2 - 1) * 4;
      const sg = ctx.createGain(); sg.gain.value = sub;
      osc.connect(sg); sg.connect(filt); osc.start(t); osc.stop(end + 0.04);
    }
    if (fifth > 0) {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth';
      osc.frequency.value = Math.min(fMax, f0s * 1.5); osc.detune.value = 5 + (rng() * 2 - 1) * 3;
      const fg = ctx.createGain(); fg.gain.value = fifth;
      osc.connect(fg); fg.connect(filt); osc.start(t); osc.stop(end + 0.04);
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  organ: additive drawbar sine stack (solemn / ecclesiastical)           */
  /* ---------------------------------------------------------------------- */
  K.organ = function (o = {}) {
    const {
      t, freq, dur = 2, level = 0.25, attack = 0.15, release = 0.5,
      pan = 0, rev = 0.5, del = 0, bars = [[1, 1], [2, 0.55], [3, 0.3], [4, 0.28], [5, 0.1], [6, 0.14], [8, 0.08]],
    } = o;
    if (!freq || level <= 0) return;
    const atk = Math.max(0.01, Math.min(attack, dur * 0.5));
    const rel = Math.max(0.02, Math.min(release, dur * 0.6));
    const end = t + dur;
    const sustainEnd = Math.max(t + atk, end - rel);
    const out = route({ rev, del, pan });
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + atk);
    env.gain.setValueAtTime(1, sustainEnd);
    env.gain.linearRampToValueAtTime(0, end);
    env.connect(out);
    const total = bars.reduce((s, b) => s + b[1], 0);
    const fCap = Math.min(8500, oscCeil(ctx));
    for (const [h, a] of bars) {
      const f = freq * h;
      if (f > fCap) continue;
      const copies = h === 1 ? 2 : 1;
      for (let c = 0; c < copies; c++) {
        const osc = ctx.createOscillator(); osc.type = 'sine';
        osc.frequency.value = f;
        osc.detune.value = copies === 2 ? (c === 0 ? -4.5 : 4.5) : (rng() * 2 - 1) * 3;
        const g = ctx.createGain();
        g.gain.value = level * (a / total) * (copies === 2 ? 0.62 : 1);
        osc.connect(g); g.connect(env);
        osc.start(t); osc.stop(end + 0.04);
      }
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  taiko: pitched sine drop + skin noise + stick + (optional) sub         */
  /* ---------------------------------------------------------------------- */
  K.taiko = function (o = {}) {
    const {
      t, f = 60, level = 0.7, dur = 0.62, pan = 0, rev = 0.3, del = 0,
      drive = 1.2, sub = 0.35, stick = 0.25,
    } = o;
    if (level <= 0) return;
    const fMax = oscCeil(ctx);
    const out = route({ rev, pan, del });
    const ws = ctx.createWaveShaper();
    ws.curve = driveCurve(drive); ws.oversample = 'none';
    ws.connect(out);
    // pitched body
    const o1 = ctx.createOscillator(); o1.type = 'sine';
    o1.frequency.setValueAtTime(Math.min(fMax, f * 1.85), t);
    o1.frequency.exponentialRampToValueAtTime(Math.min(fMax, Math.max(18, f * 1.02)), t + 0.06);
    o1.frequency.exponentialRampToValueAtTime(Math.min(fMax, Math.max(16, f * 0.8)), t + dur * 0.95);
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0, t);
    g1.gain.linearRampToValueAtTime(level, t + 0.005);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.connect(g1); g1.connect(ws);
    o1.start(t); o1.stop(t + dur + 0.04);
    if (sub > 0) {
      const o3 = ctx.createOscillator(); o3.type = 'sine';
      o3.frequency.setValueAtTime(Math.min(fMax, Math.max(26, f * 0.72)), t);
      o3.frequency.exponentialRampToValueAtTime(Math.min(fMax, Math.max(22, f * 0.5)), t + dur * 1.1);
      const g3 = ctx.createGain();
      g3.gain.setValueAtTime(0, t);
      g3.gain.linearRampToValueAtTime(level * sub, t + 0.012);
      g3.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.3);
      o3.connect(g3); g3.connect(out);
      o3.start(t); o3.stop(t + dur * 1.3 + 0.04);
    }
    // skin / stick noise
    noiseInto(out, { t, dur: 0.085, level: level * 0.52, ftype: 'bandpass', f0: Math.max(120, f * 2.7), q: 0.9, attack: 0.002 });
    if (stick > 0) noiseInto(out, { t, dur: 0.016, level: level * stick, ftype: 'highpass', f0: 1500, q: 0.7, attack: 0.001 });
  };

  /* ---------------------------------------------------------------------- */
  /*  boom: cinematic sub drop + war drum + low air                                   */
  /* ---------------------------------------------------------------------- */
  K.boom = function (o = {}) {
    const { t, level = 0.9, f = 48, dur = 2.4, rev = 0.5, pan = 0 } = o;
    if (level <= 0) return;
    K.sine({ t, freq: f * 2.2, f1: f * 0.58, dur, level: level * 0.8, attack: 0.006, release: dur * 0.86, pan, rev: rev * 0.3, curve: 'exp' });
    K.taiko({ t, f: Math.max(38, f), level: level * 0.85, dur: Math.min(1.5, dur * 0.6), rev: rev * 0.7, pan, drive: 1.7, sub: 0.5 });
    K.noise({ t, dur: dur * 0.42, level: level * 0.55, ftype: 'lowpass', f0: 950, f1: 70, q: 0.6, attack: 0.002, rev: rev * 0.7, pan });
    K.noise({ t, dur: 0.14, level: level * 0.3, ftype: 'bandpass', f0: 1900, f1: 380, q: 0.6, attack: 0.001, rev: rev * 0.6, pan });
  };

  /* ---------------------------------------------------------------------- */
  /*  heart: double "lub-dub" sub pulse                                        */
  /* ---------------------------------------------------------------------- */
  K.heart = function (o = {}) {
    const { t, f = 44, level = 0.34, gap = 0.16, second = 0.72, rev = 0.03, pan = 0 } = o;
    if (level <= 0) return;
    const out = route({ rev, pan });
    const hits = [[0, 1.12, 1, 0.25], [gap, 0.96, second, 0.2]];
    for (const [dt, fs, lv, d] of hits) {
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(Math.min(oscCeil(ctx), f * fs * 1.28), t + dt);
      osc.frequency.exponentialRampToValueAtTime(Math.min(oscCeil(ctx), Math.max(16, f * fs * 0.68)), t + dt + d);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + dt);
      g.gain.linearRampToValueAtTime(level * lv, t + dt + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + d);
      osc.connect(g); g.connect(out);
      osc.start(t + dt); osc.stop(t + dt + d + 0.04);
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  ost: short spiccato / low-string ostinato note                          */
  /* ---------------------------------------------------------------------- */
  K.ost = function (o = {}) {
    const {
      t, freq, dur = 0.1, level = 0.18, cutoff = 900, q = 1.1, pan = 0,
      rev = 0.22, del = 0.06, type = 'sawtooth', voices = 2, detune = 7,
      attack = 0.006, drive = 0, sub = 0, bowNoise = 0.2,
    } = o;
    if (!freq || level <= 0) return;
    const fMax = oscCeil(ctx);
    const out = route({ rev, del, pan });
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass'; filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(60, cutoff * 1.7), t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(50, cutoff * 0.55), t + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let last = filt;
    if (drive > 0) { const ws = ctx.createWaveShaper(); ws.curve = driveCurve(1 + drive * 2); filt.connect(ws); last = ws; }
    last.connect(env); env.connect(out);
    for (let v = 0; v < voices; v++) {
      const osc = ctx.createOscillator(); osc.type = type;
      osc.frequency.value = Math.min(fMax, freq);
      osc.detune.value = (rng() * 2 - 1) * detune;
      osc.connect(filt); osc.start(t); osc.stop(t + dur + 0.03);
    }
    if (sub > 0) {
      const so = ctx.createOscillator(); so.type = 'sine'; so.frequency.value = Math.min(fMax, freq / 2);
      const sg = ctx.createGain(); sg.gain.value = sub;
      so.connect(sg); sg.connect(env); so.start(t); so.stop(t + dur + 0.03);
    }
    if (bowNoise > 0) K.noise({ t, dur: 0.028, level: level * bowNoise, ftype: 'bandpass', f0: Math.min(6000, freq * 5), q: 1.4, attack: 0.001, rev: rev * 0.5, pan });
  };

  /* ---------------------------------------------------------------------- */
  /*  bass: driven low synth pulse for combat / boss ostinatos               */
  /* ---------------------------------------------------------------------- */
  K.bass = function (o = {}) {
    const {
      t, freq, dur = 0.18, level = 0.4, cutoff = 420, drive = 0.5,
      pan = 0, rev = 0, del = 0, attack = 0.006, sub = 0.7, q = 1.2,
    } = o;
    if (!freq || level <= 0) return;
    const fMax = oscCeil(ctx);
    const out = route({ rev, del, pan });
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass'; filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(60, cutoff * 2.3), t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(50, cutoff * 0.55), t + dur);
    const ws = ctx.createWaveShaper(); ws.curve = driveCurve(1 + drive * 2); ws.oversample = 'none';
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    filt.connect(ws); ws.connect(env); env.connect(out);
    for (const dt of [-5, 6]) {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth';
      osc.frequency.value = Math.min(fMax, freq); osc.detune.value = dt;
      osc.connect(filt); osc.start(t); osc.stop(t + dur + 0.03);
    }
    if (sub > 0) {
      const so = ctx.createOscillator(); so.type = 'sine';
      so.frequency.value = Math.min(fMax, freq);
      const sg = ctx.createGain(); sg.gain.value = sub;
      so.connect(sg); sg.connect(env); so.start(t); so.stop(t + dur + 0.03);
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  anvil: industrial metallic clank (inharmonic partials + clank noise)   */
  /* ---------------------------------------------------------------------- */
  K.anvil = function (o = {}) {
    const { t, freq = 392, level = 0.2, dur = 0.5, pan = 0, rev = 0.35, del = 0.06, pitch = 1 } = o;
    if (level <= 0) return;
    const out = route({ rev, del, pan });
    const ratios = [1, 1.51, 2.13, 2.89, 3.72, 4.91, 6.3];
    const fMax = oscCeil(ctx);
    let total = 0; for (let i = 0; i < ratios.length; i++) total += 1 / (1 + i * 0.7);
    for (let i = 0; i < ratios.length; i++) {
      const f = freq * pitch * ratios[i];
      if (f > fMax) continue;
      const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = f;
      osc.detune.value = (rng() * 2 - 1) * 8;
      const g = ctx.createGain();
      const peak = level * ((1 / (1 + i * 0.7)) / total);
      const d = dur * (0.9 - i * 0.09);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.06, d));
      osc.connect(g); g.connect(out);
      osc.start(t); osc.stop(t + Math.max(0.06, d) + 0.03);
    }
    noiseInto(out, { t, dur: 0.035, level: level * 0.7, ftype: 'bandpass', f0: 3200, q: 1.4, attack: 0.001 });
    noiseInto(out, { t, dur: 0.1, level: level * 0.35, ftype: 'lowpass', f0: 500, q: 0.6, attack: 0.002 });
  };

  return K;
}

/* ========================================================================== */
/*  SCORE — cue definitions (timing, stems, loudness targets)                  */
/* ========================================================================== */

/**
 * Each cue is rendered as one or more stems. Stems are sample-aligned and
 * always loop together; `setIntensity` only re-mixes their gains, so the
 * arrangement never loses sync. `iMin..iMax` is the layer gain at intensity 0
 * → 1 across the `i0..i1` window (smooth-stepped).
 *
 * `rms` / `peak` are the normalisation targets applied after tail-folding.
 * Music sits roughly −22…−17 dBFS RMS so SFX transients stay clearly on top.
 */
const CUE_DEFS = {
  title: {
    label: 'ПРОБУЖДЕНИЕ · Awakening',
    loop: 32, tail: 5.0,
    reverb: { seconds: 4.6, decay: 2.4, bright: 0.52 },
    delay: { time: 0.42, feedback: 0.34, return: 0.6 },
    stems: [{ id: 'main', rms: 0.085, peak: 0.62, weight: 1, iMin: 1, iMax: 1, i0: 0, i1: 1 }],
  },
  intro: {
    label: 'ПЕРЕДАЧА · Transmission',
    loop: 12, tail: 5.0,
    reverb: { seconds: 4.6, decay: 2.4, bright: 0.5 },
    delay: { time: 0.4, feedback: 0.3, return: 0.5 },
    stems: [{ id: 'main', rms: 0.105, peak: 0.88, weight: 1, iMin: 1, iMax: 1, i0: 0, i1: 1 }],
  },
  explore: {
    label: 'ОБРАТНЫЙ ГОРОД · The Inverted City',
    loop: 32, tail: 5.0,
    reverb: { seconds: 4.8, decay: 2.5, bright: 0.48 },
    delay: { time: 0.46, feedback: 0.36, return: 0.58 },
    stems: [{ id: 'main', rms: 0.07, peak: 0.5, weight: 1, iMin: 1, iMax: 1, i0: 0, i1: 1 }],
  },
  combat: {
    label: 'ОЧИЩЕНИЕ · Cleansing',
    loop: 15, tail: 4.0, rate: 24000,
    reverb: { seconds: 3.2, decay: 2.0, bright: 0.52 },
    delay: { time: 0.234375, feedback: 0.26, return: 0.42 },
    stems: [
      { id: 'base', rms: 0.095, peak: 0.8, weight: 1, iMin: 1, iMax: 1, i0: 0, i1: 1 },
      { id: 'mid', rms: 0.07, peak: 0.65, weight: 1, iMin: 0.34, iMax: 1, i0: 0, i1: 0.62 },
      { id: 'high', rms: 0.065, peak: 0.6, weight: 1, iMin: 0, iMax: 1, i0: 0.18, i1: 0.88 },
    ],
  },
  boss: {
    label: 'ЗАБЫТЬ · The Eraser',
    loop: 20, tail: 4.5, rate: 24000,
    reverb: { seconds: 4.0, decay: 2.2, bright: 0.5 },
    delay: { time: 0.375, feedback: 0.3, return: 0.45 },
    stems: [
      { id: 'base', rms: 0.1, peak: 0.82, weight: 1, iMin: 1, iMax: 1, i0: 0, i1: 1 },
      { id: 'mid', rms: 0.07, peak: 0.65, weight: 1, iMin: 0.42, iMax: 1, i0: 0, i1: 0.55 },
      { id: 'high', rms: 0.065, peak: 0.6, weight: 1, iMin: 0, iMax: 1, i0: 0.12, i1: 0.86 },
    ],
  },
  victory: {
    label: 'ПРОЩЕНИЕ · Release',
    loop: 32, tail: 5.0, rate: 24000,
    reverb: { seconds: 5.0, decay: 2.4, bright: 0.58 },
    delay: { time: 0.5, feedback: 0.38, return: 0.6 },
    stems: [{ id: 'main', rms: 0.095, peak: 0.7, weight: 1, iMin: 1, iMax: 1, i0: 0, i1: 1 }],
  },
  death: {
    label: 'ТИШИНА · Silence',
    loop: 24, tail: 5.5, rate: 24000,
    reverb: { seconds: 5.2, decay: 2.6, bright: 0.42 },
    delay: { time: 0.52, feedback: 0.33, return: 0.5 },
    stems: [{ id: 'main', rms: 0.065, peak: 0.52, weight: 1, iMin: 1, iMax: 1, i0: 0, i1: 1 }],
  },
  paused: {
    label: 'ПАУЗА · Suspended',
    loop: 12, tail: 4.5,
    reverb: { seconds: 4.0, decay: 2.6, bright: 0.38 },
    delay: { time: 0.5, feedback: 0.3, return: 0.45 },
    stems: [{ id: 'main', rms: 0.05, peak: 0.35, weight: 1, iMin: 1, iMax: 1, i0: 0, i1: 1 }],
  },
};

/* ========================================================================== */
/*  SCORE — cue builders ("sheet music" in seconds)                            */
/* ========================================================================== */

const CUE_BUILDERS = {
  /* ---------------------------------------------------------------------- */
  /*  TITLE — ПРОБУЖДЕНИЕ · 60 BPM, 8 bars. Dm(add9) → B♭/D → Gm(add9) → Asus */
  /*  A slow waking dream: deep D pedal, breath-pad, distant choir, the       */
  /*  leitmotif A–C–B♭–A–F–G–E–D on felt piano and glass, heartbeat,           */
  /*  bowed-metal harmonics, sub swells, dust, temple bells.                   */
  /* ---------------------------------------------------------------------- */
  title: {
    main(K, ctx, bus, rng, def) {
      const L = def.loop;

      // deep D pedal + breathing saw bed
      K.sine({ t: 0, freq: nf('D1'), dur: L, level: 0.5, attack: 3.0, release: 5.0, rev: 0.06 });
      K.sine({ t: 0, freq: nf('A1'), dur: L, level: 0.16, attack: 4.0, release: 5.0, rev: 0.12 });
      K.ens({
        t: 0, dur: L, freqs: nfs(['D2', 'A2', 'D3']), type: 'sawtooth', voices: 2, detune: 9,
        level: 0.2, attack: 4.0, release: 5.0, cutoff: 170, cutoffEnd: 330, q: 0.9,
        spread: 0.5, rev: 0.35, cutLfo: 0.0625, cutLfoDepth: 0.4,
      });

      // string pads — one chord every 8 s
      const chords = [
        { t: 0, dur: 10.4, cut: 620, notes: ['D2', 'A2', 'D3', 'F3', 'A3', 'E4'] },
        { t: 8, dur: 10.0, cut: 700, notes: ['D2', 'Bb2', 'D3', 'F3', 'Bb3', 'D4', 'A4'] },
        { t: 16, dur: 10.0, cut: 760, notes: ['D2', 'G2', 'D3', 'G3', 'Bb3', 'D4', 'A4'] },
        { t: 24, dur: 8.0, cut: 840, notes: ['D2', 'A2', 'E3', 'A3', 'D4', 'E4'] },
      ];
      for (const c of chords) {
        K.ens({
          t: c.t, dur: c.dur, freqs: nfs(c.notes), type: 'sawtooth', voices: 2, detune: 10,
          level: 0.36, attack: 2.8, release: 3.6, cutoff: c.cut, cutoffEnd: c.cut * 1.5,
          q: 0.8, spread: 0.9, vibrato: 4.5, vibRate: 4.3, rev: 0.5, del: 0.07,
          cutLfo: 0.125, cutLfoDepth: 0.25,
        });
      }

      // distant choir: oo → oh → oh → ah
      const choirs = [
        { t: 2.0, dur: 7.2, notes: ['D3', 'A3', 'D4', 'F4'], vowel: 'oo', level: 0.36 },
        { t: 9.4, dur: 7.2, notes: ['D3', 'Bb3', 'D4', 'F4'], vowel: 'oh', level: 0.38 },
        { t: 17.2, dur: 7.2, notes: ['D3', 'G3', 'Bb3', 'D4'], vowel: 'oh', level: 0.38 },
        { t: 24.8, dur: 7.0, notes: ['A3', 'D4', 'E4', 'A4'], vowel: 'ah', level: 0.36 },
      ];
      for (const c of choirs) {
        K.choir({
          t: c.t, dur: c.dur, freqs: nfs(c.notes), vowel: c.vowel, level: c.level,
          attack: 2.2, release: 2.8, voices: 2, rev: 0.68, del: 0.06, spread: 0.85,
          pan: c.vowel === 'ah' ? 0.1 : 0,
        });
      }
      K.choir({
        t: 12.4, dur: 6.2, freqs: nfs(['A4', 'D5']), vowel: 'ah', level: 0.22,
        attack: 2.6, release: 2.8, voices: 2, rev: 0.8, spread: 0.6, pan: 0.1,
      });

      // the KOMA leitmotif — felt piano + glass octave, two statements
      const motif = [
        ['A4', 0.7], ['C5', 2.65], ['Bb4', 4.6], ['A4', 6.55],
        ['F4', 8.5], ['G4', 10.45], ['E4', 12.4], ['D4', 14.35],
        ['A4', 17.0], ['C5', 18.95], ['Bb4', 20.9], ['A4', 22.85],
        ['F4', 24.8], ['G4', 26.75], ['E4', 28.7], ['D4', 30.5],
      ];
      motif.forEach(([name, t], i) => {
        const f = nf(name);
        const pan = ((i % 2) ? 0.16 : -0.16) + (rng() * 2 - 1) * 0.08;
        K.bell({ t, freq: f, dur: 3.6, level: 0.32, type: 'piano', pan, rev: 0.62, del: 0.25 });
        K.bell({ t: t + 0.012, freq: f * 2, dur: 2.8, level: 0.085, type: 'glass', pan: -pan * 0.6, rev: 0.7, del: 0.3 });
        if (t > 16) K.sine({ t, freq: f / 2, dur: 3.2, level: 0.1, attack: 0.08, release: 2.2, type: 'triangle', rev: 0.5, pan: pan * 0.5 });
      });

      // slow heartbeat, every 2 s
      for (let i = 0; i < 15; i++) {
        K.heart({ t: 2 + i * 2, f: 43, level: 0.34 + (i % 2) * 0.03, gap: 0.17, second: 0.7, rev: 0.02 });
      }

      // sub swells at chord changes
      for (const t of [7.1, 15.1, 23.1, 30.9]) {
        K.sine({ t, freq: 45, f1: 31, dur: 3.2, level: 0.3, attack: 1.3, release: 1.6, rev: 0.08 });
      }

      // bowed metal + high glass halo
      K.noise({ t: 6.2, attack: 3.2, hold: 0.4, release: 4.0, level: 0.05, ftype: 'bandpass', f0: 1300, f1: 2300, q: 18, pan: -0.35, rev: 0.85 });
      K.noise({ t: 21.0, attack: 3.6, hold: 0.5, release: 4.1, level: 0.055, ftype: 'bandpass', f0: 2400, f1: 1450, q: 14, pan: 0.4, rev: 0.85 });
      K.ens({
        t: 10.5, dur: 12.0, freqs: nfs(['A5', 'E6']), type: 'sine', voices: 1, level: 0.05,
        attack: 4.0, release: 4.0, cutoff: 5000, q: 0.5, spread: 0.5, vibrato: 8, vibRate: 4.1,
        rev: 0.85, pan: 0.15,
      });

      // temple bells + high shimmer
      K.bell({ t: 0.15, freq: nf('D3'), dur: 7.5, level: 0.22, type: 'temple', rev: 0.7, del: 0.15 });
      K.bell({ t: 16.2, freq: nf('A2'), dur: 7.0, level: 0.2, type: 'temple', rev: 0.72, del: 0.15, pan: -0.12 });
      K.bell({ t: 24.1, freq: nf('F3'), dur: 6.5, level: 0.16, type: 'temple', rev: 0.72, del: 0.15, pan: 0.12 });
      K.noise({ t: 14.5, attack: 2.0, hold: 0.3, release: 2.2, level: 0.028, ftype: 'highpass', f0: 5000, q: 0.6, rev: 0.7, pan: 0.3 });
      K.noise({ t: 29.0, attack: 1.6, hold: 0.2, release: 1.8, level: 0.028, ftype: 'highpass', f0: 5000, q: 0.6, rev: 0.7, pan: -0.25 });

      // memory dust — tiny film crackles
      for (let i = 0; i < 18; i++) {
        K.noise({
          t: rng() * 31.4, dur: 0.012 + rng() * 0.022, level: 0.012 + rng() * 0.024,
          ftype: 'bandpass', f0: 2200 + rng() * 3600, q: 3, attack: 0.001,
          pan: rng() * 2 - 1, rev: 0.3,
        });
      }
    },
  },

  /* ---------------------------------------------------------------------- */
  /*  INTRO — ПЕРЕДАЧА · 12 s. Slow unquiet rise, accelerating heartbeat,    */
  /*  choir + cluster climbing to a colossal impact at 7.65 s, then a warm   */
  /*  D-minor wash. Runs straight into explore.                               */
  /* ---------------------------------------------------------------------- */
  intro: {
    main(K, ctx, bus, rng, def) {
      // deep bed rising
      K.sine({ t: 0, freq: 36.7, dur: 7.7, level: 0.5, attack: 1.5, release: 0.25, rev: 0.08 });
      K.ens({
        t: 0, dur: 7.75, freqs: nfs(['D2', 'A2', 'D3']), type: 'sawtooth', voices: 2, detune: 9,
        level: 0.36, attack: 6.5, release: 0.2, cutoff: 140, cutoffEnd: 850, q: 1.0,
        spread: 0.7, rev: 0.45, cutLfo: 0.45, cutLfoDepth: 0.35,
      });
      // noise risers
      K.noise({ t: 0, attack: 7.2, hold: 0.42, release: 0.14, level: 0.26, ftype: 'bandpass', f0: 220, f1: 3600, q: 1.2, rev: 0.45, pan: -0.1 });
      K.noise({ t: 3.0, attack: 4.65, hold: 0.1, release: 0.1, level: 0.12, ftype: 'bandpass', f0: 1600, f1: 6500, q: 0.8, rev: 0.5, pan: 0.3 });
      // rising string cluster
      K.ens({
        t: 2.6, dur: 5.15, freqs: nfs(['D2', 'A2', 'D3', 'Eb3', 'A3', 'E4']), type: 'sawtooth',
        voices: 2, detune: 12, level: 0.36, attack: 4.8, release: 0.15, cutoff: 300,
        cutoffEnd: 2800, q: 1.1, spread: 0.9, vibrato: 8, vibRate: 4.8, rev: 0.5, del: 0.08,
      });
      // choir swell
      K.choir({ t: 3.0, dur: 4.75, freqs: nfs(['A3', 'D4', 'F4']), vowel: 'oo', level: 0.24, attack: 4.0, release: 0.2, voices: 3, rev: 0.6, spread: 0.8 });
      K.choir({ t: 4.6, dur: 3.15, freqs: nfs(['A3', 'D4', 'E4', 'A4']), vowel: 'ah', level: 0.42, attack: 2.7, release: 0.15, voices: 3, rev: 0.6, spread: 0.85 });
      // accelerating heartbeat
      const hbT = [0.5, 1.7, 2.7, 3.5, 4.2, 4.8, 5.3, 5.7, 6.05, 6.35, 6.6, 6.82, 7.0, 7.15, 7.28, 7.4, 7.5];
      hbT.forEach((t, i) => {
        const k = i / (hbT.length - 1);
        K.heart({ t, f: 40 + k * 12, level: 0.16 + k * 0.34, gap: 0.14 - k * 0.07, second: 0.72, rev: 0.02 });
      });
      // climbing glass notes
      const rise = [[6.55, 'A5', 0.08], [6.85, 'C6', 0.1], [7.1, 'D6', 0.12], [7.28, 'E6', 0.14], [7.42, 'A6', 0.16], [7.52, 'D7', 0.18]];
      for (const [t, name, lv] of rise) K.bell({ t, freq: nf(name), dur: 1.4, level: lv, type: 'glass', pan: (rng() * 2 - 1) * 0.3, rev: 0.6, del: 0.2 });

      // ── THE IMPACT — 7.65 s ──────────────────────────────────────────────
      const TI = 7.65;
      K.boom({ t: TI, level: 1.15, f: 52, dur: 2.7, rev: 0.55 });
      K.bell({ t: TI, freq: 64, dur: 5.0, type: 'gong', level: 0.42, rev: 0.6, del: 0.1 });
      K.taiko({ t: TI, f: 46, level: 0.9, dur: 1.1, rev: 0.5, drive: 1.7 });
      K.noise({ t: TI, dur: 2.6, level: 0.22, ftype: 'highpass', f0: 2400, attack: 0.005, release: 2.5, rev: 0.6, pan: 0.25 });
      K.ens({
        t: TI, dur: 3.4, freqs: nfs(['D2', 'A2', 'D3', 'F3', 'A3', 'D4']), type: 'sawtooth',
        voices: 3, detune: 12, level: 0.55, attack: 0.03, release: 2.8, cutoff: 2400,
        cutoffEnd: 400, q: 1.2, spread: 0.9, rev: 0.5, drive: 0.3,
      });
      K.brass({ t: TI, freq: nf('D2'), dur: 2.6, level: 0.55, attack: 0.02, release: 2.0, cutoff: 1500, rev: 0.55, drive: 0.7, fifth: 0.4 });
      K.brass({ t: TI, freq: nf('A2'), dur: 2.6, level: 0.42, attack: 0.02, release: 2.0, cutoff: 1500, rev: 0.55, drive: 0.7 });
      // after-wash
      K.choir({ t: 8.1, dur: 3.9, freqs: nfs(['D3', 'A3', 'D4', 'F4', 'A4']), vowel: 'ah', level: 0.42, attack: 0.5, release: 3.0, voices: 3, rev: 0.65, spread: 0.85 });
      K.sine({ t: 8.0, freq: 36.7, dur: 4.0, level: 0.32, attack: 0.4, release: 3.3, rev: 0.1 });
      K.noise({ t: 8.3, attack: 0.8, hold: 0.6, release: 2.8, level: 0.05, ftype: 'bandpass', f0: 500, f1: 220, q: 1.2, rev: 0.6, pan: 0.2 });
      K.ens({
        t: 8.4, dur: 3.6, freqs: nfs(['D4', 'A4', 'E5']), type: 'sawtooth', voices: 2, detune: 8,
        level: 0.16, attack: 0.8, release: 2.6, cutoff: 1200, cutoffEnd: 500, q: 0.8,
        spread: 0.7, rev: 0.7, vibrato: 6,
      });
    },
  },

  /* ---------------------------------------------------------------------- */
  /*  EXPLORE — ОБРАТНЫЙ ГОРОД · 60 BPM, 8 bars, 32 s. Sparse, tense, wide.    */
  /*  Dm(add9) → B♭/D → Gm(add9) → Asus. Glass fragments of the leitmotif,    */
  /*  buried low pulse, heartbeat, distant choir, sirens and bowed metal.    */
  /* ---------------------------------------------------------------------- */
  explore: {
    main(K, ctx, bus, rng, def) {
      const L = def.loop;
      K.sine({ t: 0, freq: nf('D1'), dur: L, level: 0.42, attack: 2.5, release: 3.5, rev: 0.08 });
      K.ens({
        t: 0, dur: L, freqs: nfs(['D2', 'A2', 'D3']), type: 'sawtooth', voices: 2, detune: 8,
        level: 0.17, attack: 3.2, release: 3.5, cutoff: 170, cutoffEnd: 300, q: 0.9,
        spread: 0.5, rev: 0.4, cutLfo: 0.1, cutLfoDepth: 0.35,
      });

      // pads — one chord per 8 s
      const chords = [
        { t: 0, dur: 9.6, cut: 560, notes: ['D2', 'A2', 'D3', 'F3', 'A3', 'E4'] },
        { t: 8, dur: 9.4, cut: 600, notes: ['D2', 'Bb2', 'F3', 'Bb3', 'D4', 'A4'] },
        { t: 16, dur: 9.4, cut: 600, notes: ['D2', 'G2', 'D3', 'G3', 'Bb3', 'D4', 'A4'] },
        { t: 24, dur: 8.0, cut: 680, notes: ['D2', 'A2', 'E3', 'A3', 'D4', 'E4'] },
      ];
      for (const c of chords) {
        K.ens({
          t: c.t, dur: c.dur, freqs: nfs(c.notes), type: 'sawtooth', voices: 2, detune: 10,
          level: 0.28, attack: 3.0, release: 3.6, cutoff: c.cut, cutoffEnd: c.cut * 1.45,
          q: 0.8, spread: 0.9, vibrato: 4, vibRate: 4.1, rev: 0.55, del: 0.05,
          cutLfo: 0.1, cutLfoDepth: 0.25,
        });
      }

      // buried 8th-note low pulse (starts before the first bell)
      const barRoots = ['D', 'D', 'Bb', 'Bb', 'G', 'G', 'A', 'A'];
      const rootPitch = { D: nf('D2'), Bb: nf('Bb2'), G: nf('G2'), A: nf('A2') };
      const pulsePat = [0, 0, 12, 0, 0, 0, 7, -2];
      for (let b = 0; b < 8; b++) {
        const t0 = b * 4;
        const root = rootPitch[barRoots[b]];
        for (let k = 0; k < 8; k++) {
          const accent = k === 0 || k === 4;
          const lv = (accent ? 0.16 : 0.095) * (b < 2 ? 0.72 : 1);
          K.bass({
            t: t0 + k * 0.5, freq: root * Math.pow(2, pulsePat[k] / 12), dur: 0.2, level: lv,
            cutoff: 300, drive: 0.2, sub: 0.55, rev: 0.08,
          });
        }
      }

      // glass leitmotif fragments + soft piano shadow
      const bells = [
        ['A5', 3.6], ['C6', 5.9], ['Bb5', 8.0], ['A5', 10.4],
        ['F5', 12.0], ['G5', 14.3], ['E5', 16.4], ['D5', 18.8],
        ['A5', 24.4], ['C6', 26.6], ['Bb5', 28.4], ['A5', 30.0],
      ];
      bells.forEach(([name, t], i) => {
        const f = nf(name);
        const pan = (i % 2 ? 0.24 : -0.24);
        K.bell({ t, freq: f, dur: 4.2, level: 0.24, type: 'glass', pan, rev: 0.68, del: 0.28 });
        K.bell({ t: t + 0.02, freq: f / 2, dur: 3.4, level: 0.085, type: 'piano', pan: -pan, rev: 0.6, del: 0.2 });
      });

      // distant choir
      K.choir({ t: 8.6, dur: 6.8, freqs: nfs(['A3', 'D4', 'F4']), vowel: 'oo', level: 0.24, attack: 2.6, release: 2.8, voices: 2, rev: 0.72, spread: 0.85 });
      K.choir({ t: 24.6, dur: 6.8, freqs: nfs(['A3', 'E4', 'A4']), vowel: 'oo', level: 0.24, attack: 2.6, release: 2.8, voices: 2, rev: 0.72, spread: 0.85 });

      // bowed-metal swells
      K.noise({ t: 3.2, attack: 2.8, hold: 1.2, release: 3.6, level: 0.05, ftype: 'bandpass', f0: 2700, f1: 1500, q: 20, pan: 0.4, rev: 0.85 });
      K.noise({ t: 18.8, attack: 3.4, hold: 1.5, release: 4.2, level: 0.055, ftype: 'bandpass', f0: 1500, f1: 2600, q: 16, pan: -0.4, rev: 0.85 });
      K.ens({
        t: 12.0, dur: 8.0, freqs: nfs(['A5', 'E6']), type: 'sine', voices: 1, level: 0.035,
        attack: 3.0, release: 3.0, cutoff: 5000, q: 0.5, vibrato: 8, vibRate: 4.1,
        rev: 0.85, pan: 0.2,
      });

      // far-off city siren, barely there
      K.sine({ t: 20.8, freq: 262, f1: 330, dur: 2.7, level: 0.025, attack: 1.2, release: 1.2, rev: 0.85, pan: 0.45, fCurve: 'lin' });
      K.sine({ t: 23.5, freq: 330, f1: 262, dur: 2.5, level: 0.022, attack: 1.0, release: 1.2, rev: 0.85, pan: 0.45, fCurve: 'lin' });

      // heartbeat — 30 BPM, soft
      for (let i = 0; i < 16; i++) {
        K.heart({ t: i * 2, f: 42, level: 0.28 + (i % 2) * 0.025, gap: 0.17, second: 0.7, rev: 0.02 });
      }

      // distant deep thuds / sub swells
      K.boom({ t: 0, level: 0.38, f: 44, dur: 2.2, rev: 0.5 });
      K.taiko({ t: 8.0, f: 52, level: 0.22, dur: 0.8, rev: 0.45 });
      K.boom({ t: 16.0, level: 0.32, f: 42, dur: 2.2, rev: 0.5 });
      K.taiko({ t: 24.0, f: 50, level: 0.2, dur: 0.8, rev: 0.45 });
      for (const t of [7.2, 15.2, 23.2]) K.sine({ t, freq: 44, f1: 31, dur: 3.2, level: 0.2, attack: 1.4, release: 1.5, rev: 0.1 });

      // high shimmer + dust
      K.noise({ t: 14.5, attack: 2.0, hold: 0.3, release: 2.2, level: 0.025, ftype: 'highpass', f0: 5200, q: 0.6, rev: 0.7, pan: -0.3 });
      for (let i = 0; i < 14; i++) {
        K.noise({
          t: rng() * 31.4, dur: 0.012 + rng() * 0.02, level: 0.01 + rng() * 0.022,
          ftype: 'bandpass', f0: 2200 + rng() * 3600, q: 3, attack: 0.001,
          pan: rng() * 2 - 1, rev: 0.3,
        });
      }
    },
  },

  /* ---------------------------------------------------------------------- */
  /*  COMBAT — ОЧИЩЕНИЕ · 128 BPM, 8 bars, 15 s. Driving dark-synth war       */
  /*  music in D minor (i–VI–iv–V → i–VI–III–V). Three aligned stems:        */
  /*    base — sub drone, 16th bass ostinato, war drums, sub thumps, booms    */
  /*    mid  — toms, snare, shaker, 16th string ostinato, brass chords, fills */
  /*    high — high strings, KOMA melody, choir stabs, cymbals, risers, ticks */
  /*  `base` alone is already a complete cue; intensity rides the other two.  */
  /* ---------------------------------------------------------------------- */
  combat: {
    base(K, ctx, bus, rng, def) {
      const beat = 60 / 128, bar = beat * 4, step = beat / 4;
      const bars = ['D', 'D', 'Bb', 'Bb', 'G', 'G', 'A', 'A'];
      const Root = { D: nf('D2'), Bb: nf('Bb1'), G: nf('G1'), A: nf('A1'), F: nf('F1') };

      // D pedal + dark saw bed
      K.sine({ t: 0, freq: nf('D1'), dur: 30, level: 0.44, attack: 0.22, release: 0.5, rev: 0.04 });
      K.ens({
        t: 0, dur: 30, freqs: nfs(['D2', 'A2', 'D3']), type: 'sawtooth', voices: 2, detune: 9,
        level: 0.24, attack: 0.28, release: 0.45, cutoff: 190, cutoffEnd: 360, q: 0.9,
        spread: 0.45, rev: 0.22, cutLfo: 0.8, cutLfoDepth: 0.35,
      });

      // 16th-note bass ostinato
      const patA = [0, null, 0, 12, 0, null, 0, 0, 0, null, 0, 12, 0, null, 7, -2];
      const patB = [0, null, 0, 12, 0, null, 0, 0, 0, null, 0, 12, 0, 12, 7, 0];
      for (let b = 0; b < 8; b++) {
        const t0 = b * bar;
        const pat = (b % 4 === 3 || b >= 12) ? patB : patA;
        for (let s = 0; s < 16; s++) {
          const off = pat[s];
          if (off === null) continue;
          const accent = s === 0 || s === 8;
          const freq = Root[bars[b]] * Math.pow(2, off / 12);
          K.bass({
            t: t0 + s * step, freq, dur: step * 0.9,
            level: accent ? 0.6 : (s === 3 || s === 11 ? 0.5 : 0.44),
            cutoff: 430, drive: 0.55, sub: 0.68,
          });
        }
        // war drums: BOOM · · · · · boom · BOOM · · boom
        const hits = [[0, 0.98, 50], [6, 0.55, 62], [8, 0.86, 53], [11, 0.62, 60]];
        for (const [st, lv, f] of hits) {
          K.taiko({ t: t0 + st * step, f, level: lv * 0.85, dur: 0.62, rev: 0.3, drive: 1.3, sub: 0.3 });
        }
        if (b % 4 === 3) {
          for (let k = 0; k < 4; k++) {
            K.taiko({ t: t0 + (12 + k) * step, f: 70 - k * 4, level: 0.32 + k * 0.12, dur: 0.34, rev: 0.26, drive: 1.4 });
          }
        }
        K.sine({ t: t0, freq: 54, f1: 36, dur: 0.4, level: 0.36, attack: 0.008, release: 0.3, rev: 0.03 });
        K.sine({ t: t0 + 8 * step, freq: 52, f1: 35, dur: 0.4, level: 0.3, attack: 0.008, release: 0.3, rev: 0.03 });
      }

      // big phrase impacts (bar 1, bar 5)
      for (const [t, lv] of [[0, 1], [7.5, 0.72]]) {
        K.boom({ t, level: 0.9 * lv, f: 47, dur: 2.4, rev: 0.5 });
        K.bell({ t, freq: 70, dur: 4.2, type: 'gong', level: 0.26 * lv, rev: 0.58, del: 0.08 });
      }
      // sub riser into the loop
      for (const t of [13.4]) {
        K.sine({ t, freq: 37, f1: 62, dur: 1.6, level: 0.24, attack: 1.35, release: 0.12, rev: 0.1 });
      }
    },

    mid(K, ctx, bus, rng, def) {
      const beat = 60 / 128, bar = beat * 4, step = beat / 4;
      const bars = ['D', 'D', 'Bb', 'Bb', 'G', 'G', 'A', 'A'];
      const CH = {
        D: {
          high: nfs(['D4', 'F4', 'A4', 'D5']),
          brass: nfs(['D3', 'F3', 'A3', 'D4']),
        },
        Bb: {
          high: nfs(['Bb3', 'D4', 'F4', 'Bb4']),
          brass: nfs(['Bb2', 'D3', 'F3', 'Bb3']),
        },
        G: {
          high: nfs(['G3', 'Bb3', 'D4', 'G4']),
          brass: nfs(['G2', 'Bb2', 'D3', 'G3']),
        },
        A: {
          high: nfs(['A3', 'C#4', 'E4', 'A4']),
          brass: nfs(['A2', 'C#3', 'E3', 'A3']),
        },
        F: {
          high: nfs(['C4', 'F4', 'A4', 'C5']),
          brass: nfs(['F2', 'A2', 'C3', 'F3']),
        },
      };
      const snare = (t, lvl, pan = 0) => {
        K.noise({ t, dur: 0.12, level: 0.25 * lvl, ftype: 'bandpass', f0: 1900, f1: 1300, q: 0.7, attack: 0.002, release: 0.11, rev: 0.22, pan });
        K.sine({ t, freq: 200, f1: 138, dur: 0.09, level: 0.18 * lvl, attack: 0.002, release: 0.08, rev: 0.1, pan });
      };
      const ostPat = [0, null, 1, 0, 2, null, 1, 0, 0, null, 1, 0, 2, 1, 3, null];

      for (let b = 0; b < 8; b++) {
        const t0 = b * bar;
        const c = CH[bars[b]];
        // toms
        const toms = [[3, 96, 0.34, -0.25], [10, 82, 0.42, 0.22]];
        for (const [st, f, lv, pan] of toms) {
          K.taiko({ t: t0 + st * step, f, level: lv * 0.62, dur: 0.36, rev: 0.28, pan, drive: 1.1 });
        }
        // snare / clap on 2 and 4
        snare(t0 + 4 * step, 0.9, 0.08);
        snare(t0 + 12 * step, 1.0, -0.06);
        // shaker — offbeat quarters
        for (let k = 0; k < 4; k++) {
          K.noise({ t: t0 + (k * 4 + 2) * step, dur: 0.04, level: 0.055, ftype: 'highpass', f0: 6800, q: 0.8, attack: 0.001, pan: 0.32 });
        }
        // tense 16th string ostinato
        for (let s = 0; s < 16; s++) {
          const idx = ostPat[s];
          if (idx === null) continue;
          const acc = s === 0 || s === 8;
          K.ost({
            t: t0 + s * step, freq: c.high[idx], dur: 0.105,
            level: acc ? 0.26 : (s % 4 === 3 ? 0.22 : 0.18),
            cutoff: 1050, q: 1.0, type: 'sawtooth', voices: 2, detune: 8,
            rev: 0.27, pan: 0.14,
          });
        }
        // brass chord every two bars
        if (b % 2 === 0) {
          const block = b / 2;
          for (const f of c.brass) {
            K.brass({
              t: t0, freq: f, dur: 3.25, level: 0.27, attack: 0.2, release: 0.55,
              cutoff: 900 + (block >= 4 ? 280 : 0), drive: 0.35, sub: 0.22, vibrato: 3,
              rev: 0.45, pan: (rng() * 2 - 1) * 0.18,
            });
          }
        }
        // phrase-end fills (bars 4, 8, 12, 16)
        if (b % 4 === 3) {
          for (let k = 0; k < 6; k++) {
            K.taiko({ t: t0 + (10 + k) * step, f: 110 - k * 6, level: 0.22 + k * 0.075, dur: 0.28, rev: 0.26, pan: k % 2 ? 0.3 : -0.3, drive: 1.1 });
          }
          snare(t0 + 15 * step, 1.1, 0);
        }
      }
    },

    high(K, ctx, bus, rng, def) {
      const beat = 60 / 128, bar = beat * 4, step = beat / 4;
      const bars = ['D', 'D', 'Bb', 'Bb', 'G', 'G', 'A', 'A'];
      const CH = {
        D: {
          hi: nfs(['A4', 'D5', 'F5', 'A5']),
          choir: nfs(['D4', 'F4', 'A4', 'D5']),
        },
        Bb: {
          hi: nfs(['Bb4', 'D5', 'F5', 'Bb5']),
          choir: nfs(['D4', 'F4', 'Bb4', 'D5']),
        },
        G: {
          hi: nfs(['G4', 'Bb4', 'D5', 'G5']),
          choir: nfs(['D4', 'G4', 'Bb4', 'D5']),
        },
        A: {
          hi: nfs(['A4', 'C#5', 'E5', 'A5']),
          choir: nfs(['E4', 'A4', 'C#5', 'E5']),
        },
        F: {
          hi: nfs(['C5', 'F5', 'A5', 'C6']),
          choir: nfs(['F4', 'A4', 'C5', 'F5']),
        },
      };
      const snare = (t, lvl, pan = 0) => {
        K.noise({ t, dur: 0.1, level: 0.22 * lvl, ftype: 'bandpass', f0: 2300, f1: 1500, q: 0.7, attack: 0.002, release: 0.09, rev: 0.24, pan });
      };

      // phrase crashes + gongs (bars 1, 5)
      for (const [t, lv] of [[0, 1], [7.5, 0.7]]) {
        K.noise({ t, attack: 0.006, hold: 0.02, release: 2.2, level: 0.17 * lv, ftype: 'highpass', f0: 2800, q: 0.6, rev: 0.55, pan: 0.22 });
        K.bell({ t, freq: 90, dur: 4.4, type: 'gong', level: 0.22 * lv, rev: 0.6, del: 0.12 });
        K.taiko({ t, f: 62, level: 0.68 * lv, dur: 0.85, rev: 0.42, drive: 1.5 });
      }

      // high 16th string ostinato
      const hiPat = [0, null, 2, 1, 2, null, 0, null, 0, null, 2, 1, 2, 3, null, null];
      for (let b = 0; b < 8; b++) {
        const t0 = b * bar;
        const c = CH[bars[b]];
        for (let s = 0; s < 16; s++) {
          const idx = hiPat[s];
          if (idx === null) continue;
          const acc = s === 0 || s === 8;
          K.ost({
            t: t0 + s * step, freq: c.hi[idx], dur: 0.085,
            level: acc ? 0.17 : (s === 13 ? 0.15 : 0.125),
            cutoff: 2200, q: 0.9, type: 'sawtooth', voices: 1,
            rev: 0.32, pan: b % 2 ? 0.34 : -0.34,
          });
        }
        // metallic ticks / hats — quarters
        for (let s = 0; s < 16; s += 4) {
          K.noise({
            t: t0 + s * step, dur: 0.028, level: s === 0 ? 0.056 : 0.042,
            ftype: 'highpass', f0: 7800, q: 0.8, attack: 0.001, pan: 0.35,
          });
        }
        // choir stabs at each 2-bar chord
        if (b % 2 === 0) {
          const block = b / 2;
          K.choir({
            t: t0, dur: block === 7 ? 2.5 : 1.95, freqs: c.choir, vowel: 'ah',
            level: block === 3 ? 0.4 : (block === 0 ? 0.32 : 0.34),
            attack: 0.1, release: 0.85, voices: 2, rev: 0.56, spread: 0.85, del: 0.05,
          });
        }
        // snare fills at phrase ends
        if (b % 4 === 3) {
          for (let k = 0; k < 4; k++) snare(t0 + (12 + k) * step, 0.5 + k * 0.25, k % 2 ? 0.2 : -0.2);
        }
      }

      // the KOMA melody, transformed into urgent high strings + brass
      const mel = [
        [0, 'A4', 2], [2, 'C5', 1.5], [4, 'Bb4', 2], [6, 'A4', 1.9],
        [8, 'F4', 1.5], [10, 'G4', 1.5], [12, 'Bb4', 2], [14, 'A4', 1.9],
        [16, 'G4', 2], [18, 'Bb4', 1.5], [20, 'A4', 2], [22, 'G4', 1.9],
        [24, 'E4', 2], [26, 'A4', 1.5], [28, 'C#5', 2], [30, 'A4', 1.8],
      ];
      for (const [bt, name, bts] of mel) {
        const t = bt * beat, f = nf(name), d = bts * beat * 0.95;
        K.ens({
          t, dur: d, freqs: [f], type: 'sawtooth', voices: 2, detune: 8, level: 0.36,
          attack: 0.045, release: Math.min(0.28, d * 0.4), cutoff: 2100, q: 0.8,
          vibrato: 5, vibRate: 5.2, rev: 0.48, del: 0.16, pan: 0.14, spread: 0,
        });
        K.brass({
          t, freq: f, dur: d, level: 0.22, attack: 0.05, release: Math.min(0.2, d * 0.35),
          cutoff: 1750, drive: 0.45, sub: 0, vibrato: 5,
          rev: 0.45, del: 0.1, pan: -0.12,
        });
      }

      // tense high cluster over the A sections
      for (const [t0, dur] of [[11.25, 3.6]]) {
        K.ens({
          t: t0, dur, freqs: nfs(['A4', 'E5', 'A5']), type: 'sawtooth', voices: 2, detune: 9,
          level: 0.16, attack: 0.55, release: 0.5, cutoff: 2700, q: 0.8, spread: 0.8,
          vibrato: 7, vibRate: 5.5, trem: 0.3, tremRate: 9, rev: 0.55, del: 0.12,
        });
      }

      // risers into bars 9 & loop
      for (const [t0, dur] of [[13.1, 1.9]]) {
        K.noise({ t: t0, attack: dur - 0.12, hold: 0.02, release: 0.1, level: 0.17, ftype: 'bandpass', f0: 420, f1: 5200, q: 1.1, rev: 0.5, pan: 0.22 });
        K.ens({
          t: t0, dur, freqs: nfs(['A4', 'E5']), type: 'sawtooth', voices: 1, detune: 6,
          level: 0.11, attack: dur - 0.12, release: 0.12, cutoff: 500, cutoffEnd: 3200, q: 1.0,
          spread: 0.4, vibrato: 10, vibRate: 6, rev: 0.5,
        });
      }

      // timpani rolls into bars 9 & loop
      for (const t0 of [14.25]) {
        for (let k = 0; k < 6; k++) {
          K.taiko({ t: t0 + k * 0.12, f: 62, level: 0.2 + k * 0.07, dur: 0.35, rev: 0.35, pan: 0.12, drive: 1.2 });
        }
      }
    },
  },

  /* ---------------------------------------------------------------------- */
  /*  BOSS — ЗАБЫТЬ · 96 BPM, 8 bars, 20 s. D Phrygian:                      */
  /*  Dm Dm E♭ E♭ Dm B♭ Gm A. A monumental low-brass / organ / choir statement  */
  /*  of the inverted KOMA motif (D–E♭–D–A … G–B♭–C–A–C♯–D), war drums, anvils, */
  /*  high choir, ostinato strings, gongs, risers. Three aligned stems.       */
  /* ---------------------------------------------------------------------- */
  boss: {
    base(K, ctx, bus, rng, def) {
      const beat = 60 / 96, bar = beat * 4, step = beat / 4; // bar 2.5 s, L 20 s
      const bars = ['Dm', 'Dm', 'Eb', 'Eb', 'Dm', 'Bb', 'Gm', 'A'];
      const Root = { Dm: nf('D2'), Eb: nf('Eb2'), Bb: nf('Bb1'), Gm: nf('G1'), A: nf('A1') };

      // a deep, slow D pedal
      K.sine({ t: 0, freq: nf('D1'), dur: 24, level: 0.46, attack: 0.35, release: 0.7, rev: 0.05 });
      K.sine({ t: 0, freq: nf('A1'), dur: 24, level: 0.16, attack: 0.6, release: 0.8, rev: 0.1 });
      K.ens({
        t: 0, dur: 24, freqs: nfs(['D2', 'A2', 'D3']), type: 'sawtooth', voices: 2, detune: 10,
        level: 0.26, attack: 0.4, release: 0.7, cutoff: 180, cutoffEnd: 420, q: 1.0,
        spread: 0.5, rev: 0.3, cutLfo: 0.5, cutLfoDepth: 0.4,
      });

      // driving low bass ostinato
      const pat = [0, null, 0, 12, 0, null, 0, null, 0, null, 0, 12, 0, null, 7, -2];
      for (let b = 0; b < 8; b++) {
        const t0 = b * bar;
        const root = Root[bars[b]];
        for (let s = 0; s < 16; s++) {
          const off = pat[s];
          if (off === null) continue;
          K.bass({
            t: t0 + s * step, freq: root * Math.pow(2, off / 12), dur: step * 0.92,
            level: (s === 0 || s === 8) ? 0.62 : 0.46, cutoff: 400, drive: 0.7, sub: 0.7,
          });
        }
        // colossal war drums
        const hits = [[0, 1.0, 51], [6, 0.55, 68], [8, 0.88, 54], [11, 0.66, 63]];
        for (const [st, lv, f] of hits) {
          K.taiko({ t: t0 + st * step, f, level: lv * 0.9, dur: 0.72, rev: 0.34, drive: 1.5, sub: 0.35 });
        }
        if (b % 2 === 1) {
          for (let k = 0; k < 4; k++) {
            K.taiko({ t: t0 + (12 + k) * step, f: 72 - k * 4, level: 0.32 + k * 0.11, dur: 0.38, rev: 0.3, drive: 1.4 });
          }
        }
        K.sine({ t: t0, freq: 55, f1: 33, dur: 0.52, level: 0.42, attack: 0.01, release: 0.4, rev: 0.04 });
        K.sine({ t: t0 + 8 * step, freq: 51, f1: 32, dur: 0.5, level: 0.34, attack: 0.01, release: 0.38, rev: 0.04 });
      }

      // impacts (bars 1, 5, 8)
      for (const [t, lv] of [[0, 1.05], [10, 0.95], [17.5, 0.82]]) {
        K.boom({ t, level: lv, f: 46, dur: 2.8, rev: 0.55 });
        K.bell({ t, freq: 66, dur: 5.2, type: 'gong', level: 0.38, rev: 0.6, del: 0.1 });
      }

      // ── THE ERASER MOTIF — low brass + organ + sub octave ────────────────
      const motif = [
        [0, 'D3', 3], [3, 'Eb3', 1],
        [4, 'D3', 2], [6, 'A2', 2],
        [8, 'Eb3', 2], [10, 'F3', 2],
        [12, 'D3', 2], [14, 'C3', 2],
        [16, 'D3', 3], [19, 'F3', 1],
        [20, 'Bb2', 1.5], [21.5, 'D3', 1.5], [23, 'F3', 1],
        [24, 'G2', 2], [26, 'Bb2', 1], [27, 'C3', 1],
        [28, 'A2', 2], [30, 'C#3', 1], [31, 'D3', 1],
      ];
      for (const [bt, name, bts] of motif) {
        const t = bt * beat, f = nf(name), d = Math.max(0.34, bts * beat * 0.94);
        K.brass({ t, freq: f, dur: d, level: 0.56, attack: 0.055, release: 0.16, cutoff: 1350, drive: 0.62, sub: 0.55, fifth: 0.22, vibrato: 5, rev: 0.44, del: 0.12 });
        K.brass({ t, freq: f / 2, dur: d, level: 0.34, attack: 0.07, release: 0.18, cutoff: 650, drive: 0.5, sub: 0.2, vibrato: 3, rev: 0.35, del: 0.06, pan: -0.1 });
        K.organ({ t, freq: f, dur: d, level: 0.17, attack: 0.06, release: 0.22, rev: 0.52, del: 0.04, pan: 0.15 });
      }
    },

    mid(K, ctx, bus, rng, def) {
      const beat = 60 / 96, bar = beat * 4, step = beat / 4;
      const bars = ['Dm', 'Dm', 'Eb', 'Eb', 'Dm', 'Bb', 'Gm', 'A'];
      const CH = {
        Dm: { trem: nfs(['D3', 'A3', 'D4', 'F4']), choir: nfs(['D4', 'F4', 'A4', 'D5']) },
        Eb: { trem: nfs(['Eb3', 'Bb3', 'Eb4', 'G4']), choir: nfs(['Eb4', 'G4', 'Bb4', 'Eb5']) },
        Bb: { trem: nfs(['Bb2', 'F3', 'Bb3', 'D4']), choir: nfs(['D4', 'F4', 'Bb4', 'D5']) },
        Gm: { trem: nfs(['G2', 'D3', 'G3', 'Bb3']), choir: nfs(['D4', 'G4', 'Bb4', 'D5']) },
        A: { trem: nfs(['A2', 'E3', 'A3', 'C#4']), choir: nfs(['E4', 'A4', 'C#5', 'E5']) },
      };
      const snare = (t, lvl, pan = 0) => {
        K.noise({ t, dur: 0.13, level: 0.26 * lvl, ftype: 'bandpass', f0: 1700, f1: 1100, q: 0.7, attack: 0.002, release: 0.12, rev: 0.28, pan });
        K.sine({ t, freq: 185, f1: 122, dur: 0.11, level: 0.18 * lvl, attack: 0.002, release: 0.1, rev: 0.12, pan });
      };
      for (let b = 0; b < 8; b++) {
        const t0 = b * bar;
        const c = CH[bars[b]];
        // tremolo strings
        K.ens({
          t: t0, dur: bar * 0.98, freqs: c.trem, type: 'sawtooth', voices: 2, detune: 9,
          level: 0.26, attack: 0.14, release: 0.38, cutoff: 1150, q: 0.9, spread: 0.7,
          vibrato: 4, trem: 0.38, tremRate: 9.2, rev: 0.45, del: 0.04,
        });
        // low choir
        K.choir({
          t: t0 + 0.04, dur: bar * 0.96, freqs: c.choir, vowel: b < 2 ? 'oh' : 'ah',
          level: 0.34 + (b === 7 ? 0.06 : 0), attack: 0.32, release: 0.55, voices: 2,
          rev: 0.62, spread: 0.85, del: 0.04,
        });
        // toms
        const toms = [[3, 96, 0.3, -0.24], [10, 84, 0.36, 0.22], [13, 92, 0.28, 0.16]];
        for (const [st, f, lv, pan] of toms) K.taiko({ t: t0 + st * step, f, level: lv * 0.6, dur: 0.4, rev: 0.3, pan, drive: 1.15 });
        snare(t0 + 4 * step, 0.85, 0.05);
        snare(t0 + 12 * step, 0.95, -0.05);
        // shaker 8ths
        for (let k = 0; k < 4; k++) {
          K.noise({ t: t0 + (k * 4 + 2) * step, dur: 0.034, level: 0.05, ftype: 'highpass', f0: 6600, q: 0.8, attack: 0.001, rev: 0.1, pan: 0.3 });
        }
        // fills + timpani roll + cymbal swell into bars 5 & loop
        if (b % 4 === 3) {
          for (let k = 0; k < 4; k++) {
            K.taiko({ t: t0 + (12 + k) * step, f: 104 - k * 8, level: 0.2 + k * 0.09, dur: 0.3, rev: 0.3, pan: k % 2 ? 0.28 : -0.28, drive: 1.15 });
            snare(t0 + (12 + k) * step, 0.45 + k * 0.2, k % 2 ? 0.15 : -0.15);
          }
          for (let k = 0; k < 8; k++) {
            K.taiko({ t: t0 + 12 * step + k * step * 0.5, f: 66, level: 0.16 + k * 0.05, dur: 0.3, rev: 0.35, pan: 0.1, drive: 1.2 });
          }
          K.noise({ t: t0 + bar - 1.7, attack: 1.55, hold: 0.05, release: 0.12, level: 0.13, ftype: 'highpass', f0: 2600, q: 0.6, rev: 0.55, pan: 0.2 });
        }
      }
    },

    high(K, ctx, bus, rng, def) {
      const beat = 60 / 96, bar = beat * 4, step = beat / 4;
      const bars = ['Dm', 'Dm', 'Eb', 'Eb', 'Dm', 'Bb', 'Gm', 'A'];
      const CH = {
        Dm: { hchoir: nfs(['A4', 'D5', 'F5', 'A5']), hi: nfs(['D5', 'F5', 'A5', 'D6']) },
        Eb: { hchoir: nfs(['Bb4', 'Eb5', 'G5', 'Bb5']), hi: nfs(['Eb5', 'G5', 'Bb5', 'Eb6']) },
        Bb: { hchoir: nfs(['D5', 'F5', 'Bb5', 'D6']), hi: nfs(['D5', 'F5', 'Bb5', 'D6']) },
        Gm: { hchoir: nfs(['D5', 'G5', 'Bb5', 'D6']), hi: nfs(['D5', 'G5', 'Bb5', 'D6']) },
        A: { hchoir: nfs(['E5', 'A5', 'C#6', 'E6']), hi: nfs(['E5', 'A5', 'C#6', 'E6']) },
      };
      const snare = (t, lvl, pan = 0) => {
        K.noise({ t, dur: 0.11, level: 0.22 * lvl, ftype: 'bandpass', f0: 2100, f1: 1300, q: 0.7, attack: 0.002, release: 0.1, rev: 0.28, pan });
      };

      // crashes / gongs on the big bars
      for (const [t, lv] of [[0, 1], [10, 0.95], [17.5, 0.85]]) {
        K.noise({ t, attack: 0.006, hold: 0.02, release: 2.6, level: 0.17 * lv, ftype: 'highpass', f0: 2400, q: 0.6, rev: 0.6, pan: -0.25 });
        K.taiko({ t, f: 60, level: 0.7 * lv, dur: 0.9, rev: 0.45, drive: 1.5 });
        K.bell({ t, freq: 84, dur: 5.0, type: 'gong', level: 0.22 * lv, rev: 0.62, del: 0.12 });
      }

      // high choir, every bar
      for (let b = 0; b < 8; b++) {
        const t0 = b * bar;
        const c = CH[bars[b]];
        K.choir({
          t: t0 + 0.03, dur: bar * 0.94, freqs: c.hchoir, vowel: (b === 0 || b === 1 || b === 5) ? 'oh' : 'ah',
          level: b === 7 ? 0.34 : (b === 2 || b === 3 ? 0.3 : 0.27), attack: 0.3, release: 0.5,
          voices: 2, rev: 0.66, spread: 0.9, del: 0.05, pan: b % 2 ? 0.08 : -0.08,
        });
        // anvils
        const anvSteps = b % 2 ? [2, 10, 15] : [2, 10];
        for (const st of anvSteps) {
          K.anvil({
            t: t0 + st * step, freq: 300 + ((b * 37 + st * 53) % 180), level: 0.13, dur: 0.5,
            pan: st % 2 ? 0.34 : -0.34, rev: 0.42, del: 0.1,
          });
        }
        // ticks — quarters
        for (let s = 0; s < 16; s += 4) {
          K.noise({
            t: t0 + s * step, dur: 0.024, level: s === 0 ? 0.052 : 0.038,
            ftype: 'highpass', f0: 8200, q: 0.8, attack: 0.001, pan: -0.32,
          });
        }
        // snare/tom fills at bars 4 & 8
        if (b % 4 === 3) {
          for (let k = 0; k < 4; k++) snare(t0 + (12 + k) * step, 0.55 + k * 0.25, k % 2 ? 0.2 : -0.2);
        }
        // high ostinato in the second half
        if (b >= 4) {
          const ost = [0, null, 2, 0, 1, null, 2, 0, 0, 2, 1, 2, 3, 2, 1, 0];
          for (let s = 0; s < 16; s++) {
            const idx = ost[s];
            if (idx === null) continue;
            K.ost({
              t: t0 + s * step, freq: c.hi[idx], dur: 0.12, level: s === 0 || s === 8 ? 0.17 : 0.12,
              cutoff: 2500, q: 0.9, type: 'sawtooth', voices: 1,
              rev: 0.35, del: 0.15, pan: s % 2 ? 0.3 : -0.3,
            });
          }
        }
      }

      // motif doubled an octave up by high strings + high brass
      const motif = [
        [0, 'D3', 3], [3, 'Eb3', 1], [4, 'D3', 2], [6, 'A2', 2],
        [8, 'Eb3', 2], [10, 'F3', 2], [12, 'D3', 2], [14, 'C3', 2],
        [16, 'D3', 3], [19, 'F3', 1], [20, 'Bb2', 1.5], [21.5, 'D3', 1.5], [23, 'F3', 1],
        [24, 'G2', 2], [26, 'Bb2', 1], [27, 'C3', 1], [28, 'A2', 2], [30, 'C#3', 1], [31, 'D3', 1],
      ];
      for (const [bt, name, bts] of motif) {
        const t = bt * beat, f = nf(name) * 2, d = Math.max(0.36, bts * beat * 0.94);
        K.ens({
          t, dur: d, freqs: [f], type: 'sawtooth', voices: 2, detune: 8, level: 0.26,
          attack: 0.055, release: Math.min(0.22, d * 0.35), cutoff: 2400, q: 0.8,
          vibrato: 5, rev: 0.52, del: 0.12, pan: 0.2, spread: 0,
        });
        K.brass({
          t, freq: f, dur: d, level: 0.2, attack: 0.05, release: Math.min(0.18, d * 0.3),
          cutoff: 1750, drive: 0.5, sub: 0, vibrato: 5, rev: 0.46, del: 0.1, pan: -0.15,
        });
      }

      // dissonant high clusters (E♭ section & dominant)
      K.ens({
        t: 5.05, dur: 2.4, freqs: nfs(['Eb5', 'A5', 'Eb6']), type: 'sawtooth', voices: 2, detune: 10,
        level: 0.12, attack: 0.4, release: 0.45, cutoff: 3000, q: 0.8, spread: 0.8,
        vibrato: 8, vibRate: 5.8, trem: 0.3, tremRate: 9, rev: 0.58, del: 0.12,
      });
      K.ens({
        t: 17.55, dur: 2.38, freqs: nfs(['E5', 'A5', 'C#6']), type: 'sawtooth', voices: 2, detune: 10,
        level: 0.14, attack: 0.45, release: 0.45, cutoff: 3000, q: 0.8, spread: 0.8,
        vibrato: 8, vibRate: 5.8, trem: 0.3, tremRate: 9, rev: 0.58, del: 0.12,
      });

      // risers into bar 5 and the loop
      K.noise({ t: 8.35, attack: 1.5, hold: 0.04, release: 0.11, level: 0.16, ftype: 'bandpass', f0: 380, f1: 5200, q: 1.1, rev: 0.5, pan: -0.2 });
      K.ens({
        t: 8.35, dur: 1.65, freqs: nfs(['Eb4', 'Bb4']), type: 'sawtooth', voices: 1, detune: 6,
        level: 0.14, attack: 1.45, release: 0.15, cutoff: 400, cutoffEnd: 3000, q: 1.0,
        spread: 0.4, vibrato: 9, rev: 0.5, pan: 0.1,
      });
      K.noise({ t: 17.4, attack: 2.35, hold: 0.06, release: 0.12, level: 0.16, ftype: 'bandpass', f0: 380, f1: 5200, q: 1.1, rev: 0.5, pan: -0.2 });
      K.ens({
        t: 17.4, dur: 2.6, freqs: nfs(['E4', 'A4']), type: 'sawtooth', voices: 1, detune: 6,
        level: 0.14, attack: 2.3, release: 0.15, cutoff: 400, cutoffEnd: 3000, q: 1.0,
        spread: 0.4, vibrato: 9, rev: 0.5, pan: 0.1,
      });
    },
  },

  /* ---------------------------------------------------------------------- */
  /*  VICTORY — ПРОЩЕНИЕ · 60 BPM, 8 bars, 32 s. D major (Picardy resolve):    */
  /*  D(add9) → G/D → Bm7 → Asus/A → D. Warm strings, luminous choir, harp-   */
  /*  like celesta arpeggios, the leitmotif transformed ascending into major   */
  /*  (D–E–F♯–A–F♯–E–D), glass sparkles, soft timpani and a final D swell.     */
  /* ---------------------------------------------------------------------- */
  victory: {
    main(K, ctx, bus, rng, def) {
      const L = def.loop;
      // warm string chords
      const chords = [
        { t: 0, dur: 9.6, cut: 1300, notes: ['D2', 'A2', 'D3', 'F#3', 'A3', 'E4'] },
        { t: 8, dur: 9.4, cut: 1500, notes: ['D2', 'G2', 'D3', 'G3', 'B3', 'D4', 'A4'] },
        { t: 16, dur: 9.4, cut: 1400, notes: ['B1', 'F#2', 'B2', 'D3', 'F#3', 'A3', 'D4'] },
        { t: 24, dur: 5.4, cut: 1500, notes: ['A2', 'E3', 'A3', 'C#4', 'E4', 'A4'] },
        { t: 28, dur: 4.0, cut: 1900, notes: ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4', 'F#4', 'A4'] },
      ];
      for (const c of chords) {
        K.ens({
          t: c.t, dur: c.dur, freqs: nfs(c.notes), type: 'sawtooth', voices: 2, detune: 9,
          level: 0.36, attack: c.t === 28 ? 0.8 : 2.0, release: 2.6, cutoff: c.cut,
          cutoffEnd: c.cut * 1.35, q: 0.7, spread: 0.9, vibrato: 4, vibRate: 4.2,
          rev: 0.52, del: 0.06, cutLfo: 0.12, cutLfoDepth: 0.2,
        });
      }

      // warm sub roots
      K.sine({ t: 0, freq: nf('D1'), dur: 16, level: 0.32, attack: 2.5, release: 3.0, rev: 0.08 });
      K.sine({ t: 16, freq: nf('B1'), dur: 8, level: 0.26, attack: 1.2, release: 2.0, rev: 0.08 });
      K.sine({ t: 24, freq: nf('A1'), dur: 4, level: 0.26, attack: 0.8, release: 1.0, rev: 0.08 });
      K.sine({ t: 28, freq: nf('D1'), dur: 4.2, level: 0.36, attack: 0.6, release: 2.6, rev: 0.08 });

      // choir
      const choirs = [
        { t: 2.0, dur: 7.0, notes: ['D4', 'F#4', 'A4', 'D5'], vowel: 'ah', level: 0.34 },
        { t: 9.6, dur: 7.2, notes: ['D4', 'G4', 'B4', 'D5', 'A4'], vowel: 'ah', level: 0.36 },
        { t: 17.2, dur: 7.2, notes: ['B3', 'D4', 'F#4', 'A4', 'D5'], vowel: 'oh', level: 0.36 },
        { t: 24.8, dur: 3.8, notes: ['A3', 'C#4', 'E4', 'A4', 'E5'], vowel: 'ah', level: 0.36 },
        { t: 28.2, dur: 4.8, notes: ['D4', 'F#4', 'A4', 'D5', 'F#5'], vowel: 'ah', level: 0.42 },
      ];
      for (const c of choirs) {
        const late = c.t >= 28;
        K.choir({
          t: c.t, dur: c.dur, freqs: nfs(c.notes), vowel: c.vowel, level: c.level * 1.1,
          attack: late ? 0.7 : 1.6, release: late ? 2.6 : 2.2, voices: 2, rev: 0.68,
          spread: 0.85, del: 0.05,
        });
      }

      // the leitmotif, transformed into D major and rising
      const mel = [
        [0.5, 'D5', 2.2], [2.7, 'E5', 1.5], [4.4, 'F#5', 2.1], [6.7, 'A5', 2.3],
        [9.2, 'F#5', 1.9], [11.4, 'E5', 1.9], [13.6, 'D5', 3.0],
        [16.6, 'B4', 1.8], [18.4, 'D5', 1.8], [20.3, 'F#5', 2.2], [22.6, 'A5', 2.2],
        [24.9, 'F#5', 1.8], [26.8, 'E5', 1.2], [28.15, 'D5', 3.4],
      ];
      mel.forEach(([t, name, d], i) => {
        const f = nf(name);
        const pan = (i % 2 ? 0.16 : -0.16);
        K.bell({ t, freq: f, dur: 3.8, level: 0.34, type: 'piano', pan, rev: 0.62, del: 0.24 });
        K.bell({ t: t + 0.01, freq: f * 2, dur: 2.8, level: 0.085, type: 'glass', pan: -pan * 0.7, rev: 0.7, del: 0.28 });
        K.ens({
          t, dur: Math.max(1.2, d * 1.15), freqs: [f], type: 'sawtooth', voices: 3, detune: 7,
          level: 0.2, attack: 0.09, release: 0.6, cutoff: 2400, q: 0.7, pan: pan * 0.4,
          vibrato: 5, vibRate: 5.0, rev: 0.55, del: 0.12,
        });
      });

      // luminous celesta arpeggios (8ths from bar 2)
      const arps = [
        { from: 8, to: 16, notes: ['D4', 'G4', 'B4', 'D5', 'G5', 'B5', 'G5', 'D5'] },
        { from: 16, to: 24, notes: ['B3', 'D4', 'F#4', 'A4', 'D5', 'F#5', 'D5', 'A4'] },
        { from: 24, to: 28, notes: ['A3', 'C#4', 'E4', 'A4', 'C#5', 'E5', 'C#5', 'A4'] },
        { from: 28, to: 32, notes: ['D4', 'F#4', 'A4', 'D5', 'F#5', 'A5', 'F#5', 'D5'] },
      ];
      for (const seg of arps) {
        const count = Math.round((seg.to - seg.from) / 0.5);
        for (let i = 0; i < count; i++) {
          const t = seg.from + i * 0.5;
          const late = t >= 24 ? 1.15 : 1;
          const acc = i % 8 === 0 ? 1.25 : 1;
          K.bell({
            t, freq: nf(seg.notes[i % seg.notes.length]), dur: 1.9,
            level: 0.115 * late * acc, type: 'celesta',
            pan: Math.sin(i * 0.85) * 0.38, rev: 0.62, del: 0.32,
          });
        }
      }

      // soft timpani, gong, cymbal swells, shimmer & glass sparkles
      K.taiko({ t: 0, f: 73.4, level: 0.36, dur: 1.1, rev: 0.5, drive: 0.6, sub: 0.3 });
      K.taiko({ t: 8, f: 98, level: 0.3, dur: 1.0, rev: 0.5, drive: 0.6, sub: 0.25 });
      K.taiko({ t: 16, f: 61.7, level: 0.3, dur: 1.1, rev: 0.5, drive: 0.6, sub: 0.3 });
      K.taiko({ t: 24, f: 55, level: 0.34, dur: 1.0, rev: 0.5, drive: 0.6, sub: 0.3 });
      K.taiko({ t: 28, f: 73.4, level: 0.5, dur: 1.4, rev: 0.55, drive: 0.7, sub: 0.4 });
      for (let k = 0; k < 8; k++) K.taiko({ t: 27.0 + k * 0.12, f: 73.4, level: 0.1 + k * 0.035, dur: 0.32, rev: 0.4, drive: 0.6 });
      K.bell({ t: 0.0, freq: 73.4, dur: 5.0, type: 'gong', level: 0.14, rev: 0.65, del: 0.1 });
      K.bell({ t: 28.0, freq: 73.4, dur: 5.5, type: 'gong', level: 0.26, rev: 0.65, del: 0.1 });
      for (const [t, dur] of [[14.4, 1.6], [26.2, 1.8], [30.0, 1.9]]) {
        K.noise({ t, attack: dur - 0.12, hold: 0.02, release: 0.12, level: 0.1, ftype: 'highpass', f0: 3200, q: 0.6, rev: 0.6, pan: 0.2 });
      }
      K.noise({ t: 8.5, attack: 2.0, hold: 0.5, release: 3.0, level: 0.03, ftype: 'highpass', f0: 5200, q: 0.5, rev: 0.7, pan: -0.2 });
      K.noise({ t: 19.0, attack: 2.5, hold: 0.4, release: 3.0, level: 0.035, ftype: 'highpass', f0: 5200, q: 0.5, rev: 0.7, pan: 0.2 });
      K.noise({ t: 28.0, attack: 0.6, hold: 1.2, release: 2.8, level: 0.05, ftype: 'highpass', f0: 5200, q: 0.5, rev: 0.7, pan: 0.0 });
      const sparkles = [[7.6, 'D6', 0.1], [15.7, 'G6', 0.09], [23.8, 'F#6', 0.1], [30.6, 'D7', 0.09], [31.25, 'A6', 0.07]];
      sparkles.forEach(([t, name, lv], i) => K.bell({ t, freq: nf(name), dur: 3.0, level: lv, type: 'glass', pan: i % 2 ? -0.35 : 0.35, rev: 0.82, del: 0.35 }));
      // final luminous cluster
      ['D6', 'F#6', 'A6', 'D7'].forEach((name, i) => {
        K.bell({ t: 28.0 + i * 0.09, freq: nf(name), dur: 3.2, level: 0.075, type: 'glass', pan: i % 2 ? 0.3 : -0.3, rev: 0.82, del: 0.35 });
      });
    },
  },

  /* ---------------------------------------------------------------------- */
  /*  DEATH — ТИШИНА · 24 s, no pulse. Austere low drone, hollow Dm(♭6, add9)  */
  /*  pad, two tolling temple bells, a distant "miserere" fragment, slowly     */
  /*  failing heartbeat, glass falling like ash.                              */
  /* ---------------------------------------------------------------------- */
  death: {
    main(K, ctx, bus, rng, def) {
      // deep hollow drone
      K.sine({ t: 0, freq: 36.7, dur: 24, level: 0.42, attack: 2.2, release: 4.0, rev: 0.1 });
      K.sine({ t: 0, freq: 55.0, dur: 24, level: 0.2, attack: 3.0, release: 4.0, rev: 0.15 });
      K.ens({
        t: 0, dur: 24, freqs: nfs(['D2', 'A2', 'D3']), type: 'sawtooth', voices: 2, detune: 8,
        level: 0.16, attack: 3.5, release: 4.5, cutoff: 150, cutoffEnd: 300, q: 0.8,
        spread: 0.5, rev: 0.45, cutLfo: 0.083, cutLfoDepth: 0.35,
      });
      // Dm(♭6, add9) dark pad
      K.ens({
        t: 1.5, dur: 21.5, freqs: nfs(['D2', 'A2', 'D3', 'F3', 'Bb3', 'E4']), type: 'sawtooth',
        voices: 3, detune: 11, level: 0.3, attack: 5.0, release: 5.5, cutoff: 480,
        cutoffEnd: 640, q: 0.8, spread: 0.9, vibrato: 5, vibRate: 3.9, rev: 0.65, del: 0.05,
      });
      // low choir
      K.choir({ t: 3.0, dur: 18.0, freqs: nfs(['D3', 'A3', 'F4']), vowel: 'oo', level: 0.26, attack: 4.5, release: 5.5, voices: 3, rev: 0.7, spread: 0.8 });

      // funeral bell tolls
      K.bell({ t: 0.5, freq: nf('D3'), dur: 9.5, level: 0.42, type: 'temple', rev: 0.65, del: 0.12 });
      K.bell({ t: 12.5, freq: nf('D3'), dur: 9.5, level: 0.38, type: 'temple', rev: 0.65, del: 0.12 });
      K.bell({ t: 6.5, freq: nf('A3'), dur: 8.0, level: 0.14, type: 'temple', rev: 0.75, del: 0.15, pan: 0.25 });
      K.bell({ t: 18.5, freq: nf('A3'), dur: 8.0, level: 0.12, type: 'temple', rev: 0.75, del: 0.15, pan: -0.25 });

      // distant "miserere" — the tail of the leitmotif, A–G–F–E
      const lament = [[12.6, 'A4', 3.2], [15.8, 'G4', 2.2], [18.2, 'F4', 2.4], [20.8, 'E4', 3.0]];
      for (const [t, name, dur] of lament) {
        K.choir({ t, dur, freqs: [nf(name)], vowel: 'ah', level: 0.2, attack: 1.0, release: 1.2, voices: 3, rev: 0.8, spread: 0.3, pan: 0.15 });
        K.bell({ t: t + 0.05, freq: nf(name) * 2, dur: 3.4, level: 0.05, type: 'glass', rev: 0.85, del: 0.3, pan: -0.2 });
      }

      // failing heartbeat, slowing
      const hb = [[0.8, 0.42, 44], [2.3, 0.4, 43], [4.0, 0.37, 42], [6.0, 0.33, 41], [8.3, 0.28, 40], [11.0, 0.23, 38], [14.2, 0.17, 36], [18.0, 0.1, 34]];
      for (const [t, lv, f] of hb) K.heart({ t, f, level: lv * 0.95, gap: 0.2 + t * 0.01, second: 0.7, rev: 0.04 });

      // glass falling like ash
      const fall = [[3.6, 'A5'], [9.4, 'F5'], [15.4, 'E5'], [20.6, 'D5']];
      fall.forEach(([t, name], i) => K.bell({ t, freq: nf(name), dur: 4.5, level: 0.095, type: 'glass', pan: i % 2 ? 0.3 : -0.3, rev: 0.86, del: 0.32 }));

      // wind + low cello + final sub swell
      K.noise({ t: 1.5, attack: 4.5, hold: 3.0, release: 6.0, level: 0.04, ftype: 'bandpass', f0: 420, f1: 240, q: 1.0, rev: 0.6, pan: -0.3 });
      K.noise({ t: 13.0, attack: 4.0, hold: 2.0, release: 5.0, level: 0.035, ftype: 'bandpass', f0: 260, f1: 480, q: 1.0, rev: 0.6, pan: 0.3 });
      K.ens({
        t: 11.5, dur: 11.0, freqs: nfs(['D2', 'A2']), type: 'sawtooth', voices: 2, detune: 7,
        level: 0.13, attack: 3.5, release: 4.0, cutoff: 320, q: 1.0, spread: 0.35,
        vibrato: 4, vibRate: 3.6, rev: 0.5,
      });
      K.sine({ t: 19.0, freq: 40, f1: 30, dur: 4.5, level: 0.22, attack: 2.2, release: 2.2, rev: 0.15 });
    },
  },

  /* ---------------------------------------------------------------------- */
  /*  PAUSED — ПАУЗА · 12 s. The music held under glass: soft Dm(add9) pad,   */
  /*  oo choir, two glass notes, sub.                                        */
  /* ---------------------------------------------------------------------- */
  paused: {
    main(K, ctx, bus, rng, def) {
      K.ens({
        t: 0, dur: 12, freqs: nfs(['D2', 'A2', 'D3', 'F3', 'E4']), type: 'sawtooth', voices: 3,
        detune: 8, level: 0.3, attack: 2.2, release: 3.2, cutoff: 420, cutoffEnd: 520, q: 0.8,
        spread: 0.8, vibrato: 4, rev: 0.62, cutLfo: 0.1667, cutLfoDepth: 0.2,
      });
      K.sine({ t: 0, freq: 36.7, dur: 12, level: 0.3, attack: 1.5, release: 2.8, rev: 0.1 });
      K.choir({ t: 1.5, dur: 8.5, freqs: nfs(['D3', 'A3', 'D4']), vowel: 'oo', level: 0.14, attack: 2.2, release: 2.6, voices: 3, rev: 0.7, spread: 0.7 });
      K.bell({ t: 1.8, freq: nf('A4'), dur: 3.8, level: 0.085, type: 'glass', rev: 0.8, del: 0.3, pan: 0.2 });
      K.bell({ t: 6.2, freq: nf('D5'), dur: 4.0, level: 0.075, type: 'glass', rev: 0.8, del: 0.3, pan: -0.2 });
      K.noise({ t: 1.0, attack: 3.0, hold: 2.0, release: 4.5, level: 0.03, ftype: 'lowpass', f0: 500, f1: 300, q: 0.7, rev: 0.5, pan: 0.2 });
    },
  },
};

/* ========================================================================== */
/*  SCORE — offline render → tail fold → soft normalise                        */
/* ========================================================================== */

/**
 * Render one stem of a cue to an AudioBuffer.
 * 1. Build the offline context and schedule the cue builder (loop + tail).
 * 2. Render with the generated convolution hall + ping-pong delay.
 * 3. Fold the rendered tail [L, L+tail) back over the head [0, tail): every
 *    echo / reverb that spills past the bar now rings under the downbeat of
 *    the next loop, so the loop point is sample-continuous.
 * 4. Remove DC, normalise to the stem's RMS target while respecting its peak
 *    ceiling (the realtime glue compressor + limiter handle the final mix).
 */
async function renderCueStemOffline(cueName, stemId, sampleRate) {
  const def = CUE_DEFS[cueName];
  if (!def) throw new Error('unknown cue ' + cueName);
  const stem = def.stems.find((s) => s.id === stemId);
  if (!stem) throw new Error('unknown stem ' + cueName + '/' + stemId);
  const sr = sampleRate || def.rate || 32000;
  const frames = Math.round(def.loop * sr);
  const tailFrames = Math.round(def.tail * sr);
  const ctx = new OfflineAudioContext(2, frames + tailFrames, sr);
  const outBuf = ctx.createBuffer(2, frames, sr);
  const seed = hashStr('koma:' + cueName + ':' + stemId);
  const dv = def.delay || {};
  const bus = createOfflineBus(ctx, {
    loopLen: def.loop, tailLen: def.tail, seed,
    reverbSeconds: def.reverb?.seconds ?? 4.0,
    reverbDecay: def.reverb?.decay ?? 2.5,
    reverbBright: def.reverb?.bright ?? 0.5,
    delay: def.delay !== false,
    delayTime: dv.time ?? 0.36,
    delayFeedback: dv.feedback ?? 0.36,
    delayReturn: dv.return ?? 0.62,
  });
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const K = makeScoreKit(ctx, bus, rng);
  const builder = CUE_BUILDERS[cueName] && CUE_BUILDERS[cueName][stemId];
  if (!builder) throw new Error('missing cue builder ' + cueName + '/' + stemId);
  const tb0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  builder(K, ctx, bus, rng, def);
  const tb1 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const rendered = await ctx.startRendering();
  const tr1 = (typeof performance !== 'undefined' ? performance.now() : Date.now());

  let rms = 0, peak = 0;
  for (let ch = 0; ch < 2; ch++) {
    const src = rendered.getChannelData(ch);
    const dst = outBuf.getChannelData(ch);
    for (let i = 0; i < frames; i++) dst[i] = src[i] || 0;
    const n = Math.min(tailFrames, frames, src.length - frames);
    for (let i = 0; i < n; i++) dst[i] += src[frames + i] || 0;
    // DC removal (and NaN guard)
    let sum = 0, count = 0;
    for (let i = 0; i < frames; i += 4) { sum += dst[i]; count++; }
    const mean = sum / Math.max(1, count);
    for (let i = 0; i < frames; i++) {
      let v = dst[i] - mean;
      if (!Number.isFinite(v)) v = 0;
      dst[i] = v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
      rms += v * v;
    }
  }
  rms = Math.sqrt(rms / (frames * 2));
  let gain = rms > 1e-8 ? stem.rms / rms : 1;
  if (peak > 0 && peak * gain > stem.peak) gain = stem.peak / peak;
  if (!Number.isFinite(gain)) gain = 1;

  let rms2 = 0, peak2 = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = outBuf.getChannelData(ch);
    for (let i = 0; i < frames; i++) {
      let v = d[i] * gain;
      if (v > 0.985) v = 0.985; else if (v < -0.985) v = -0.985;
      d[i] = v;
      const a = Math.abs(v);
      if (a > peak2) peak2 = a;
      rms2 += v * v;
    }
  }
  rms2 = Math.sqrt(rms2 / (frames * 2));
  return {
    buffer: outBuf,
    stats: {
      cue: cueName, stem: stemId, seconds: def.loop, sr,
      rms: +rms2.toFixed(4), peak: +peak2.toFixed(3),
      preRms: +rms.toFixed(4), prePeak: +peak.toFixed(3), gain: +gain.toFixed(3),
      buildMs: Math.round(tb1 - tb0), renderMs: Math.round(tr1 - tb1),
    },
  };
}

/* ========================================================================== */
/*  QA hooks for the offline score (no effect on the engineered score)         */
/* ========================================================================== */

/** Render one cue (all stems) on the main thread, for QA / offline analysis. */
export async function __qaRenderCue(cueName, sampleRate = 0) {
  const def = CUE_DEFS[cueName];
  if (!def) throw new Error('unknown cue ' + cueName);
  const res = { cue: cueName, stats: [], buffers: {} };
  for (const s of def.stems) {
    const r = await renderCueStemOffline(cueName, s.id, sampleRate || def.rate || RENDER_SR);
    res.stats.push(r.stats);
    res.buffers[s.id] = r.buffer;
  }
  return res;
}

export const __qaCueDefs = CUE_DEFS;
export const __qaInternals = { createOfflineBus, makeScoreKit, renderCueStemOffline, CUE_DEFS, CUE_BUILDERS };

/* ========================================================================== */
/*  REALTIME — compact synth primitives for one-shot SFX voices                */
/* ========================================================================== */

/** Oscillator tone with attack/hold/release envelope + optional pitch glide/filter. */
function vTone(v, o = {}) {
  const {
    t = 0, type = 'sine', f0 = 440, f1 = null, dur = 0.3, vol = 0.2,
    attack = 0.004, hold = 0, release = null, curve = 'exp', detune = 0,
    dest = v.out, filter = null, pan = 0, fTime = null, fCurve = 'exp',
  } = o;
  const ctx = v.ctx, t0 = v.t + t;
  const atk = Math.max(0.0008, attack);
  const rel = release == null ? Math.max(0.008, dur - atk - hold) : Math.max(0.008, release);
  const end = t0 + atk + hold + rel;
  const fMax = oscCeil(ctx);
  const f0s = Math.min(fMax, Math.max(1, f0));
  const f1s = f1 != null ? Math.min(fMax, Math.max(1, f1)) : null;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0s, t0);
  if (f1s != null) {
    const ft = Math.max(t0 + 0.005, t0 + (fTime == null ? atk + hold + rel : fTime));
    if (fCurve === 'exp') osc.frequency.exponentialRampToValueAtTime(f1s, ft);
    else osc.frequency.linearRampToValueAtTime(f1s, ft);
  }
  osc.detune.value = detune || 0;
  let tail = osc;
  if (filter) {
    const bq = ctx.createBiquadFilter();
    bq.type = filter.type || 'lowpass';
    bq.frequency.setValueAtTime(Math.max(20, filter.f0 ?? 1200), t0);
    if (filter.f1 != null) bq.frequency.exponentialRampToValueAtTime(Math.max(20, filter.f1), end);
    bq.Q.value = filter.q ?? 0.7;
    osc.connect(bq); tail = bq;
    v.nodes.push(bq);
  }
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t0 + atk);
  if (hold > 0) g.gain.setValueAtTime(Math.max(0.0002, vol), t0 + atk + hold);
  if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, end);
  else g.gain.linearRampToValueAtTime(0, end);
  tail.connect(g);
  if (pan) {
    const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
    g.connect(p); p.connect(dest); v.nodes.push(p);
  } else g.connect(dest);
  v.nodes.push(osc, g);
  osc.start(t0); osc.stop(end + 0.03);
  v.end = Math.max(v.end, end + 0.06);
  return g;
}

/** Filtered noise burst with attack/hold/release envelope + optional filter sweep. */
function vNoise(v, o = {}) {
  const {
    t = 0, dur = 0.2, vol = 0.15, attack = 0.002, hold = 0, release = null,
    ftype = 'bandpass', f0 = 1000, f1 = null, q = 0.8, curve = 'exp',
    dest = v.out, pan = 0,
  } = o;
  const ctx = v.ctx, t0 = v.t + t;
  const atk = Math.max(0.0006, attack);
  const rel = release == null ? Math.max(0.008, dur - atk - hold) : Math.max(0.008, release);
  const end = t0 + atk + hold + rel;
  const src = ctx.createBufferSource();
  src.buffer = v.noise; src.loop = true;
  const bq = ctx.createBiquadFilter();
  bq.type = ftype; bq.Q.value = q;
  bq.frequency.setValueAtTime(Math.max(20, f0), t0);
  if (f1 != null) bq.frequency.exponentialRampToValueAtTime(Math.max(20, f1), end);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t0 + atk);
  if (hold > 0) g.gain.setValueAtTime(Math.max(0.0002, vol), t0 + atk + hold);
  if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, end);
  else g.gain.linearRampToValueAtTime(0, end);
  src.connect(bq); bq.connect(g);
  if (pan) {
    const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
    g.connect(p); p.connect(dest); v.nodes.push(p);
  } else g.connect(dest);
  v.nodes.push(src, bq, g);
  src.start(t0, v.rnd() * 1.7); src.stop(end + 0.03);
  v.end = Math.max(v.end, end + 0.06);
  return g;
}

/** Additive glass/bell ping for UI, confirms, chimes. */
function vBell(v, o = {}) {
  const {
    t = 0, f = 880, vol = 0.1, dur = 0.5,
    ratios = [1, 2.0, 2.76, 4.1, 5.4], amps = [1, 0.35, 0.28, 0.14, 0.08],
    pan = 0, attack = 0.003,
  } = o;
  const total = amps.reduce((a, b) => a + b, 0);
  const fMax = oscCeil(v.ctx);
  for (let i = 0; i < ratios.length; i++) {
    const fi = f * ratios[i];
    if (fi > fMax) continue;
    const d = Math.max(0.035, dur * (1 - i * 0.11));
    vTone(v, { t, type: 'sine', f0: fi, vol: vol * (amps[i] / total), attack, release: d, pan });
  }
}

/** Double "lub-dub" thump used by introRise / tension risers. */
function vHeart(v, o = {}) {
  const { t = 0, f = 42, vol = 0.12, gap = 0.14, second = 0.7, pan = 0 } = o;
  vTone(v, { t, f0: f * 1.28, f1: f * 0.68, dur: 0.24, vol, attack: 0.014, release: 0.22, pan });
  vTone(v, { t: t + gap, f0: f * 1.12, f1: f * 0.62, dur: 0.2, vol: vol * second, attack: 0.014, release: 0.18, pan });
}

/* ========================================================================== */
/*  SFX — one-shot builders. Each receives a voice `v` + options + pitch        */
/* ========================================================================== */

const SFX_BUILDERS = {
  /* ── UI ──────────────────────────────────────────────────────────────── */
  uiHover(v, o, p) {
    const f = 1760 * p * (0.98 + v.rnd() * 0.04);
    vTone(v, { f0: f, dur: 0.09, vol: 0.045, attack: 0.003, release: 0.07, pan: (v.rnd() * 2 - 1) * 0.14 });
    vTone(v, { f0: f * 1.5, dur: 0.06, vol: 0.018, attack: 0.002, release: 0.05, pan: (v.rnd() * 2 - 1) * 0.2 });
    vNoise(v, { dur: 0.014, vol: 0.012, ftype: 'highpass', f0: 5000, q: 0.8 });
  },
  uiClick(v, o, p) {
    const f = 420 * p;
    vTone(v, { f0: f * 1.2, f1: f * 0.62, dur: 0.092, vol: 0.13, attack: 0.002, release: 0.088 });
    vTone(v, { f0: 1568 * p, dur: 0.12, vol: 0.055, attack: 0.002, release: 0.11 });
    vTone(v, { f0: 2349 * p, dur: 0.08, vol: 0.02, attack: 0.002, release: 0.07 });
    vNoise(v, { dur: 0.02, vol: 0.04, ftype: 'bandpass', f0: 2400, q: 1.2 });
  },
  uiBack(v, o, p) {
    vTone(v, { type: 'triangle', f0: 520 * p, f1: 330 * p, dur: 0.15, vol: 0.085, attack: 0.003, release: 0.14, filter: { type: 'lowpass', f0: 1400, q: 0.6 } });
    vTone(v, { f0: 392 * p, f1: 294 * p, dur: 0.16, vol: 0.06, attack: 0.004, release: 0.15 });
    vNoise(v, { dur: 0.06, vol: 0.02, ftype: 'bandpass', f0: 900, f1: 500, q: 1 });
  },
  uiOpen(v, o, p) {
    vNoise(v, { dur: 0.24, vol: 0.055, attack: 0.14, release: 0.09, ftype: 'bandpass', f0: 500, f1: 2400, q: 1.2 });
    vTone(v, { f0: 240 * p, f1: 360 * p, dur: 0.18, vol: 0.065, attack: 0.03, release: 0.14 });
    vTone(v, { f0: 360 * p, f1: 540 * p, dur: 0.16, vol: 0.03, attack: 0.04, release: 0.11 });
    vTone(v, { f0: 120, f1: 70, dur: 0.14, vol: 0.07, attack: 0.004, release: 0.12 });
    vTone(v, { t: 0.13, f0: 1175 * p, dur: 0.28, vol: 0.032, attack: 0.006, release: 0.26 });
    vTone(v, { t: 0.13, f0: 1760 * p, dur: 0.24, vol: 0.018, attack: 0.006, release: 0.22 });
  },
  introRise(v, o, p) {
    const T = 6.4;
    vTone(v, { f0: 30, f1: 46, dur: T, vol: 0.3, attack: 3.4, hold: 1.2, release: 1.8 });
    vNoise(v, { attack: 5.6, hold: 0.35, release: 0.3, vol: 0.24, ftype: 'bandpass', f0: 180, f1: 3200, q: 1.3 });
    vNoise(v, { attack: 5.4, hold: 0.25, release: 0.3, vol: 0.1, ftype: 'bandpass', f0: 900, f1: 5600, q: 0.8, pan: 0.3 });
    for (const f of [73.42, 110, 146.83, 220, 293.66]) {
      vTone(v, {
        type: 'sawtooth', f0: f, f1: f * 1.5, dur: T, vol: 0.058, attack: 5.2, hold: 0.5, release: 0.6,
        filter: { type: 'lowpass', f0: 160, f1: 2300, q: 1.0 }, detune: (v.rnd() * 2 - 1) * 8, pan: (v.rnd() * 2 - 1) * 0.4,
      });
    }
    for (const f of [659.25, 880, 1318.5]) vTone(v, { f0: f, dur: T, vol: 0.024, attack: 6.1, release: 0.25, pan: (v.rnd() * 2 - 1) * 0.4 });
    const hb = [[0.5, 0.08], [1.9, 0.1], [3.0, 0.12], [3.9, 0.14], [4.65, 0.16], [5.25, 0.18], [5.75, 0.2], [6.1, 0.22], [6.32, 0.24]];
    for (const [t, lv] of hb) vHeart(v, { t, f: 42, vol: lv, gap: 0.13, second: 0.7 });
    vTone(v, { t: 6.05, f0: 880, f1: 1760, dur: 0.35, vol: 0.05, attack: 0.25, release: 0.1 });
    vTone(v, { f0: 55, f1: 82, dur: T, vol: 0.12, attack: 5.3, hold: 0.5, release: 0.55 });
  },

  /* ── weapon ──────────────────────────────────────────────────────────── */
  rifleFire(v, o, p) {
    const pf = p * (0.97 + v.rnd() * 0.06);
    const pan = (v.rnd() * 2 - 1) * 0.06;
    vNoise(v, { dur: 0.045, vol: 0.3, attack: 0.001, release: 0.04, ftype: 'highpass', f0: 1000 * pf, q: 0.7, pan });
    vNoise(v, { dur: 0.15, vol: 0.26, attack: 0.001, hold: 0.008, release: 0.13, ftype: 'bandpass', f0: 900 * pf, f1: 420 * pf, q: 0.75, pan });
    vNoise(v, { dur: 0.07, vol: 0.1, attack: 0.001, release: 0.06, ftype: 'bandpass', f0: 3200 * pf, f1: 1500 * pf, q: 0.9, pan });
    vTone(v, { f0: 170 * pf, f1: 52 * pf, dur: 0.24, vol: 0.42, attack: 0.003, hold: 0.01, release: 0.21, pan });
    vTone(v, { type: 'sawtooth', f0: 190 * pf, f1: 66 * pf, dur: 0.14, vol: 0.14, attack: 0.002, release: 0.12, filter: { type: 'lowpass', f0: 1700, f1: 320, q: 0.8 }, pan });
    vTone(v, { f0: 1500 * pf, f1: 320 * pf, dur: 0.062, vol: 0.055, attack: 0.001, release: 0.058, pan });
    vTone(v, { f0: 55, dur: 0.22, vol: 0.2, attack: 0.004, release: 0.2 });
  },
  rifleTail(v, o, p) {
    const pan = (v.rnd() * 2 - 1) * 0.22;
    vNoise(v, { t: 0.03, attack: 0.025, hold: 0.05, release: 0.55, vol: 0.065, ftype: 'bandpass', f0: 1000, f1: 420, q: 0.7, pan });
    vNoise(v, { t: 0.05, attack: 0.02, hold: 0.05, release: 0.5, vol: 0.06, ftype: 'lowpass', f0: 420, f1: 140, q: 0.6, pan });
    vTone(v, { t: 0.02, f0: 95, f1: 44, dur: 0.55, vol: 0.06, attack: 0.02, release: 0.5, pan });
    vNoise(v, { t: 0.13, attack: 0.03, hold: 0.04, release: 0.45, vol: 0.035, ftype: 'bandpass', f0: 700, f1: 350, q: 0.8, pan: -pan });
  },
  dryFire(v, o, p) {
    vNoise(v, { dur: 0.02, vol: 0.075, ftype: 'highpass', f0: 2600, q: 0.8, attack: 0.001 });
    vTone(v, { type: 'square', f0: 1300 * p, f1: 760 * p, dur: 0.035, vol: 0.045, attack: 0.001, release: 0.03, filter: { type: 'lowpass', f0: 2400, q: 0.8 } });
    vTone(v, { f0: 150, f1: 88, dur: 0.07, vol: 0.1, attack: 0.002, release: 0.06 });
  },
  reloadStart(v, o, p) {
    vNoise(v, { dur: 0.03, vol: 0.1, ftype: 'bandpass', f0: 1900, q: 2.0, attack: 0.001 });
    vTone(v, { type: 'square', f0: 940 * p, f1: 620 * p, dur: 0.035, vol: 0.045, attack: 0.001, release: 0.03, filter: { type: 'lowpass', f0: 2400, q: 0.8 } });
    vNoise(v, { t: 0.06, attack: 0.07, hold: 0.02, release: 0.13, vol: 0.05, ftype: 'bandpass', f0: 500, f1: 1800, q: 1.2 });
    vTone(v, { t: 0.15, f0: 130, f1: 68, dur: 0.12, vol: 0.12, attack: 0.003, release: 0.1 });
    vNoise(v, { t: 0.15, dur: 0.07, vol: 0.055, ftype: 'lowpass', f0: 600, q: 0.7 });
    vNoise(v, { t: 0.25, dur: 0.022, vol: 0.06, ftype: 'bandpass', f0: 2500, q: 3, attack: 0.001 });
    vTone(v, { t: 0.25, f0: 1440 * p, dur: 0.035, vol: 0.035, attack: 0.001, release: 0.03 });
  },
  reloadEnd(v, o, p) {
    vTone(v, { f0: 110, f1: 55, dur: 0.14, vol: 0.19, attack: 0.003, release: 0.12 });
    vNoise(v, { dur: 0.06, vol: 0.085, ftype: 'bandpass', f0: 760, q: 1.0, attack: 0.002 });
    vTone(v, { f0: 1600 * p, dur: 0.05, vol: 0.04, attack: 0.001, release: 0.045 });
    vTone(v, { t: 0.04, type: 'triangle', f0: 320 * p, f1: 1480 * p, dur: 0.28, vol: 0.045, attack: 0.04, release: 0.08 });
    vNoise(v, { t: 0.05, attack: 0.12, hold: 0.04, release: 0.1, vol: 0.035, ftype: 'bandpass', f0: 700, f1: 2600, q: 2 });
    vBell(v, { t: 0.3, f: 1174.7 * p, vol: 0.075, dur: 0.45 });
    vBell(v, { t: 0.32, f: 1760 * p, vol: 0.035, dur: 0.4 });
  },
  aimIn(v) {
    vNoise(v, { dur: 0.17, vol: 0.032, attack: 0.1, release: 0.06, ftype: 'bandpass', f0: 500, f1: 1600, q: 1.3 });
    vTone(v, { f0: 330, f1: 520, dur: 0.16, vol: 0.024, attack: 0.07, release: 0.05 });
  },
  aimOut(v) {
    vNoise(v, { dur: 0.14, vol: 0.03, attack: 0.04, release: 0.09, ftype: 'bandpass', f0: 1400, f1: 420, q: 1.2 });
    vTone(v, { f0: 500, f1: 300, dur: 0.12, vol: 0.022, attack: 0.03, release: 0.08 });
  },

  /* ── combat feedback ─────────────────────────────────────────────────── */
  hit(v, o, p) {
    const f = p * (0.94 + v.rnd() * 0.12);
    vNoise(v, { dur: 0.045, vol: 0.13, ftype: 'bandpass', f0: 2600 * f, f1: 1600 * f, q: 1.8, attack: 0.001, release: 0.04 });
    vTone(v, { f0: 1150 * f, f1: 800 * f, dur: 0.045, vol: 0.075, attack: 0.001, release: 0.04 });
    vTone(v, { f0: 200, f1: 90, dur: 0.07, vol: 0.1, attack: 0.002, release: 0.06 });
    vNoise(v, { dur: 0.07, vol: 0.04, ftype: 'lowpass', f0: 650, q: 0.8, attack: 0.002 });
  },
  headshot(v, o, p) {
    const f = p * (0.95 + v.rnd() * 0.1);
    vNoise(v, { dur: 0.025, vol: 0.12, ftype: 'highpass', f0: 3000, q: 0.7, attack: 0.001, release: 0.02 });
    vBell(v, { f: 2350 * f, vol: 0.11, dur: 0.2, pan: 0.1 });
    vBell(v, { f: 3520 * f, vol: 0.06, dur: 0.16, pan: -0.1 });
    vTone(v, { f0: 180, f1: 80, dur: 0.12, vol: 0.14, attack: 0.002, release: 0.1 });
    vTone(v, { f0: 4700 * f, dur: 0.1, vol: 0.03, attack: 0.001, release: 0.09 });
  },
  kill(v, o, p) {
    const heavy = !!o.heavy, hs = !!o.headshot;
    const f = p * (0.96 + v.rnd() * 0.08);
    vTone(v, { f0: 130 * f, f1: 45 * f, dur: 0.24, vol: 0.28, attack: 0.003, release: 0.22 });
    vNoise(v, { dur: 0.2, vol: 0.16, ftype: 'lowpass', f0: 850, f1: 150, q: 0.7, attack: 0.002, release: 0.18 });
    vTone(v, { f0: 55, dur: 0.28, vol: 0.18, attack: 0.006, release: 0.26 });
    vBell(v, { f: 1760 * f, vol: 0.085, dur: 0.28 });
    vBell(v, { f: 2640 * f, vol: 0.045, dur: 0.22, pan: 0.15 });
    if (hs) vBell(v, { f: 3520 * f, vol: 0.04, dur: 0.22, pan: -0.15 });
    if (heavy) {
      vNoise(v, { attack: 0.01, hold: 0.03, release: 0.32, vol: 0.12, ftype: 'bandpass', f0: 700, f1: 180, q: 0.8 });
      vTone(v, { f0: 85, f1: 34, dur: 0.4, vol: 0.2, attack: 0.01, release: 0.36 });
    }
  },
  playerHurt(v, o) {
    const k = o.heavy ? 1.25 : 1;
    vTone(v, { f0: 120, f1: 42, dur: 0.34, vol: 0.4 * k, attack: 0.004, hold: 0.01, release: 0.3 });
    vNoise(v, { attack: 0.003, hold: 0.02, release: 0.2, vol: 0.22 * k, ftype: 'bandpass', f0: 460, f1: 170, q: 0.7 });
    vNoise(v, { dur: 0.08, vol: 0.05, ftype: 'highpass', f0: 1900, q: 0.7, attack: 0.001, release: 0.07 });
    vTone(v, { type: 'sawtooth', f0: 180, f1: 68, dur: 0.2, vol: 0.1, attack: 0.004, release: 0.17, filter: { type: 'lowpass', f0: 900, f1: 250, q: 0.8 } });
    vTone(v, { t: 0.06, f0: 920, dur: 0.7, vol: 0.032, attack: 0.07, release: 0.62, pan: -0.2 });
    vTone(v, { t: 0.08, f0: 1380, dur: 0.6, vol: 0.016, attack: 0.08, release: 0.5, pan: 0.2 });
  },
  playerDeath(v) {
    vTone(v, { f0: 96, f1: 24, dur: 1.6, vol: 0.52, attack: 0.006, hold: 0.03, release: 1.5 });
    vNoise(v, { attack: 0.006, hold: 0.05, release: 1.2, vol: 0.28, ftype: 'lowpass', f0: 700, f1: 70, q: 0.6 });
    vNoise(v, { dur: 0.25, vol: 0.07, ftype: 'highpass', f0: 1800, q: 0.7, attack: 0.002, release: 0.22 });
    vTone(v, { t: 0.04, type: 'sawtooth', f0: 320, f1: 28, dur: 1.5, vol: 0.15, attack: 0.02, release: 1.4, filter: { type: 'lowpass', f0: 1100, f1: 90, q: 1.0 }, pan: 0.15 });
    vTone(v, { t: 0.12, f0: 660, dur: 1.8, vol: 0.036, attack: 0.1, release: 1.7, pan: -0.2 });
    vTone(v, { t: 0.14, f0: 990, dur: 1.6, vol: 0.022, attack: 0.12, release: 1.5, pan: 0.2 });
    vNoise(v, { t: 0.1, attack: 0.15, hold: 0.2, release: 1.4, vol: 0.06, ftype: 'bandpass', f0: 300, f1: 120, q: 1.2 });
  },
  footstep(v, o, p) {
    const sprint = !!o.sprint;
    const k = sprint ? 1.18 : 1;
    const pf = p * (0.92 + v.rnd() * 0.16);
    const pan = o.pan != null ? clamp(o.pan, -1, 1) : (v.rnd() * 2 - 1) * 0.16;
    vTone(v, { f0: 80 * pf, f1: 46 * pf, dur: sprint ? 0.07 : 0.09, vol: 0.115 * k, attack: 0.004, release: 0.07, pan });
    vNoise(v, { dur: sprint ? 0.06 : 0.085, vol: 0.085 * k, ftype: 'bandpass', f0: 520 * pf + v.rnd() * 220, f1: 340 * pf, q: 1.0, attack: 0.002, release: 0.065, pan });
    vNoise(v, { t: 0.012, dur: 0.045, vol: 0.035 * k, ftype: 'bandpass', f0: 1900 + v.rnd() * 500, q: 0.7, attack: 0.001, release: 0.04, pan: -pan });
    if (v.rnd() > 0.55) vNoise(v, { dur: 0.035, vol: 0.016, ftype: 'highpass', f0: 3400, q: 0.6, attack: 0.002, release: 0.03, pan });
    if (sprint) vNoise(v, { attack: 0.04, hold: 0.02, release: 0.07, vol: 0.035, ftype: 'bandpass', f0: 700, f1: 1200, q: 0.7, pan });
  },
  jump(v) {
    vNoise(v, { attack: 0.035, hold: 0.03, release: 0.11, vol: 0.065, ftype: 'bandpass', f0: 480, f1: 1050, q: 0.8 });
    vTone(v, { f0: 95, f1: 60, dur: 0.11, vol: 0.075, attack: 0.006, release: 0.09 });
  },
  land(v, o) {
    const k = o.heavy ? 1.3 : 1;
    vTone(v, { f0: 105, f1: 40, dur: 0.2, vol: 0.25 * k, attack: 0.004, release: 0.18 });
    vNoise(v, { dur: 0.13, vol: 0.14 * k, ftype: 'bandpass', f0: 480, f1: 170, q: 0.8, attack: 0.002, release: 0.11 });
    vNoise(v, { t: 0.015, dur: 0.08, vol: 0.06 * k, ftype: 'bandpass', f0: 1700, q: 0.7, attack: 0.003, release: 0.07 });
  },

  /* ── abilities / anchors / flow ──────────────────────────────────────── */
  ability(v) {
    vNoise(v, { attack: 0.12, hold: 0.01, release: 0.03, vol: 0.2, ftype: 'bandpass', f0: 300, f1: 2800, q: 1.4 });
    const T = 0.13;
    vTone(v, { t: T, f0: 95, f1: 27, dur: 0.95, vol: 0.52, attack: 0.005, hold: 0.03, release: 0.85 });
    vNoise(v, { t: T, attack: 0.004, hold: 0.04, release: 0.55, vol: 0.32, ftype: 'lowpass', f0: 900, f1: 90, q: 0.7 });
    vNoise(v, { t: T, attack: 0.004, hold: 0.02, release: 0.6, vol: 0.22, ftype: 'bandpass', f0: 2600, f1: 280, q: 0.6, pan: 0.1 });
    vNoise(v, { t: T, attack: 0.01, hold: 0.04, release: 0.85, vol: 0.06, ftype: 'highpass', f0: 4500, q: 0.5, pan: -0.2 });
    vBell(v, { t: T + 0.02, f: 1174.7, vol: 0.07, dur: 0.9, pan: 0.25 });
    vBell(v, { t: T + 0.05, f: 1760, vol: 0.045, dur: 0.8, pan: -0.25 });
    vBell(v, { t: T + 0.08, f: 2349.3, vol: 0.03, dur: 0.7, pan: 0.1 });
    vTone(v, { t: T, f0: 70, f1: 40, dur: 1.0, vol: 0.3, attack: 0.006, release: 0.9 });
  },
  abilityReady(v) {
    vBell(v, { f: 880, vol: 0.06, dur: 0.5, pan: 0.12 });
    vBell(v, { t: 0.13, f: 1174.66, vol: 0.055, dur: 0.55, pan: -0.12 });
    vTone(v, { t: 0.02, f0: 1760, dur: 0.4, vol: 0.014, attack: 0.03, release: 0.35, pan: 0.2 });
    vNoise(v, { dur: 0.4, vol: 0.018, attack: 0.15, release: 0.22, ftype: 'highpass', f0: 5000, q: 0.6 });
  },
  anchorStart(v) {
    vTone(v, { f0: 220, f1: 330, dur: 1.5, vol: 0.1, attack: 0.3, hold: 0.55, release: 0.65 });
    vTone(v, { f0: 440, f1: 660, dur: 1.5, vol: 0.05, attack: 0.35, hold: 0.45, release: 0.7 });
    vTone(v, { f0: 110, dur: 1.5, vol: 0.08, attack: 0.4, release: 1.0 });
    vNoise(v, { attack: 0.9, hold: 0.1, release: 0.5, vol: 0.055, ftype: 'bandpass', f0: 700, f1: 2600, q: 3.5 });
    vTone(v, { f0: 55, dur: 1.6, vol: 0.15, attack: 0.35, release: 1.1 });
    for (const t of [0.2, 0.5, 0.8]) vBell(v, { t, f: 1320, vol: 0.022, dur: 0.3, pan: (v.rnd() * 2 - 1) * 0.3 });
  },
  anchorSynced(v) {
    vNoise(v, { attack: 0.28, hold: 0.02, release: 0.06, vol: 0.1, ftype: 'bandpass', f0: 400, f1: 3500, q: 1.1 });
    const T = 0.34;
    vTone(v, { t: T, f0: 72, f1: 36, dur: 1.9, vol: 0.34, attack: 0.01, hold: 0.05, release: 1.75 });
    vTone(v, { t: T, f0: 36, dur: 2.0, vol: 0.2, attack: 0.03, release: 1.85 });
    const notes = [[587.33, 0.09, 0], [880, 0.075, 0.07], [1174.66, 0.06, 0.14], [1479.98, 0.045, 0.2], [1760, 0.035, 0.26], [293.66, 0.09, 0]];
    for (const [f, vol, dt] of notes) vBell(v, { t: T + dt, f, vol, dur: 2.2, pan: (v.rnd() * 2 - 1) * 0.22 });
    vNoise(v, { t: T, attack: 0.3, hold: 0.2, release: 1.5, vol: 0.045, ftype: 'highpass', f0: 4200, q: 0.5 });
  },
  waveClear(v) {
    vTone(v, { f0: 78, f1: 40, dur: 1.2, vol: 0.3, attack: 0.008, hold: 0.02, release: 1.1 });
    vNoise(v, { attack: 0.25, hold: 0.1, release: 0.9, vol: 0.07, ftype: 'highpass', f0: 3800, q: 0.5 });
    const seq = [[440, 0.05], [523.25, 0.18], [587.33, 0.32], [698.46, 0.48], [880, 0.68]];
    for (const [f, dt] of seq) vBell(v, { t: dt, f, vol: 0.075, dur: 1.6, pan: (v.rnd() * 2 - 1) * 0.3 });
    for (const [f, dt] of [[293.66, 0.05], [349.23, 0.08], [440, 0.12]]) {
      vTone(v, { t: dt, type: 'triangle', f0: f, dur: 1.6, vol: 0.045, attack: 0.25, release: 1.2, filter: { type: 'lowpass', f0: 1500, q: 0.6 } });
    }
  },
  portalOpen(v) {
    vTone(v, { f0: 40, f1: 56, dur: 1.8, vol: 0.2, attack: 0.5, hold: 0.4, release: 0.8 });
    for (const f of [73.42, 77.78]) {
      vTone(v, { type: 'sawtooth', f0: f, dur: 1.7, vol: 0.085, attack: 0.45, hold: 0.5, release: 0.7, filter: { type: 'lowpass', f0: 420, q: 2.0 }, detune: (v.rnd() * 2 - 1) * 6 });
    }
    vNoise(v, { attack: 0.7, hold: 0.25, release: 0.6, vol: 0.14, ftype: 'bandpass', f0: 180, f1: 1400, q: 1.4 });
    vNoise(v, { t: 0.1, attack: 0.25, hold: 0.45, release: 0.75, vol: 0.12, ftype: 'bandpass', f0: 1200, f1: 340, q: 1.2, pan: -0.2 });
    vNoise(v, { t: 0.2, attack: 0.9, hold: 0.2, release: 0.4, vol: 0.04, ftype: 'highpass', f0: 2600, q: 0.6, pan: 0.3 });
    vTone(v, { t: 0.1, type: 'triangle', f0: 182, f1: 118, dur: 1.4, vol: 0.05, attack: 0.4, release: 0.8 });
    vTone(v, { t: 0.1, type: 'triangle', f0: 176, f1: 112, dur: 1.4, vol: 0.045, attack: 0.4, release: 0.8 });
  },

  /* ── enemies ─────────────────────────────────────────────────────────── */
  enemyGrowl(v, o, p) {
    const base = (58 + v.rnd() * 24) * p;
    const dur = 0.55 + v.rnd() * 0.45;
    const pan = o.pan != null ? clamp(o.pan, -1, 1) : (v.rnd() * 2 - 1) * 0.35;
    const atk = 0.08, hold = dur * 0.42, rel = Math.max(0.08, dur - atk - hold);
    vTone(v, { type: 'sawtooth', f0: base, f1: base * 0.78, attack: atk, hold, release: rel, vol: 0.1, filter: { type: 'lowpass', f0: 660, f1: 360, q: 2.2 }, pan, detune: (v.rnd() * 2 - 1) * 10 });
    vTone(v, { type: 'square', f0: base * 0.5, f1: base * 0.42, attack: 0.07, hold: dur * 0.35, release: Math.max(0.08, dur - 0.07 - dur * 0.35), vol: 0.075, filter: { type: 'lowpass', f0: 320, q: 1.0 }, pan: pan * 0.5 });
    vTone(v, { type: 'sawtooth', f0: base * 1.5, f1: base * 1.25, attack: 0.1, hold: dur * 0.3, release: Math.max(0.08, dur * 0.8 - 0.1 - dur * 0.3), vol: 0.035, filter: { type: 'lowpass', f0: 900, q: 2.0 }, pan: -pan * 0.4 });
    vNoise(v, { attack: atk, hold: dur * 0.35, release: Math.max(0.08, dur - atk - dur * 0.35), vol: 0.065, ftype: 'bandpass', f0: 420, f1: 250, q: 2.5, pan });
    vNoise(v, { attack: 0.1, hold: dur * 0.2, release: Math.max(0.08, dur * 0.7 - 0.1 - dur * 0.2), vol: 0.025, ftype: 'bandpass', f0: 1300, f1: 900, q: 4, pan: -pan * 0.5 });
  },
  enemySwing(v, o, p) {
    const pan = o.pan != null ? clamp(o.pan, -1, 1) : (v.rnd() * 2 - 1) * 0.4;
    vNoise(v, { attack: 0.08, hold: 0.02, release: 0.18, vol: 0.15, ftype: 'bandpass', f0: 360 * p, f1: 1350 * p, q: 1.6, pan });
    vNoise(v, { t: 0.03, attack: 0.06, hold: 0.02, release: 0.12, vol: 0.05, ftype: 'bandpass', f0: 800 * p, f1: 2300 * p, q: 0.8, pan: -pan * 0.6 });
    vNoise(v, { attack: 0.09, hold: 0.02, release: 0.13, vol: 0.065, ftype: 'lowpass', f0: 220, f1: 420, q: 0.7, pan });
  },
  enemyHit(v, o, p) {
    const f = p * (0.93 + v.rnd() * 0.14);
    vTone(v, { f0: 130 * f, f1: 52 * f, dur: 0.12, vol: 0.18, attack: 0.002, release: 0.105 });
    vNoise(v, { dur: 0.1, vol: 0.13, ftype: 'lowpass', f0: 1200, f1: 240, q: 0.9, attack: 0.001, release: 0.09 });
    vNoise(v, { dur: 0.055, vol: 0.065, ftype: 'bandpass', f0: 720, q: 1.2, attack: 0.001, release: 0.045 });
    vNoise(v, { dur: 0.022, vol: 0.04, ftype: 'highpass', f0: 2300, q: 0.7, attack: 0.001, release: 0.018 });
  },
  enemyDeath(v, o, p) {
    const heavy = !!o.heavy;
    const k = heavy ? 1.35 : 1;
    const base = (heavy ? 122 : 152) * (0.92 + v.rnd() * 0.16) * p;
    vNoise(v, { dur: 0.4, vol: 0.17 * k, ftype: 'lowpass', f0: 1300, f1: 160, q: 0.8, attack: 0.006, release: 0.36 });
    vNoise(v, { t: 0.02, dur: 0.32, vol: 0.09 * k, ftype: 'bandpass', f0: 520, f1: 170, q: 2.2, attack: 0.01, release: 0.3 });
    vTone(v, { type: 'sawtooth', f0: base, f1: 42, dur: 0.6, vol: 0.12 * k, attack: 0.02, hold: 0.1, release: 0.45, filter: { type: 'lowpass', f0: 720, f1: 140, q: 1.4 }, pan: -0.1 });
    vTone(v, { f0: 64, f1: 30, dur: 0.55, vol: 0.2 * k, attack: 0.006, release: 0.5 });
    vNoise(v, { t: 0.1, attack: 0.1, hold: 0.05, release: 0.55, vol: 0.055, ftype: 'highpass', f0: 2500, q: 0.6, pan: 0.2 });
    if (heavy) {
      vTone(v, { f0: 74, f1: 28, dur: 0.8, vol: 0.28, attack: 0.006, release: 0.75 });
      vNoise(v, { dur: 0.6, vol: 0.14, ftype: 'lowpass', f0: 600, f1: 90, q: 0.7, attack: 0.004, release: 0.55 });
    }
  },
  wardenCast(v) {
    vTone(v, { f0: 640, f1: 1280, dur: 1.0, vol: 0.08, attack: 0.4, hold: 0.33, release: 0.25 });
    vTone(v, { f0: 960, f1: 1920, dur: 1.0, vol: 0.045, attack: 0.45, hold: 0.28, release: 0.25, pan: 0.25 });
    vTone(v, { f0: 480, f1: 960, dur: 1.0, vol: 0.055, attack: 0.4, hold: 0.33, release: 0.25, pan: -0.2 });
    vNoise(v, { attack: 0.6, hold: 0.2, release: 0.18, vol: 0.09, ftype: 'bandpass', f0: 600, f1: 3600, q: 3.0, pan: 0.15 });
    vTone(v, { f0: 80, dur: 1.0, vol: 0.11, attack: 0.4, hold: 0.33, release: 0.25 });
    for (let i = 0; i < 5; i++) vTone(v, { t: 0.12 + i * 0.14, f0: 1600 + i * 160, dur: 0.09, vol: 0.018, attack: 0.004, release: 0.08, pan: i % 2 ? 0.3 : -0.3 });
  },
  wardenOrbHit(v, o, p) {
    vTone(v, { f0: 1800 * p, f1: 180 * p, dur: 0.27, vol: 0.18, attack: 0.001, release: 0.24 });
    vTone(v, { type: 'sawtooth', f0: 700 * p, f1: 90 * p, dur: 0.24, vol: 0.09, attack: 0.002, release: 0.2, filter: { type: 'lowpass', f0: 1600, f1: 300, q: 1.4 } });
    vNoise(v, { dur: 0.085, vol: 0.17, ftype: 'bandpass', f0: 2800, f1: 1600, q: 0.8, attack: 0.001, release: 0.07 });
    vTone(v, { f0: 110, f1: 45, dur: 0.2, vol: 0.2, attack: 0.003, release: 0.17 });
    vNoise(v, { t: 0.03, attack: 0.01, hold: 0.03, release: 0.2, vol: 0.06, ftype: 'bandpass', f0: 900, f1: 300, q: 1.2 });
  },

  /* ── boss ────────────────────────────────────────────────────────────── */
  bossRoar(v) {
    vTone(v, { f0: 36, f1: 52, dur: 2.6, vol: 0.4, attack: 0.28, hold: 0.9, release: 1.3 });
    vTone(v, { type: 'sawtooth', f0: 55, f1: 46, dur: 2.5, vol: 0.2, attack: 0.25, hold: 1.0, release: 1.15, filter: { type: 'lowpass', f0: 480, f1: 1100, q: 2.0 }, detune: -7 });
    vTone(v, { type: 'sawtooth', f0: 82.4, f1: 68, dur: 2.5, vol: 0.15, attack: 0.25, hold: 1.0, release: 1.1, filter: { type: 'lowpass', f0: 620, f1: 1400, q: 2.4 }, detune: 8 });
    vTone(v, { type: 'sawtooth', f0: 58, f1: 49, dur: 2.5, vol: 0.13, attack: 0.3, hold: 0.9, release: 1.15, filter: { type: 'lowpass', f0: 520, q: 2.0 }, detune: 19 });
    vNoise(v, { attack: 0.3, hold: 0.9, release: 1.0, vol: 0.15, ftype: 'bandpass', f0: 320, f1: 760, q: 2.6, pan: -0.15 });
    vNoise(v, { attack: 0.35, hold: 0.6, release: 0.9, vol: 0.06, ftype: 'bandpass', f0: 2200, f1: 1500, q: 5.0, pan: 0.25 });
    vTone(v, { f0: 880, dur: 2.2, vol: 0.03, attack: 0.35, hold: 0.8, release: 0.9, pan: 0.2, detune: 30 });
    vTone(v, { f0: 933, dur: 2.2, vol: 0.028, attack: 0.35, hold: 0.8, release: 0.9, pan: -0.2, detune: -30 });
    vTone(v, { f0: 92, f1: 28, dur: 0.9, vol: 0.38, attack: 0.005, hold: 0.02, release: 0.85 });
    vNoise(v, { dur: 0.6, vol: 0.2, ftype: 'lowpass', f0: 520, f1: 80, q: 0.6, attack: 0.003, release: 0.55 });
  },
  bossHit(v, o, p) {
    const f = p * (0.95 + v.rnd() * 0.1);
    vTone(v, { f0: 100 * f, f1: 45 * f, dur: 0.19, vol: 0.22, attack: 0.002, release: 0.17 });
    vTone(v, { f0: 50, dur: 0.25, vol: 0.12, attack: 0.005, release: 0.23 });
    vNoise(v, { dur: 0.06, vol: 0.12, ftype: 'bandpass', f0: 1700, f1: 900, q: 2.0, attack: 0.001, release: 0.05 });
    for (const [ratio, vol] of [[196, 0.05], [297, 0.04], [441, 0.035], [613, 0.025]]) {
      vTone(v, { f0: ratio * f, dur: 0.28 - ratio * 0.0002, vol, attack: 0.002, release: 0.24 });
    }
  },
  bossPhase(v) {
    vNoise(v, { attack: 0.32, hold: 0.02, release: 0.05, vol: 0.16, ftype: 'bandpass', f0: 300, f1: 3000, q: 1.3 });
    const T = 0.34;
    vTone(v, { t: T, f0: 96, f1: 25, dur: 1.7, vol: 0.5, attack: 0.004, hold: 0.03, release: 1.6 });
    vNoise(v, { t: T, attack: 0.003, hold: 0.03, release: 1.05, vol: 0.25, ftype: 'lowpass', f0: 920, f1: 70, q: 0.6 });
    vNoise(v, { t: T, attack: 0.004, hold: 0.02, release: 0.85, vol: 0.12, ftype: 'bandpass', f0: 3800, f1: 1200, q: 0.5, pan: 0.25 });
    vNoise(v, { t: T, attack: 0.004, hold: 0.02, release: 0.75, vol: 0.08, ftype: 'highpass', f0: 4500, q: 0.6, pan: -0.25 });
    vBell(v, { t: T, f: 82, vol: 0.3, dur: 2.4 });
    for (const f of [73.42, 77.78, 110]) {
      vTone(v, { t: T, type: 'sawtooth', f0: f, dur: 1.7, vol: 0.09, attack: 0.01, hold: 0.2, release: 1.4, filter: { type: 'lowpass', f0: 1300, f1: 280, q: 1.5 }, detune: (v.rnd() * 2 - 1) * 9 });
    }
  },
  bossDeath(v) {
    vTone(v, { f0: 100, f1: 22, dur: 3.1, vol: 0.56, attack: 0.005, hold: 0.04, release: 3.0 });
    vNoise(v, { attack: 0.012, hold: 0.1, release: 2.6, vol: 0.3, ftype: 'lowpass', f0: 750, f1: 45, q: 0.6 });
    vNoise(v, { attack: 0.05, hold: 0.1, release: 2.2, vol: 0.2, ftype: 'bandpass', f0: 1300, f1: 100, q: 0.7, pan: -0.15 });
    vNoise(v, { t: 0.04, attack: 0.02, hold: 0.05, release: 1.0, vol: 0.09, ftype: 'highpass', f0: 3000, q: 0.5, pan: 0.2 });
    vBell(v, { t: 0.15, f: 880, vol: 0.07, dur: 2.4, pan: 0.25 });
    vBell(v, { t: 0.5, f: 698.46, vol: 0.065, dur: 2.2, pan: -0.2 });
    vBell(v, { t: 0.85, f: 659.25, vol: 0.06, dur: 2.2, pan: 0.15 });
    vBell(v, { t: 1.25, f: 293.66, vol: 0.08, dur: 2.8, pan: -0.1 });
    for (const [f, vv, pan] of [[293.66, 0.05, -0.2], [440, 0.045, 0.2], [587.33, 0.04, -0.1], [739.99, 0.035, 0.1]]) {
      vTone(v, { t: 1.1, f0: f, dur: 2.9, vol: vv, attack: 0.8, release: 2.0, pan });
    }
    vTone(v, { t: 0.8, type: 'sawtooth', f0: 73.42, dur: 2.8, vol: 0.08, attack: 0.2, hold: 0.5, release: 2.1, filter: { type: 'lowpass', f0: 520, q: 1.2 } });
    vTone(v, { t: 0.8, type: 'sawtooth', f0: 110, dur: 2.8, vol: 0.06, attack: 0.25, hold: 0.4, release: 2.1, filter: { type: 'lowpass', f0: 460, q: 1.2 } });
  },

  /* ── outcome ─────────────────────────────────────────────────────────── */
  victory(v) {
    vTone(v, { f0: 72, f1: 36, dur: 1.8, vol: 0.25, attack: 0.05, release: 1.2 });
    vNoise(v, { attack: 0.35, hold: 0.2, release: 1.7, vol: 0.05, ftype: 'highpass', f0: 4000, q: 0.5 });
    const notes = [[293.66, 0.07, 0, 0.2], [440, 0.06, 0.05, 0.2], [587.33, 0.055, 0.1, 0.12], [739.99, 0.045, 0.16, 0.1], [880, 0.04, 0.22, 0.12], [1174.66, 0.03, 0.3, 0.1]];
    for (const [f, vol, dt, pan] of notes) vTone(v, { t: dt, f0: f, dur: 2.4, vol, attack: 0.18, hold: 0.4, release: 1.8, pan: (v.rnd() * 2 - 1) * pan });
    const bells = [[587.33, 0.1], [739.99, 0.24], [880, 0.38], [1174.66, 0.52], [1479.98, 0.68], [1760, 0.84]];
    for (const [f, dt] of bells) vBell(v, { t: dt, f, vol: 0.055, dur: 1.8, pan: (v.rnd() * 2 - 1) * 0.3 });
    vNoise(v, { attack: 0.4, hold: 0.3, release: 1.8, vol: 0.04, ftype: 'highpass', f0: 5200, q: 0.5 });
  },
  pickup(v, o, p) {
    vBell(v, { f: 880 * p, vol: 0.065, dur: 0.4, pan: 0.12 });
    vBell(v, { t: 0.08, f: 1174.66 * p, vol: 0.075, dur: 0.55, pan: -0.12 });
    vTone(v, { t: 0.08, f0: 2349.3, dur: 0.4, vol: 0.018, attack: 0.01, release: 0.35 });
    vTone(v, { f0: 170, f1: 110, dur: 0.1, vol: 0.04, attack: 0.004, release: 0.085 });
    vNoise(v, { dur: 0.16, vol: 0.018, attack: 0.05, release: 0.1, ftype: 'highpass', f0: 5000, q: 0.6 });
  },
  alarm(v) {
    for (let k = 0; k < 2; k++) {
      const base = k * 0.62;
      for (const [dt, f, dur] of [[0, 415, 0.22], [0.24, 554.37, 0.24]]) {
        vTone(v, { t: base + dt, type: 'sawtooth', f0: f, f1: f * 1.004, vol: 0.09, attack: 0.02, hold: dur * 0.55, release: dur * 0.35, filter: { type: 'bandpass', f0: 900, f1: 1100, q: 1.6 }, pan: -0.1 });
        vTone(v, { t: base + dt, type: 'square', f0: f * 0.5, vol: 0.035, attack: 0.025, hold: dur * 0.5, release: dur * 0.35, filter: { type: 'lowpass', f0: 800, q: 0.8 }, pan: 0.1 });
      }
    }
    vTone(v, { f0: 60, dur: 1.2, vol: 0.05, attack: 0.1, release: 0.9 });
  },
  waveStart(v) {
    vNoise(v, { attack: 0.45, hold: 0.05, release: 0.15, vol: 0.14, ftype: 'bandpass', f0: 250, f1: 2400, q: 1.4 });
    vTone(v, { t: 0.5, f0: 88, f1: 34, dur: 1.1, vol: 0.4, attack: 0.005, hold: 0.02, release: 1.0 });
    vNoise(v, { t: 0.5, dur: 0.8, vol: 0.18, ftype: 'lowpass', f0: 800, f1: 90, q: 0.7, attack: 0.004, release: 0.75 });
    for (const f of [73.42, 110]) vTone(v, { t: 0.5, type: 'sawtooth', f0: f, dur: 1.3, vol: 0.12, attack: 0.01, hold: 0.2, release: 1.05, filter: { type: 'lowpass', f0: 1000, f1: 300, q: 1.4 } });
    vBell(v, { t: 0.5, f: 73.42, vol: 0.16, dur: 2.0 });
  },
};

/** gate: minimum gap between triggers (s), priority (0–3), reverb send, random pitch spread */
const SFX_DEFS = {
  uiHover: { gap: 0.025, prio: 1, rev: 0.15, rp: 0.015 },
  uiClick: { gap: 0.03, prio: 1, rev: 0.2, rp: 0.015 },
  uiBack: { gap: 0.03, prio: 1, rev: 0.2, rp: 0.015 },
  uiOpen: { gap: 0.08, prio: 1, rev: 0.3, rp: 0.015 },
  introRise: { gap: 0.5, prio: 3, rev: 0.32, rp: 0 },
  rifleFire: { gap: 0.04, prio: 3, rev: 0.13, rp: 0.02 },
  rifleTail: { gap: 0.045, prio: 2, rev: 0.48, rp: 0.08 },
  dryFire: { gap: 0.12, prio: 1, rev: 0.1, rp: 0.02 },
  reloadStart: { gap: 0.1, prio: 2, rev: 0.16, rp: 0.02 },
  reloadEnd: { gap: 0.1, prio: 2, rev: 0.24, rp: 0.02 },
  aimIn: { gap: 0.08, prio: 1, rev: 0.1, rp: 0.02 },
  aimOut: { gap: 0.08, prio: 1, rev: 0.1, rp: 0.02 },
  hit: { gap: 0.028, prio: 2, rev: 0.14, rp: 0.03 },
  headshot: { gap: 0.03, prio: 2, rev: 0.22, rp: 0.03 },
  kill: { gap: 0.03, prio: 2, rev: 0.26, rp: 0.02 },
  playerHurt: { gap: 0.12, prio: 3, rev: 0.18, rp: 0.02 },
  playerDeath: { gap: 0.5, prio: 3, rev: 0.42, rp: 0 },
  footstep: { gap: 0.07, prio: 1, rev: 0.1, rp: 0.02 },
  jump: { gap: 0.1, prio: 1, rev: 0.12, rp: 0.02 },
  land: { gap: 0.09, prio: 2, rev: 0.16, rp: 0.03 },
  ability: { gap: 0.25, prio: 3, rev: 0.42, rp: 0 },
  abilityReady: { gap: 0.2, prio: 2, rev: 0.38, rp: 0.01 },
  anchorStart: { gap: 0.3, prio: 3, rev: 0.4, rp: 0 },
  anchorSynced: { gap: 0.25, prio: 3, rev: 0.55, rp: 0 },
  waveClear: { gap: 0.3, prio: 3, rev: 0.5, rp: 0 },
  portalOpen: { gap: 0.3, prio: 3, rev: 0.5, rp: 0 },
  enemyGrowl: { gap: 0.22, prio: 1, rev: 0.28, rp: 0.06 },
  enemySwing: { gap: 0.06, prio: 1, rev: 0.14, rp: 0.04 },
  enemyHit: { gap: 0.026, prio: 2, rev: 0.14, rp: 0.03 },
  enemyDeath: { gap: 0.045, prio: 2, rev: 0.28, rp: 0.03 },
  wardenCast: { gap: 0.12, prio: 2, rev: 0.42, rp: 0.02 },
  wardenOrbHit: { gap: 0.04, prio: 2, rev: 0.26, rp: 0.04 },
  bossRoar: { gap: 0.35, prio: 3, rev: 0.62, rp: 0 },
  bossHit: { gap: 0.03, prio: 2, rev: 0.16, rp: 0.03 },
  bossPhase: { gap: 0.4, prio: 3, rev: 0.55, rp: 0 },
  bossDeath: { gap: 0.8, prio: 3, rev: 0.62, rp: 0 },
  victory: { gap: 0.5, prio: 3, rev: 0.56, rp: 0 },
  pickup: { gap: 0.08, prio: 2, rev: 0.32, rp: 0.02 },
  alarm: { gap: 0.35, prio: 2, rev: 0.36, rp: 0 },
  waveStart: { gap: 0.4, prio: 3, rev: 0.45, rp: 0 },
};
const SFX_ALIASES = { phasePulse: 'ability', enemyAlert: 'enemyGrowl' };

/** measured loudness trims (relative gain on each voice), tuned against analyser peaks */
const SFX_GAIN = {
  uiOpen: 1.15, introRise: 0.78, rifleFire: 0.68, rifleTail: 2.2, dryFire: 0.9,
  reloadStart: 1.1, aimIn: 1.6, aimOut: 1.7, kill: 0.86, playerHurt: 0.95,
  playerDeath: 0.88, footstep: 1.5, jump: 1.35, ability: 0.64, abilityReady: 1.5,
  anchorSynced: 0.88, waveClear: 1.35, portalOpen: 1.05, enemyGrowl: 1.05,
  enemySwing: 2.6, enemyDeath: 1.05, wardenOrbHit: 0.85, bossRoar: 0.72,
  bossPhase: 0.68, bossDeath: 0.78, victory: 1.35, pickup: 1.5, alarm: 2.3, waveStart: 0.82,
};
for (const k of Object.keys(SFX_GAIN)) if (SFX_DEFS[k]) SFX_DEFS[k].gain = SFX_GAIN[k];

/* ========================================================================== */
/*  REALTIME — createAudioEngine()                                             */
/* ========================================================================== */

const RENDER_SR = 32000;
const ENTER_FADE = { title: 2.0, intro: 0.8, explore: 2.0, combat: 0.32, boss: 0.3, victory: 2.2, death: 0.8, paused: 0.4 };
const DEFAULT_CUE_ORDER = ['title', 'intro', 'explore', 'combat', 'boss', 'victory', 'death', 'paused'];

export function createAudioEngine() {
  const S = {
    initialized: false, disposed: false, ctx: null,
    volume: 0.8, intensity: 0.35, paused: false, targetMusic: 'title', playingCue: null,
    cueBuffers: Object.create(null), cueStats: Object.create(null), cueStatus: Object.create(null),
    cueRenderPromises: Object.create(null), renderQueue: [], renderBusy: false, activeRenderJobs: 0, renderToken: 0, renderMsTotal: 0,
    currentHandle: null, handles: new Set(), boot: null,
    timers: new Set(), unlockListeners: null,
    masterIn: null, glue: null, limiter: null, softClip: null, masterOut: null, masterAnalyser: null,
    musicIn: null, musicMuffle: null, musicLevel: null, musicAnalyser: null,
    sfxIn: null, sfxAnalyser: null, sfxRevIn: null, sfxRevOut: null, sfxConvolver: null,
    noiseBuf: null, analBufs: new Map(),
    errors: [],
    sfx: { active: 0, played: 0, dropped: 0, cleaned: 0, unknown: [], last: new Map(), cleanups: new Set() },
  };

  /* ---------------------------------------------------------------------- */
  /*  graph                                                                  */
  /* ---------------------------------------------------------------------- */
  function buildGraph() {
    const ctx = S.ctx;
    S.masterIn = ctx.createGain(); S.masterIn.gain.value = 1.45; // +3.2 dB pre-master trim (limiter + soft clip protect peaks)
    S.glue = ctx.createDynamicsCompressor();
    S.glue.threshold.value = -15; S.glue.knee.value = 14; S.glue.ratio.value = 2.4;
    S.glue.attack.value = 0.012; S.glue.release.value = 0.26;
    S.limiter = ctx.createDynamicsCompressor();
    S.limiter.threshold.value = -2.2; S.limiter.knee.value = 0; S.limiter.ratio.value = 20;
    S.limiter.attack.value = 0.002; S.limiter.release.value = 0.1;
    S.softClip = ctx.createWaveShaper();
    S.softClip.curve = softClipCurve(); S.softClip.oversample = 'none';
    S.masterOut = ctx.createGain(); S.masterOut.gain.value = S.volume;
    S.masterAnalyser = ctx.createAnalyser(); S.masterAnalyser.fftSize = 2048; S.masterAnalyser.smoothingTimeConstant = 0.3;
    S.masterIn.connect(S.glue); S.glue.connect(S.limiter); S.limiter.connect(S.softClip); S.softClip.connect(S.masterOut);
    S.masterOut.connect(S.masterAnalyser); S.masterAnalyser.connect(ctx.destination);

    // music bus: duck → muffle LP → level → analyser → master
    S.musicIn = ctx.createGain(); S.musicIn.gain.value = 1;
    S.musicMuffle = ctx.createBiquadFilter(); S.musicMuffle.type = 'lowpass';
    S.musicMuffle.frequency.value = 20000; S.musicMuffle.Q.value = 0.5;
    S.musicLevel = ctx.createGain(); S.musicLevel.gain.value = 1;
    S.musicAnalyser = ctx.createAnalyser(); S.musicAnalyser.fftSize = 1024; S.musicAnalyser.smoothingTimeConstant = 0.3;
    S.musicIn.connect(S.musicMuffle); S.musicMuffle.connect(S.musicLevel);
    S.musicLevel.connect(S.musicAnalyser); S.musicAnalyser.connect(S.masterIn);

    // sfx bus: dry + generated plate/hall reverb
    S.sfxIn = ctx.createGain(); S.sfxIn.gain.value = 1;
    S.sfxAnalyser = ctx.createAnalyser(); S.sfxAnalyser.fftSize = 1024; S.sfxAnalyser.smoothingTimeConstant = 0.3;
    S.sfxIn.connect(S.sfxAnalyser); S.sfxAnalyser.connect(S.masterIn);
    S.sfxRevIn = ctx.createGain(); S.sfxRevIn.gain.value = 1;
    S.sfxConvolver = ctx.createConvolver();
    S.sfxConvolver.normalize = true;
    S.sfxConvolver.buffer = makeReverbIR(ctx, { seconds: 2.6, decay: 2.3, bright: 0.5, preDelay: 0.01, seed: 733 });
    S.sfxRevOut = ctx.createGain(); S.sfxRevOut.gain.value = 0.85;
    S.sfxRevIn.connect(S.sfxConvolver); S.sfxConvolver.connect(S.sfxRevOut); S.sfxRevOut.connect(S.sfxIn);

    S.noiseBuf = makeNoiseBuffer(ctx, 2.5, 4242);
  }

  /* ---------------------------------------------------------------------- */
  /*  boot bed — tiny live D-minor pad while offline cues render             */
  /* ---------------------------------------------------------------------- */
  function startBootBed() {
    if (S.boot || !S.ctx) return;
    const ctx = S.ctx;
    const gain = ctx.createGain(); gain.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320; lp.Q.value = 0.7;
    lp.connect(gain); gain.connect(S.musicIn);
    const oscs = [];
    for (const [f, type, g] of [[nf('D1'), 'sine', 0.22], [nf('D2'), 'triangle', 0.1], [nf('A2'), 'sawtooth', 0.042], [nf('D3'), 'sawtooth', 0.03]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
      const og = ctx.createGain(); og.gain.value = g;
      o.connect(og); og.connect(lp); o.start();
      oscs.push(o);
    }
    const ns = ctx.createBufferSource(); ns.buffer = S.noiseBuf; ns.loop = true;
    const nf1 = ctx.createBiquadFilter(); nf1.type = 'bandpass'; nf1.frequency.value = 460; nf1.Q.value = 0.8;
    const ng = ctx.createGain(); ng.gain.value = 0.05;
    ns.connect(nf1); nf1.connect(ng); ng.connect(gain); ns.start();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.52, now + 2.2);
    S.boot = { gain, lp, oscs, ns };
  }
  function stopBootBed(fade = 1.4) {
    const b = S.boot;
    if (!b) return;
    S.boot = null;
    const ctx = S.ctx;
    try {
      const now = ctx.currentTime;
      const g = b.gain.gain;
      if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now);
      g.linearRampToValueAtTime(0, now + fade);
      const ms = Math.max(40, (fade + 0.25) * 1000);
      const id = setTimeout(() => {
        S.timers.delete(id);
        try { for (const o of b.oscs) o.stop(); } catch (_) {}
        try { b.ns.stop(); } catch (_) {}
        try { b.gain.disconnect(); b.lp.disconnect(); } catch (_) {}
      }, ms);
      S.timers.add(id);
    } catch (_) {
      try { for (const o of b.oscs) o.stop(); b.ns.stop(); b.gain.disconnect(); } catch (_) {}
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  music cue playback & transitions                                       */
  /* ---------------------------------------------------------------------- */
  function layerGain(stem, intensity) {
    if (stem.iMin === stem.iMax) return stem.iMin;
    const t = clamp((intensity - stem.i0) / Math.max(1e-6, stem.i1 - stem.i0), 0, 1);
    const e = t * t * (3 - 2 * t);
    return stem.iMin + (stem.iMax - stem.iMin) * e;
  }

  function startCueHandle(name, fadeIn) {
    if (!S.ctx || !S.cueBuffers[name]) return null;
    const ctx = S.ctx;
    const def = CUE_DEFS[name];
    const now = ctx.currentTime;
    const t0 = now + 0.03;
    const h = { cue: name, stems: [], group: ctx.createGain(), stopped: false, timer: null, t0 };
    h.group.gain.setValueAtTime(0, now);
    h.group.connect(S.musicIn);
    for (const stem of def.stems) {
      const buf = S.cueBuffers[name][stem.id];
      if (!buf) continue;
      const g = ctx.createGain();
      g.gain.value = stem.weight * layerGain(stem, S.intensity);
      g.connect(h.group);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true; src.loopStart = 0; src.loopEnd = buf.duration;
      src.connect(g);
      try { src.start(t0); } catch (_) { /* ignore */ }
      h.stems.push({ id: stem.id, def: stem, gain: g, src });
    }
    h.group.gain.linearRampToValueAtTime(1, t0 + Math.max(0.03, fadeIn));
    S.handles.add(h);
    S.currentHandle = h;
    S.playingCue = name;
    return h;
  }

  function stopHandle(h, fade) {
    if (!h || h.stopped) return;
    h.stopped = true;
    const ctx = S.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      const g = h.group.gain;
      if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now);
      else { g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); }
      g.linearRampToValueAtTime(0, now + fade);
    } catch (_) {}
    const stopFn = () => {
      for (const st of h.stems) { try { st.src.stop(); } catch (_) {} try { st.src.disconnect(); st.gain.disconnect(); } catch (_) {} }
      try { h.group.disconnect(); } catch (_) {}
      S.handles.delete(h);
    };
    const id = setTimeout(() => { S.timers.delete(id); stopFn(); }, Math.max(30, (fade + 0.12) * 1000));
    S.timers.add(id);
    h.timer = id;
  }

  function changeToCue(name) {
    if (!S.ctx || !S.initialized || S.disposed) return false;
    if (!S.cueBuffers[name]) return false;
    if (S.playingCue === name && S.currentHandle && !S.currentHandle.stopped) return true;
    const inT = ENTER_FADE[name] ?? 1.2;
    const prevHandles = Array.from(S.handles);
    const h = startCueHandle(name, inT);
    if (!h) return false;
    const outT = Math.max(0.35, Math.min(inT, 1.4));
    for (const old of prevHandles) stopHandle(old, outT);
    S.playingCue = name;
    stopBootBed(Math.min(2.6, Math.max(0.5, inT + 0.3)));
    return true;
  }

  function setMusic(state) {
    if (typeof state !== 'string') return;
    const name = state.trim().toLowerCase();
    if (!MUSIC_STATES.includes(name)) return;
    S.targetMusic = name;
    if (!S.initialized || S.disposed) return;
    if (S.playingCue === name && S.currentHandle && !S.currentHandle.stopped) return;
    if (S.cueBuffers[name]) {
      changeToCue(name);
      return;
    }
    prioritizeCue(name);
  }

  function setIntensity(value) {
    const v = Number(value);
    if (!Number.isFinite(v)) return;
    S.intensity = clamp(v, 0, 1);
    const h = S.currentHandle;
    if (!h || !S.ctx || h.stopped) return;
    const now = S.ctx.currentTime;
    for (const st of h.stems) {
      const target = st.def.weight * layerGain(st.def, S.intensity);
      try { st.gain.gain.setTargetAtTime(target, now, 0.22); } catch (_) { st.gain.gain.value = target; }
    }
  }

  function rampParam(param, value, now, tau) {
    try {
      if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
      else { const v = param.value; param.cancelScheduledValues(now); param.setValueAtTime(v, now); }
      param.setTargetAtTime(value, now, tau);
    } catch (_) {
      try { param.value = value; } catch (__) {}
    }
  }
  function applyPausedSound() {
    if (!S.ctx || !S.musicMuffle) return;
    const now = S.ctx.currentTime;
    rampParam(S.musicMuffle.frequency, S.paused ? 360 : 20000, now, S.paused ? 0.06 : 0.2);
    rampParam(S.musicLevel.gain, S.paused ? 0.56 : 1, now, S.paused ? 0.12 : 0.25);
  }
  function setPaused(value) {
    const p = !!value;
    if (S.paused === p) return;
    S.paused = p;
    if (S.initialized && !S.disposed) applyPausedSound();
  }

  function setVolume(value) {
    const v = Number(value);
    if (!Number.isFinite(v)) return;
    S.volume = clamp(v, 0, 1);
    if (S.ctx && S.masterOut) {
      try { S.masterOut.gain.setTargetAtTime(S.volume, S.ctx.currentTime, 0.03); } catch (_) { S.masterOut.gain.value = S.volume; }
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  offline cue render queue                                               */
  /* ---------------------------------------------------------------------- */
  function prioritizeCue(name) {
    if (!S.initialized || S.disposed || !CUE_DEFS[name]) return;
    if (S.cueBuffers[name] || S.cueRenderPromises[name]) return;
    const idx = S.renderQueue.indexOf(name);
    if (idx >= 0) S.renderQueue.splice(idx, 1);
    S.renderQueue.unshift(name);
    pumpQueue();
  }

  function renderConcurrency() {
    // Opening: title + intro render together (intro is needed within seconds of the
    // first gesture). Then one cue at a time so the next-needed cue (explore → combat
    // → boss) gets the whole CPU and becomes ready as early as possible. Once the
    // gameplay trio is ready, victory/death/paused may render in parallel.
    if (!S.cueBuffers.title || !S.cueBuffers.intro) return 2;
    if (!S.cueBuffers.explore || !S.cueBuffers.combat || !S.cueBuffers.boss) return 1;
    return 2;
  }

  function pumpQueue() {
    if (!S.initialized || S.disposed) return;
    while (S.activeRenderJobs < renderConcurrency() && S.renderQueue.length) {
      const name = S.renderQueue.shift();
      if (S.cueBuffers[name] || S.cueRenderPromises[name]) continue;
      beginCueRender(name);
    }
  }

  function beginCueRender(name) {
    if (S.disposed || S.cueBuffers[name] || S.cueRenderPromises[name]) return;
    S.activeRenderJobs++;
    S.renderBusy = true;
    S.cueStatus[name] = 'rendering';
    const token = S.renderToken;
    const started = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const def = CUE_DEFS[name];
    const ids = def.stems.map((s) => s.id);
    const sr = def.rate || RENDER_SR;
    const job = Promise.all(ids.map((id) => renderCueStemOffline(name, id, sr)))
      .then((results) => {
        if (token !== S.renderToken || S.disposed) return;
        const set = Object.create(null);
        const stats = [];
        results.forEach((r, i) => { set[ids[i]] = r.buffer; stats.push(r.stats); });
        S.cueBuffers[name] = set;
        S.cueStats[name] = stats;
        S.cueStatus[name] = 'ready';
        S.renderMsTotal += (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;
        if (S.targetMusic === name && S.playingCue !== name) {
          if (S.cueBuffers[name]) changeToCue(name);
        }
      })
      .catch((err) => {
        if (token !== S.renderToken) return;
        S.cueStatus[name] = 'error';
        S.cueRenderPromises[name] = null;
        if (S.errors.length < 30) S.errors.push('render ' + name + ': ' + String((err && err.message) || err));
      })
      .finally(() => {
        S.activeRenderJobs = Math.max(0, S.activeRenderJobs - 1);
        S.renderBusy = S.activeRenderJobs > 0;
        if (token !== S.renderToken || S.disposed) return;
        S.cueRenderPromises[name] = null;
        const id = setTimeout(() => { S.timers.delete(id); pumpQueue(); }, 25);
        S.timers.add(id);
      });
    S.cueRenderPromises[name] = job;
  }

  function queueAll() {
    const first = MUSIC_STATES.includes(S.targetMusic) ? S.targetMusic : 'title';
    const order = [first, ...DEFAULT_CUE_ORDER.filter((c) => c !== first)];
    for (const c of order) {
      if (!S.cueBuffers[c] && !S.cueRenderPromises[c] && !S.renderQueue.includes(c)) S.renderQueue.push(c);
    }
    pumpQueue();
  }

  /* ---------------------------------------------------------------------- */
  /*  SFX dispatch                                                           */
  /* ---------------------------------------------------------------------- */
  function makeSfxVoice(def, opts) {
    const ctx = S.ctx;
    const out = ctx.createGain();
    const userVol = Number(opts.volume);
    out.gain.value = (def.gain == null ? 1 : def.gain) * (Number.isFinite(userVol) ? clamp(userVol, 0, 2) : 1);
    const nodes = [out];
    const pan = clamp(Number(opts.pan) || 0, -1, 1);
    if (pan) {
      const p = ctx.createStereoPanner(); p.pan.value = pan;
      out.connect(p); p.connect(S.sfxIn); nodes.push(p);
    } else out.connect(S.sfxIn);
    if (def.rev > 0) {
      const sg = ctx.createGain(); sg.gain.value = def.rev;
      out.connect(sg); sg.connect(S.sfxRevIn); nodes.push(sg);
    }
    return { ctx, t: ctx.currentTime + 0.004, nodes, out, end: ctx.currentTime + 0.15, noise: S.noiseBuf, rnd: Math.random };
  }

  function cleanupVoice(v) {
    for (let i = v.nodes.length - 1; i >= 0; i--) {
      try { v.nodes[i].disconnect(); } catch (_) {}
    }
    S.sfx.active = Math.max(0, S.sfx.active - 1);
    S.sfx.cleaned++;
  }

  function sfx(name, options) {
    if (!S.initialized || S.disposed || !S.ctx) return false;
    if (typeof name !== 'string') return false;
    const key = SFX_ALIASES[name] || name;
    const def = SFX_DEFS[key];
    if (!def || !SFX_BUILDERS[key]) {
      if (S.sfx.unknown.length < 40 && !S.sfx.unknown.includes(name)) S.sfx.unknown.push(name);
      return false;
    }
    const opts = (options && typeof options === 'object') ? options : {};
    const ctx = S.ctx;
    const now = ctx.currentTime;
    const last = S.sfx.last.get(key);
    if (last != null && now - last < def.gap && !opts.force) { S.sfx.dropped++; return false; }
    if (S.sfx.active >= 40) { S.sfx.dropped++; return false; }
    if (S.sfx.active >= 26 && def.prio < 2) { S.sfx.dropped++; return false; }
    if (ctx.state === 'suspended') resumeContext();
    S.sfx.last.set(key, now);
    const pBase = Number(opts.pitch);
    const pitch = clamp((Number.isFinite(pBase) && pBase > 0 ? pBase : 1) * (1 + (Math.random() * 2 - 1) * (def.rp || 0)), 0.5, 2);
    let v;
    try {
      v = makeSfxVoice(def, opts);
      SFX_BUILDERS[key](v, opts, pitch);
    } catch (err) {
      if (v) cleanupVoice(v);
      if (S.errors.length < 30) S.errors.push('sfx ' + key + ': ' + String((err && err.message) || err));
      return false;
    }
    S.sfx.active++;
    S.sfx.played++;
    // scheduled cleanup so short-lived nodes never accumulate
    let done = false;
    const clean = () => {
      if (done) return; done = true;
      S.sfx.cleanups.delete(clean);
      cleanupVoice(v);
    };
    S.sfx.cleanups.add(clean);
    const ms = Math.max(35, (v.end - ctx.currentTime + 0.22) * 1000);
    const id = setTimeout(() => { S.timers.delete(id); clean(); }, ms);
    S.timers.add(id);
    return true;
  }

  /* ---------------------------------------------------------------------- */
  /*  init / unlock / dispose                                                */
  /* ---------------------------------------------------------------------- */
  function resumeContext() {
    if (!S.ctx) return;
    try {
      if (S.ctx.state === 'suspended') {
        const p = S.ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
      if (S.ctx.state === 'running') removeUnlockListeners();
    } catch (_) {}
  }

  function onUnlockGesture() { resumeContext(); }
  function addUnlockListeners() {
    if (typeof window === 'undefined' || S.unlockListeners) return;
    S.unlockListeners = { pointerdown: onUnlockGesture, keydown: onUnlockGesture, touchstart: onUnlockGesture };
    try {
      window.addEventListener('pointerdown', S.unlockListeners.pointerdown, { capture: true, passive: true });
      window.addEventListener('keydown', S.unlockListeners.keydown, { capture: true, passive: true });
      window.addEventListener('touchstart', S.unlockListeners.touchstart, { capture: true, passive: true });
    } catch (_) {}
  }
  function removeUnlockListeners() {
    if (typeof window === 'undefined' || !S.unlockListeners) return;
    try {
      window.removeEventListener('pointerdown', S.unlockListeners.pointerdown, { capture: true });
      window.removeEventListener('keydown', S.unlockListeners.keydown, { capture: true });
      window.removeEventListener('touchstart', S.unlockListeners.touchstart, { capture: true });
    } catch (_) {}
    S.unlockListeners = null;
  }

  function init() {
    if (S.initialized && S.ctx) { resumeContext(); return true; }
    if (typeof window === 'undefined') return false;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      S.disposed = false;
      S.ctx = new AC({ latencyHint: 'interactive' });
    } catch (_) {
      try { S.ctx = new AC(); } catch (err) {
        S.errors.push('AudioContext: ' + String((err && err.message) || err));
        return false;
      }
    }
    try {
      if (S.ctx.state === 'suspended') { const p = S.ctx.resume(); if (p && p.catch) p.catch(() => {}); }
    } catch (_) {}
    try {
      buildGraph();
    } catch (err) {
      S.errors.push('graph: ' + String((err && err.message) || err));
      return false;
    }
    S.initialized = true;
    S.cueBuffers = Object.create(null); S.cueStats = Object.create(null); S.cueStatus = Object.create(null);
    S.cueRenderPromises = Object.create(null); S.renderQueue = []; S.renderBusy = false; S.activeRenderJobs = 0;
    S.playingCue = null; S.currentHandle = null; S.handles = new Set();
    S.renderToken++;
    S.sfx.last = new Map();
    addUnlockListeners();
    if (S.paused) applyPausedSound();
    startBootBed();
    queueAll();
    return true;
  }

  function unlock() {
    if (!S.initialized || S.disposed) return;
    resumeContext();
  }

  function dispose() {
    if (S.disposed) return;
    S.disposed = true;
    S.renderToken++;
    S.initialized = false;
    removeUnlockListeners();
    try { for (const id of Array.from(S.timers)) clearTimeout(id); } catch (_) {}
    S.timers.clear();
    for (const h of Array.from(S.handles)) {
      for (const st of h.stems) { try { st.src.stop(); } catch (_) {} try { st.src.disconnect(); st.gain.disconnect(); } catch (_) {} }
      try { h.group.disconnect(); } catch (_) {}
    }
    S.handles.clear(); S.currentHandle = null; S.playingCue = null;
    const boot = S.boot; S.boot = null;
    if (boot) { try { for (const o of boot.oscs) o.stop(); boot.ns.stop(); boot.gain.disconnect(); boot.lp.disconnect(); } catch (_) {} }
    for (const clean of Array.from(S.sfx.cleanups)) { try { clean(); } catch (_) {} }
    S.sfx.cleanups.clear();
    if (S.ctx) {
      try {
        const c = S.ctx;
        if (S.masterOut) S.masterOut.gain.value = 0;
        for (const n of [S.masterIn, S.musicIn, S.sfxIn, S.musicAnalyser, S.sfxAnalyser, S.masterAnalyser, S.softClip]) { try { n && n.disconnect(); } catch (_) {} }
        c.close().catch(() => {});
      } catch (_) {}
    }
    S.ctx = null;
    S.masterIn = S.glue = S.limiter = S.softClip = S.masterOut = S.masterAnalyser = null;
    S.musicIn = S.musicMuffle = S.musicLevel = S.musicAnalyser = null;
    S.sfxIn = S.sfxAnalyser = S.sfxRevIn = S.sfxRevOut = S.sfxConvolver = null;
    S.noiseBuf = null;
    S.cueBuffers = Object.create(null); S.cueStats = Object.create(null); S.cueStatus = Object.create(null);
    S.cueRenderPromises = Object.create(null); S.renderQueue = []; S.renderBusy = false; S.activeRenderJobs = 0;
    S.sfx.active = 0; S.sfx.last = new Map(); S.analBufs.clear();
  }

  /* ---------------------------------------------------------------------- */
  /*  telemetry                                                              */
  /* ---------------------------------------------------------------------- */
  function readAnalyser(an) {
    if (!an) return { rms: 0, peak: 0 };
    let arr = S.analBufs.get(an);
    if (!arr || arr.length !== an.fftSize) { arr = new Float32Array(an.fftSize); S.analBufs.set(an, arr); }
    try { an.getFloatTimeDomainData(arr); } catch (_) { return { rms: 0, peak: 0 }; }
    let sum = 0, peak = 0;
    for (let i = 0; i < arr.length; i++) { const x = arr[i]; sum += x * x; const a = Math.abs(x); if (a > peak) peak = a; }
    return { rms: +Math.sqrt(sum / arr.length).toFixed(5), peak: +peak.toFixed(4) };
  }

  function getState() {
    const activeStems = S.currentHandle && !S.currentHandle.stopped
      ? S.currentHandle.stems.map((st) => ({ id: st.id, gain: +Number(st.gain.gain.value).toFixed(3) }))
      : [];
    return {
      initialized: S.initialized,
      disposed: S.disposed,
      contextState: S.ctx ? S.ctx.state : 'none',
      sampleRate: S.ctx ? S.ctx.sampleRate : 0,
      renderSampleRate: RENDER_SR,
      music: S.targetMusic,
      playingCue: S.playingCue,
      intensity: +S.intensity.toFixed(3),
      paused: S.paused,
      volume: S.volume,
      cueStatus: { ...S.cueStatus },
      renderQueue: S.renderQueue.slice(),
      rendering: S.renderBusy,
      renderMsTotal: Math.round(S.renderMsTotal),
      cues: Object.fromEntries(Object.entries(S.cueStats).map(([k, v]) => [k, v.map((s) => ({ stem: s.stem, rms: s.rms, peak: s.peak, buildMs: s.buildMs, renderMs: s.renderMs }))])),
      stems: activeStems,
      handles: S.handles.size,
      bootBed: !!S.boot,
      activeSfxVoices: S.sfx.active,
      sfxPlayed: S.sfx.played,
      sfxDropped: S.sfx.dropped,
      sfxCleaned: S.sfx.cleaned,
      unknownSfx: S.sfx.unknown.slice(),
      levels: {
        master: readAnalyser(S.masterAnalyser),
        music: readAnalyser(S.musicAnalyser),
        sfx: readAnalyser(S.sfxAnalyser),
      },
      elapsed: S.ctx ? +S.ctx.currentTime.toFixed(2) : 0,
      sfxNames: SFX_NAMES,
      musicStates: MUSIC_STATES,
      errors: S.errors.slice(),
    };
  }

  /* ---------------------------------------------------------------------- */
  /*  QA-only helpers (not part of the game contract)                        */
  /* ---------------------------------------------------------------------- */
  function __qaRenderAll(sampleRate) {
    return Promise.all(MUSIC_STATES.map(async (name) => {
      const def = CUE_DEFS[name];
      const res = [];
      for (const st of def.stems) {
        const r = await renderCueStemOffline(name, st.id, sampleRate || def.rate || RENDER_SR);
        res.push(r.stats);
      }
      return res;
    })).then((arr) => arr.flat());
  }
  function __qaResetRate() { S.sfx.last = new Map(); }

  return { init, unlock, sfx, setMusic, setIntensity, setPaused, setVolume, getState, dispose, __qaRenderAll, __qaResetRate };
}

export default createAudioEngine;

// __NEXT__
