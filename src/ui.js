/**
 * KOMA — 异界：逆位记忆 · UI / HUD controller
 * ─────────────────────────────────────────────────────────────────────────────
 * export function createUI(handlers) → controller (see ARCHITECTURE.md §5.3)
 *
 * Handlers (all optional): onStart, onResume, onRestart, onReturnToTitle,
 *   onIntroFinished, onSound(name), onSettingsChange(settings)
 *
 * Controller methods:
 *   showLoading(label?), showTitle(), showIntro(), skipIntro(), showHUD(), hideHUD(),
 *   updateHUD(state), setObjective(obj), announce(obj), notify(obj), subtitle(obj),
 *   prompt(obj), hitmarker(kind), damage({angle,intensity}), setBoss(obj), waypoint(obj),
 *   compass(deg, waypointBearing?), crosshair({visible,spread,aim}), setVignette(amount),
 *   showPause(), hidePause(), showDeath(stats), showVictory(stats), hideAllOverlays(),
 *   showHint(text, duration?)
 * Additive QA helpers: getSettings(), openControls(), openSettings(), getState(), dispose().
 *
 * Design notes:
 *  · DOM is mounted once from ./ui/template.js; all dynamic text goes through textContent.
 *  · Per-frame calls (updateHUD, waypoint, compass, crosshair, prompt) are cached: only changed
 *    values touch the DOM. No layout reads on hot paths.
 *  · Every public method is safe to call at any time, with any arguments, and never throws to
 *    the caller. Handler calls are isolated so a buggy listener cannot break the UI.
 *  · No console output, no network requests, no alert/confirm.
 */

import '@fontsource-variable/unbounded';
import '@fontsource-variable/manrope';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import './style.css';
import { TEMPLATE } from './ui/template.js';

/* ───────────────────────────── constants ───────────────────────────── */

const SETTINGS_KEY = 'koma-settings';
const DEFAULTS = Object.freeze({ sensitivity: 1, volume: 0.8, quality: 'cinematic' });
const QUALITIES = ['cinematic', 'balanced', 'performance'];
const QUALITY_LABEL = { cinematic: '电影级', balanced: '均衡', performance: '性能' };

const INTRO_MS = 8200;
const INTRO_LINE_AT = [0, 1950, 3800, 5600];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const CARD_NAMES = ['北 · N', '东北 · NE', '东 · E', '东南 · SE', '南 · S', '西南 · SW', '西 · W', '西北 · NW'];

const COMPASS_PPD = 2.6; // pixels per degree on the compass tape
const BOSS_DEFAULT = {
  active: false,
  name: '遗忘之核',
  subtitle: 'THE ERASER · СТИРАТЕЛЬ ПАМЯТИ',
  health: 1,
  phase: 1,
};
const OBJECTIVE_DEFAULT = {
  index: 0,
  total: 3,
  title: '稳定记忆锚点',
  detail: '循着信标，前往第一座记忆锚点。',
  count: null,
  countTotal: null,
};
const defaultHud = () => ({
  health: 100,
  maxHealth: 100,
  ammo: 24,
  magSize: 24,
  reloading: false,
  reloadProgress: 0,
  abilityCooldown: 1,
  abilityReady: undefined,
  time: 0,
  score: 0,
  kills: 0,
  anchorsSynced: 0,
  sprinting: false,
  aiming: false,
});

/* ───────────────────────────── pure helpers ───────────────────────────── */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, fallback = 0) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const pad2 = (n) => String(n).padStart(2, '0');
const norm360 = (d) => ((d % 360) + 360) % 360;
const isObject = (v) => v !== null && typeof v === 'object';

function formatTime(sec) {
  let s = Math.max(0, Math.floor(num(sec, 0)));
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(ss)}` : `${pad2(m)}:${pad2(ss)}`;
}
function formatInt(v, fallback = 0) {
  if (v === null || v === undefined) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return String(Math.max(0, Math.round(n)));
}
function formatAccuracyPct(v) {
  if (v === null || v === undefined) return '0';
  let n = Number(v);
  if (!Number.isFinite(n)) return '0';
  // Lead sends an integer 0..100; tolerate a 0..1 fraction too.
  if (n > 0 && n < 1) n *= 100;
  return String(Math.round(clamp(n, 0, 100)));
}
function formatHealthPct(v) {
  if (v === null || v === undefined) return '0';
  let n = Number(v);
  if (!Number.isFinite(n)) return '0';
  if (n > 0 && n <= 1) n *= 100;
  return String(Math.round(clamp(n, 0, 100)));
}
/** Accepts ms; small values (e.g. 4) are treated as seconds. */
function normDuration(d, fallback) {
  let n = Number(d);
  if (!Number.isFinite(n) || n <= 0) n = fallback;
  if (n > 0 && n < 30) n *= 1000;
  return clamp(n, 350, 30000);
}
const roman = (i) => ROMAN[i] || String(i + 1);

function phaseLabel(phase) {
  if (typeof phase === 'number' && Number.isFinite(phase)) {
    const r = roman(clamp(Math.round(phase) - 1, 0, ROMAN.length - 1));
    return { cn: r, ru: r };
  }
  const s = phase === null || phase === undefined ? 'I' : String(phase).trim();
  if (/^\d+$/.test(s)) {
    const r = roman(clamp(parseInt(s, 10) - 1, 0, ROMAN.length - 1));
    return { cn: r, ru: r };
  }
  return { cn: s || 'I', ru: s || 'I' };
}

/* ───────────────────────────── controller ───────────────────────────── */

export function createUI(handlers) {
  const h = isObject(handlers) ? handlers : {};
  if (typeof document === 'undefined') return makeNoopController();

  let root = document.getElementById('ui-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'ui-root';
    document.body.appendChild(root);
  }
  // Replace any previous instance mounted in this root.
  if (root.__komaUI && typeof root.__komaUI.dispose === 'function') {
    try {
      root.__komaUI.dispose();
    } catch {
      /* ignore */
    }
  }

  root.innerHTML = TEMPLATE;
  const koma = root.querySelector('.koma-ui');
  const byId = (id) => root.querySelector('#' + id);
  const $$ = (sel, ctx = root) => Array.from(ctx.querySelectorAll(sel));

  const lastHandlerError = { value: null };
  const safeCall = (fn, ...args) => {
    if (typeof fn !== 'function') return undefined;
    try {
      return fn(...args);
    } catch (err) {
      lastHandlerError.value = err;
      return undefined;
    }
  };
  const fire = (name, ...args) => safeCall(h[name], ...args);
  const sound = (name) => fire('onSound', name);

  /* ── element refs ─────────────────────────────────────────────────── */
  const E = {
    loading: byId('layer-loading'),
    title: byId('layer-title'),
    intro: byId('layer-intro'),
    hud: byId('hud'),
    pause: byId('layer-pause'),
    death: byId('layer-death'),
    victory: byId('layer-victory'),
    controls: byId('modal-controls'),
    settings: byId('modal-settings'),
    loadingLabel: byId('loading-label'),

    introLines: $$('.intro-line'),
    introCount: byId('intro-count'),
    introProgressFill: byId('intro-progress-fill'),
    skipIntro: byId('btn-skip-intro'),

    compassTape: byId('compass-tape'),
    compassDeg: byId('compass-deg'),
    compassCard: byId('compass-card'),

    boss: byId('boss'),
    bossName: byId('boss-name'),
    bossSub: byId('boss-sub'),
    bossPhase: byId('boss-phase'),
    bossHpFill: byId('boss-hp-fill'),
    bossHpLag: byId('boss-hp-lag'),
    bossHpPct: byId('boss-hp-pct'),

    objective: byId('objective'),
    objIndex: byId('obj-index'),
    objTitle: byId('obj-title'),
    objDetail: byId('obj-detail'),
    anchorPips: byId('anchor-pips'),
    objCount: byId('obj-count'),
    objCountVal: byId('obj-count-val'),

    timeVal: byId('time-val'),
    killsVal: byId('kills-val'),
    scoreVal: byId('score-val'),

    crosshair: byId('crosshair'),
    hitmarker: byId('hitmarker'),

    waypoint: byId('waypoint'),
    wpArrow: byId('wp-arrow'),
    wpLabel: byId('wp-label'),
    wpDist: byId('wp-dist'),

    prompt: byId('prompt'),
    promptKey: byId('prompt-key'),
    promptText: byId('prompt-text'),
    promptProgress: byId('prompt-progress'),
    promptFill: byId('prompt-fill'),

    hint: byId('hint'),
    hintText: byId('hint-text'),

    announce: byId('announce'),
    annKicker: byId('ann-kicker'),
    annTitle: byId('ann-title'),
    annSub: byId('ann-sub'),

    subtitle: byId('subtitle'),
    subSpeaker: byId('sub-speaker'),
    subText: byId('sub-text'),

    feed: byId('feed'),

    vitals: byId('vitals'),
    healthVal: byId('health-val'),
    healthFill: byId('health-fill'),
    healthState: byId('health-state'),

    ability: byId('ability'),
    abilityArc: byId('ability-arc'),
    abilityState: byId('ability-state'),
    abilityFill: byId('ability-fill'),

    weapon: byId('weapon'),
    ammoVal: byId('ammo-val'),
    ammoMax: byId('ammo-max'),
    ammoTicks: byId('ammo-ticks'),
    reloadFill: byId('reload-fill'),

    pauseObjTitle: byId('pause-obj-title'),
    pauseObjDetail: byId('pause-obj-detail'),
    pausePips: byId('pause-pips'),
    pauseTime: byId('pause-time'),
    pauseKills: byId('pause-kills'),
    pauseScore: byId('pause-score'),

    setSensitivity: byId('set-sensitivity'),
    setSensitivityOut: byId('set-sensitivity-out'),
    setVolume: byId('set-volume'),
    setVolumeOut: byId('set-volume-out'),
    qualityBtns: $$('.quality-opt'),

    deathTime: byId('death-time'),
    deathKills: byId('death-kills'),
    deathAccuracy: byId('death-accuracy'),
    deathAnchors: byId('death-anchors'),
    deathHealth: byId('death-health'),
    deathScore: byId('death-score'),

    victoryTime: byId('victory-time'),
    victoryKills: byId('victory-kills'),
    victoryAccuracy: byId('victory-accuracy'),
    victoryHeadshots: byId('victory-headshots'),
    victoryAnchors: byId('victory-anchors'),
    victoryScore: byId('victory-score'),

    vignetteLow: byId('vignette-low'),
    vignetteFlash: byId('vignette-flash'),
    dmgLayer: byId('dmg-layer'),

    srLive: byId('sr-live'),
  };

  const SCREENS = {
    loading: E.loading,
    title: E.title,
    intro: E.intro,
    pause: E.pause,
    death: E.death,
    victory: E.victory,
  };
  const MODALS = { controls: E.controls, settings: E.settings };

  /* ── local state ──────────────────────────────────────────────────── */
  const state = {
    screen: 'loading',
    modal: null,
    modalReturn: null,
    lastFocus: null,
    settings: loadSettings(),
    hud: defaultHud(),
    objective: { ...OBJECTIVE_DEFAULT },
    boss: { ...BOSS_DEFAULT },
    crosshair: { visible: true, spread: 0.3, aim: false, gap: null },
    waypoint: {
      visible: false,
      x: 0,
      y: 0,
      rawX: 0,
      rawY: 0,
      distance: null,
      label: '记忆锚点',
      offscreen: false,
      bearing: null,
    },
    compass: {
      heading: null,
      rounded: null,
      card: null,
      argBearing: null,
      wpShown: null,
    },
    prompt: { visible: false, key: '', text: '', progress: null },
    hintVisible: false,
    lowVignette: 0,
    announceVisible: false,
    subtitleVisible: false,
    intro: { token: 0, done: true, timers: [] },
  };
  const hudCache = {};
  let annTimer = null;
  let subTimer = null;
  let hintTimer = null;
  let hitTimer = null;
  let crossTimer = null;
  let abilityPulseTimer = null;
  let flashAnim = null;
  let flashFallbackTimer = null;
  let feedSeq = 0;
  const dmgNodes = new Set();
  const compassWpEls = [];
  let ammoTickEls = [];
  let mounted = true;

  /* ── tiny DOM utilities ───────────────────────────────────────────── */
  function setText(node, value) {
    if (!node) return;
    const s = value === null || value === undefined ? '' : String(value);
    if (node.__komaText !== s) {
      node.textContent = s;
      node.__komaText = s;
    }
  }
  function setOptionalText(node, value) {
    if (!node) return;
    const has = value !== null && value !== undefined && String(value).length > 0;
    node.hidden = !has;
    if (has) setText(node, value);
  }
  function toggleClass(node, cls, on) {
    if (node) node.classList.toggle(cls, !!on);
  }
  function setAttr(node, name, value) {
    if (!node) return;
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }
  function focusEl(el) {
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      try {
        el.focus();
      } catch {
        /* ignore */
      }
    }
  }
  function blurFocus() {
    const a = document.activeElement;
    if (a && root.contains(a) && typeof a.blur === 'function') {
      try {
        a.blur();
      } catch {
        /* ignore */
      }
    }
  }
  function safeAnimate(el, keyframes, options) {
    if (!el || typeof el.animate !== 'function') return null;
    try {
      return el.animate(keyframes, options);
    } catch {
      return null;
    }
  }

  /* ── settings ─────────────────────────────────────────────────────── */
  function sanitizeSettings(raw) {
    const out = { ...DEFAULTS };
    if (!isObject(raw)) return out;
    const s = Number(raw.sensitivity);
    if (Number.isFinite(s)) out.sensitivity = clamp(s, 0.4, 2.5);
    const v = Number(raw.volume);
    if (Number.isFinite(v)) out.volume = clamp(v, 0, 1);
    if (QUALITIES.includes(raw.quality)) out.quality = raw.quality;
    return out;
  }
  function loadSettings() {
    try {
      const raw = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || 'null');
      return sanitizeSettings(raw);
    } catch {
      return { ...DEFAULTS };
    }
  }
  function persistSettings() {
    try {
      window.localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          sensitivity: state.settings.sensitivity,
          volume: state.settings.volume,
          quality: state.settings.quality,
        })
      );
    } catch {
      /* storage may be unavailable (private mode / file://) */
    }
  }
  const settingsSnapshot = () => ({
    sensitivity: state.settings.sensitivity,
    volume: state.settings.volume,
    quality: state.settings.quality,
  });
  function emitSettings() {
    fire('onSettingsChange', settingsSnapshot());
  }
  function syncSettingsUI() {
    const st = state.settings;
    if (E.setSensitivity) {
      if (Number(E.setSensitivity.value) !== st.sensitivity) E.setSensitivity.value = String(st.sensitivity);
      const pct = ((st.sensitivity - 0.4) / (2.5 - 0.4)) * 100;
      E.setSensitivity.style.setProperty('--pct', `${clamp(pct, 0, 100).toFixed(1)}%`);
      E.setSensitivity.setAttribute('aria-valuetext', `${st.sensitivity.toFixed(2)} 倍灵敏度`);
    }
    setText(E.setSensitivityOut, st.sensitivity.toFixed(2));
    if (E.setVolume) {
      if (Number(E.setVolume.value) !== st.volume) E.setVolume.value = String(st.volume);
      E.setVolume.style.setProperty('--pct', `${(clamp(st.volume, 0, 1) * 100).toFixed(1)}%`);
      E.setVolume.setAttribute('aria-valuetext', `音量 ${Math.round(st.volume * 100)}%`);
    }
    setText(E.setVolumeOut, `${Math.round(st.volume * 100)}%`);
    for (const btn of E.qualityBtns) {
      const on = btn.dataset.quality === st.quality;
      toggleClass(btn, 'is-selected', on);
      setAttr(btn, 'aria-checked', on ? 'true' : 'false');
    }
  }
  function updateSensitivityFromInput() {
    const next = sanitizeSettings({ ...state.settings, sensitivity: Number(E.setSensitivity.value) });
    if (next.sensitivity !== state.settings.sensitivity) {
      state.settings.sensitivity = next.sensitivity;
      persistSettings();
      syncSettingsUI();
      emitSettings();
    }
    sliderSound();
  }
  function updateVolumeFromInput() {
    const next = sanitizeSettings({ ...state.settings, volume: Number(E.setVolume.value) });
    if (next.volume !== state.settings.volume) {
      state.settings.volume = next.volume;
      persistSettings();
      syncSettingsUI();
      emitSettings();
    }
    sliderSound();
  }
  let lastSliderSound = 0;
  function sliderSound() {
    const now = performance.now();
    if (now - lastSliderSound < 70) return;
    lastSliderSound = now;
    sound('slider');
  }
  function selectQuality(q) {
    if (!QUALITIES.includes(q)) return;
    sound('click');
    if (state.settings.quality === q) return;
    state.settings.quality = q;
    persistSettings();
    syncSettingsUI();
    emitSettings();
  }
  function resetSettings() {
    state.settings = { ...DEFAULTS };
    persistSettings();
    syncSettingsUI();
    emitSettings();
    sound('click');
  }
  function getSettings() {
    return settingsSnapshot();
  }

  /* ── layer / focus bookkeeping ────────────────────────────────────── */
  function syncLayers() {
    const modalOpen = !!state.modal;
    for (const [name, node] of Object.entries(SCREENS)) {
      if (!node) continue;
      const on = name === state.screen;
      node.classList.toggle('is-active', on);
      const inert = !on || (modalOpen && (name === 'title' || name === 'pause'));
      node.toggleAttribute('inert', inert);
      setAttr(node, 'aria-hidden', on ? 'false' : 'true');
    }
    if (E.hud) {
      const showHud = state.screen === 'hud' || state.screen === 'pause';
      E.hud.classList.toggle('is-visible', showHud);
      E.hud.classList.toggle('is-paused', state.screen === 'pause');
      setAttr(E.hud, 'aria-hidden', showHud ? 'false' : 'true');
      E.hud.toggleAttribute('inert', !showHud || modalOpen);
    }
    for (const [kind, node] of Object.entries(MODALS)) {
      if (!node) continue;
      const on = state.modal === kind;
      node.classList.toggle('is-active', on);
      node.toggleAttribute('inert', !on);
      setAttr(node, 'aria-hidden', on ? 'false' : 'true');
    }
    root.dataset.screen = state.screen;
    root.dataset.modal = state.modal || '';
  }
  function setScreen(next) {
    state.screen = next;
    syncLayers();
  }
  function activeFocusScope() {
    if (state.modal) return MODALS[state.modal] || null;
    if (state.screen === 'pause' || state.screen === 'death' || state.screen === 'victory') {
      return SCREENS[state.screen] || null;
    }
    return null;
  }
  function focusScope(scope) {
    if (!scope) return;
    requestAnimationFrame(() => {
      if (!mounted) return;
      if (activeFocusScope() === scope) focusEl(scope);
    });
  }

  /* ── modal handling ───────────────────────────────────────────────── */
  function openModal(kind, trigger) {
    if (kind !== 'controls' && kind !== 'settings') return;
    if (state.screen !== 'title' && state.screen !== 'pause') return;
    if (state.modal === kind) return;
    if (!state.modal) {
      state.modalReturn = state.screen;
      const active = document.activeElement;
      state.lastFocus =
        trigger instanceof HTMLElement
          ? trigger
          : active instanceof HTMLElement && active !== document.body
            ? active
            : null;
    }
    state.modal = kind;
    syncLayers();
    if (kind === 'settings') syncSettingsUI();
    focusScope(MODALS[kind]);
  }
  function closeModal() {
    if (!state.modal) return;
    const returnTo = state.modalReturn || (state.screen === 'pause' ? 'pause' : 'title');
    state.modal = null;
    syncLayers();
    const target =
      state.lastFocus && state.lastFocus.isConnected && !state.lastFocus.closest('[inert]')
        ? state.lastFocus
        : returnTo === 'pause'
          ? SCREENS.pause
          : SCREENS.title;
    state.lastFocus = null;
    focusEl(target);
  }
  function closeModalInstant() {
    state.modal = null;
    state.lastFocus = null;
    // syncLayers() is called by the screen switch immediately after.
  }

  /* ── vignette / damage ────────────────────────────────────────────── */
  function setVignette(amount) {
    const v = clamp(num(amount, 0), 0, 1);
    if (Math.abs(v - state.lowVignette) < 0.004) return;
    state.lowVignette = v;
    if (E.vignetteLow) {
      E.vignetteLow.style.opacity = String(Math.round(v * 100) / 100);
      toggleClass(E.vignetteLow, 'is-critical', v >= 0.5);
    }
  }
  function resetVignetteFlash() {
    if (flashAnim) {
      try {
        flashAnim.cancel();
      } catch {
        /* ignore */
      }
      flashAnim = null;
    }
    if (flashFallbackTimer) {
      clearTimeout(flashFallbackTimer);
      flashFallbackTimer = null;
    }
    if (E.vignetteFlash) E.vignetteFlash.style.opacity = '0';
  }
  function triggerHurtFlash(intensity) {
    const el = E.vignetteFlash;
    if (!el) return;
    const peak = clamp(0.22 + intensity * 0.66, 0, 0.92);
    resetVignetteFlash();
    const anim = safeAnimate(
      el,
      [
        { opacity: 0 },
        { opacity: peak, offset: 0.14 },
        { opacity: 0 },
      ],
      { duration: 720, easing: 'cubic-bezier(.2,.7,.2,1)' }
    );
    if (anim) {
      flashAnim = anim;
      try {
        anim.onfinish = () => {
          if (flashAnim === anim) flashAnim = null;
        };
      } catch {
        /* ignore */
      }
    } else {
      el.style.opacity = String(peak);
      flashFallbackTimer = setTimeout(() => {
        flashFallbackTimer = null;
        if (E.vignetteFlash) E.vignetteFlash.style.opacity = '0';
      }, 180);
    }
  }
  function removeDmgNode(node) {
    if (!node) return;
    if (node.__komaT1) clearTimeout(node.__komaT1);
    if (node.__komaT2) clearTimeout(node.__komaT2);
    if (node.parentNode) node.parentNode.removeChild(node);
    dmgNodes.delete(node);
  }
  function clearDamage() {
    for (const node of Array.from(dmgNodes)) removeDmgNode(node);
    dmgNodes.clear();
    resetVignetteFlash();
  }
  function damage(data) {
    if (!isObject(data)) return;
    let angle = num(data.angle, 0);
    if (Math.abs(angle) > 6.6) angle = (angle * Math.PI) / 180; // tolerate degrees
    const intensity = clamp(num(data.intensity, 0.6), 0, 1);
    if (intensity <= 0.001) return;
    if (!E.dmgLayer) return;

    const dir = document.createElement('div');
    dir.className = 'dmg-dir';
    dir.style.setProperty('--a', `${angle.toFixed(4)}rad`);
    dir.style.setProperty('--i', String(Math.round((0.4 + intensity * 0.6) * 100) / 100));
    dir.style.setProperty('--sw', String((5 + intensity * 3).toFixed(1)));
    dir.innerHTML =
      '<svg viewBox="0 0 260 260" aria-hidden="true">' +
      '<path class="dmg-arc dmg-arc--thin" d="M 40 48 A 118 118 0 0 1 220 48"/>' +
      '<path class="dmg-arc" d="M 77 45 A 100 100 0 0 1 183 45"/>' +
      '</svg>';
    E.dmgLayer.appendChild(dir);
    dmgNodes.add(dir);
    // cap simultaneous indicators
    while (dmgNodes.size > 6) {
      const oldest = dmgNodes.values().next().value;
      removeDmgNode(oldest);
    }
    // force animation start on next frame
    requestAnimationFrame(() => {
      if (mounted && dir.isConnected) dir.classList.add('is-on');
    });
    dir.__komaT1 = setTimeout(() => {
      dir.__komaT1 = null;
      dir.classList.add('is-out');
    }, 540);
    dir.__komaT2 = setTimeout(() => {
      dir.__komaT2 = null;
      removeDmgNode(dir);
    }, 1050);
    triggerHurtFlash(intensity);
  }

  /* ── hitmarker ────────────────────────────────────────────────────── */
  function clearHitmarker() {
    if (hitTimer) clearTimeout(hitTimer);
    if (crossTimer) clearTimeout(crossTimer);
    hitTimer = null;
    crossTimer = null;
    if (E.hitmarker) E.hitmarker.classList.remove('is-on', 'is-hit', 'is-head', 'is-kill', 'is-break');
    if (E.crosshair) E.crosshair.classList.remove('is-hit');
  }
  function hitmarker(kind) {
    const k = kind === 'head' || kind === 'kill' || kind === 'break' ? kind : 'hit';
    if (!E.hitmarker) return;
    if (hitTimer) clearTimeout(hitTimer);
    if (crossTimer) clearTimeout(crossTimer);
    if (E.crosshair) E.crosshair.classList.remove('is-hit');
    const node = E.hitmarker;
    node.classList.remove('is-on', 'is-hit', 'is-head', 'is-kill', 'is-break');
    void node.offsetWidth; // restart CSS animation
    node.classList.add('is-on', `is-${k}`);
    const dur = k === 'kill' || k === 'break' ? 400 : 280;
    hitTimer = setTimeout(() => {
      hitTimer = null;
      node.classList.remove('is-on', 'is-hit', 'is-head', 'is-kill', 'is-break');
    }, dur + 40);
    if (k !== 'hit') {
      const ch = E.crosshair;
      if (ch) {
        ch.classList.add('is-hit');
        crossTimer = setTimeout(() => {
          crossTimer = null;
          ch.classList.remove('is-hit');
        }, 150);
      }
    }
  }

  /* ── announce / subtitle / hint / feed ────────────────────────────── */
  function hideAnnounce() {
    if (annTimer) {
      clearTimeout(annTimer);
      annTimer = null;
    }
    state.announceVisible = false;
    if (E.announce) E.announce.classList.remove('is-visible');
  }
  function announce(data) {
    if (!isObject(data) || (!data.title && !data.subtitle && !data.kicker)) {
      hideAnnounce();
      return;
    }
    const el = E.announce;
    if (!el) return;
    if (annTimer) clearTimeout(annTimer);
    setOptionalText(E.annKicker, data.kicker != null ? String(data.kicker) : '');
    setOptionalText(E.annTitle, data.title != null ? String(data.title) : '');
    setOptionalText(E.annSub, data.subtitle != null ? String(data.subtitle) : '');
    el.classList.remove('is-visible');
    void el.offsetWidth;
    el.classList.add('is-visible');
    state.announceVisible = true;
    const dur = normDuration(data.duration, 3200);
    annTimer = setTimeout(() => {
      annTimer = null;
      state.announceVisible = false;
      el.classList.remove('is-visible');
    }, dur);
    setText(E.srLive, [data.kicker, data.title, data.subtitle].filter(Boolean).join(' — '));
  }

  function hideSubtitle() {
    if (subTimer) {
      clearTimeout(subTimer);
      subTimer = null;
    }
    state.subtitleVisible = false;
    if (E.subtitle) E.subtitle.classList.remove('is-visible');
  }
  function subtitle(data) {
    if (!isObject(data) || !data.text) {
      hideSubtitle();
      return;
    }
    if (!E.subtitle) return;
    if (subTimer) clearTimeout(subTimer);
    const speaker = data.speaker != null ? String(data.speaker) : '';
    setOptionalText(E.subSpeaker, speaker);
    toggleClass(E.subtitle, 'has-no-speaker', !speaker);
    setText(E.subText, String(data.text));
    E.subtitle.classList.remove('is-visible');
    void E.subtitle.offsetWidth;
    E.subtitle.classList.add('is-visible');
    state.subtitleVisible = true;
    const dur = normDuration(data.duration, 3600);
    subTimer = setTimeout(() => {
      subTimer = null;
      state.subtitleVisible = false;
      E.subtitle.classList.remove('is-visible');
    }, dur);
    setText(E.srLive, speaker ? `${speaker}：${data.text}` : String(data.text));
  }

  function hideHint() {
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    state.hintVisible = false;
    if (E.hint) E.hint.classList.remove('is-on');
  }
  function showHint(text, duration) {
    if (text === null || text === undefined || text === '') {
      hideHint();
      return;
    }
    if (!E.hint) return;
    if (hintTimer) clearTimeout(hintTimer);
    setText(E.hintText, String(text));
    E.hint.classList.remove('is-on');
    void E.hint.offsetWidth;
    E.hint.classList.add('is-on');
    state.hintVisible = true;
    const dur = normDuration(duration, 4500);
    hintTimer = setTimeout(() => {
      hintTimer = null;
      state.hintVisible = false;
      E.hint.classList.remove('is-on');
    }, dur);
  }

  function clearFeed() {
    if (!E.feed) return;
    for (const child of Array.from(E.feed.children)) {
      if (child.__komaT1) clearTimeout(child.__komaT1);
      if (child.__komaT2) clearTimeout(child.__komaT2);
    }
    E.feed.replaceChildren();
  }
  function removeFeedItem(node) {
    if (!node) return;
    if (node.__komaT1) clearTimeout(node.__komaT1);
    if (node.__komaT2) clearTimeout(node.__komaT2);
    if (node.parentNode) node.parentNode.removeChild(node);
  }
  function notify(data) {
    if (!isObject(data) || !E.feed) return;
    const kind = data.kind === 'kill' || data.kind === 'headshot' ? data.kind : 'info';
    const item = document.createElement('div');
    item.className = `feed-item is-${kind}`;
    item.dataset.seq = String(++feedSeq);

    const mark = document.createElement('span');
    mark.className = 'feed-mark';
    mark.setAttribute('aria-hidden', 'true');

    const copy = document.createElement('span');
    copy.className = 'feed-copy';
    const title = document.createElement('span');
    title.className = 'feed-title';
    title.textContent = data.title != null && String(data.title).length ? String(data.title) : kind === 'info' ? '信息' : '清除者已清除';
    copy.appendChild(title);
    if (data.subtitle != null && String(data.subtitle).length) {
      const sub = document.createElement('span');
      sub.className = 'feed-sub';
      sub.textContent = String(data.subtitle);
      copy.appendChild(sub);
    }

    item.appendChild(mark);
    item.appendChild(copy);

    if (data.points !== null && data.points !== undefined && data.points !== '') {
      const points = document.createElement('span');
      points.className = 'feed-points';
      const pn = Number(data.points);
      points.textContent = Number.isFinite(pn) ? (pn > 0 ? `+${pn}` : String(pn)) : String(data.points);
      item.appendChild(points);
    }

    E.feed.prepend(item);
    while (E.feed.children.length > 5) removeFeedItem(E.feed.lastElementChild);
    requestAnimationFrame(() => {
      if (mounted && item.isConnected) item.classList.add('is-in');
    });
    item.__komaT1 = setTimeout(() => {
      item.__komaT1 = null;
      item.classList.add('is-out');
      item.classList.remove('is-in');
    }, 3900);
    item.__komaT2 = setTimeout(() => {
      item.__komaT2 = null;
      removeFeedItem(item);
    }, 4300);
  }

  /* ── prompt ───────────────────────────────────────────────────────── */
  function hidePrompt() {
    state.prompt.visible = false;
    if (E.prompt) {
      E.prompt.classList.remove('is-on', 'is-holding');
      E.prompt.setAttribute('aria-hidden', 'true');
    }
  }
  function prompt(data) {
    if (!isObject(data)) {
      hidePrompt();
      return;
    }
    const visible = data.visible === undefined ? true : !!data.visible;
    if (!visible) {
      hidePrompt();
      return;
    }
    const key = data.key !== null && data.key !== undefined && String(data.key).length ? String(data.key).toUpperCase().slice(0, 8) : 'E';
    const text = data.text !== null && data.text !== undefined && String(data.text).length ? String(data.text) : '互动';
    const progRaw = data.progress;
    let progress = null;
    if (progRaw !== null && progRaw !== undefined && Number.isFinite(Number(progRaw))) {
      progress = clamp(Number(progRaw), 0, 1);
    }
    const prev = state.prompt;
    if (!prev.visible) {
      E.prompt.classList.remove('is-on', 'is-holding');
      void E.prompt.offsetWidth;
      E.prompt.classList.add('is-on');
      E.prompt.setAttribute('aria-hidden', 'false');
      prev.visible = true;
    }
    if (key !== prev.key) {
      prev.key = key;
      setText(E.promptKey, key);
    }
    if (text !== prev.text) {
      prev.text = text;
      setText(E.promptText, text);
    }
    if (progress !== prev.progress) {
      prev.progress = progress;
      if (progress === null) {
        E.promptProgress.hidden = true;
        E.prompt.classList.remove('is-holding');
      } else {
        E.promptProgress.hidden = false;
        E.promptFill.style.transform = `scaleX(${progress.toFixed(3)})`;
        E.prompt.classList.toggle('is-holding', progress > 0.001);
      }
    }
  }

  /* ── waypoint ─────────────────────────────────────────────────────── */
  const wpCache = { x: null, y: null, rot: null };
  function layoutWaypoint() {
    const w = state.waypoint;
    if (!w.visible || !E.waypoint) return;
    const vw = window.innerWidth || 1440;
    const vh = window.innerHeight || 900;
    const side = vw < 1360 ? 46 : 60;
    const topM = state.boss.active ? 276 : 112;
    const botM = vh < 800 ? 142 : 168;
    const x = Math.round(clamp(w.rawX, side, Math.max(side, vw - side)));
    const y = Math.round(clamp(w.rawY, topM, Math.max(topM, vh - botM)));
    if (x !== wpCache.x || y !== wpCache.y) {
      wpCache.x = x;
      wpCache.y = y;
      E.waypoint.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
    // arrow points from screen centre toward the raw target (for off-screen targets)
    const rot = Math.round((Math.atan2(w.rawY - vh / 2, w.rawX - vw / 2) + Math.PI / 2) * 500) / 500;
    if (rot !== wpCache.rot) {
      wpCache.rot = rot;
      E.waypoint.style.setProperty('--rot', `${rot.toFixed(3)}rad`);
    }
  }
  function updateCompassWp() {
    const c = state.compass;
    const eff =
      c.argBearing !== null && c.argBearing !== undefined
        ? c.argBearing
        : state.waypoint.visible && state.waypoint.bearing !== null && state.waypoint.bearing !== undefined
          ? state.waypoint.bearing
          : null;
    if (eff === c.wpShown) return;
    c.wpShown = eff;
    for (const m of compassWpEls) {
      if (eff === null) {
        m.classList.remove('is-on');
      } else {
        const k = Number(m.dataset.k) || 0;
        const deg = eff + k * 360;
        m.style.left = `${((deg + 180) * COMPASS_PPD).toFixed(2)}px`;
        m.classList.add('is-on');
      }
    }
  }
  function hideWaypoint() {
    state.waypoint.visible = false;
    wpCache.x = null;
    wpCache.y = null;
    wpCache.rot = null;
    if (E.waypoint) E.waypoint.classList.remove('is-visible', 'is-offscreen');
    updateCompassWp();
  }
  function waypoint(data) {
    if (!isObject(data)) {
      hideWaypoint();
      return;
    }
    const on = data.visible === undefined ? data.x !== undefined && data.y !== undefined : !!data.visible;
    if (!on) {
      hideWaypoint();
      return;
    }
    const w = state.waypoint;
    const vw = window.innerWidth || 1440;
    const vh = window.innerHeight || 900;
    if (Number.isFinite(Number(data.x))) w.rawX = Number(data.x);
    if (Number.isFinite(Number(data.y))) w.rawY = Number(data.y);
    if (!w.visible) {
      w.rawX = clamp(w.rawX, 0, vw);
      w.rawY = clamp(w.rawY, 0, vh);
    }
    w.visible = true;
    const off = !!data.offscreen;
    if (off !== w.offscreen) {
      w.offscreen = off;
      E.waypoint.classList.toggle('is-offscreen', off);
    }
    E.waypoint.classList.add('is-visible');
    const label = data.label !== null && data.label !== undefined && String(data.label).length ? String(data.label) : '记忆锚点';
    if (label !== w.label) {
      w.label = label;
      setText(E.wpLabel, label);
    }
    let distText = '';
    if (data.distance !== null && data.distance !== undefined && data.distance !== '') {
      const dn = Number(data.distance);
      distText = Number.isFinite(dn) ? `${Math.max(0, Math.round(dn))} m` : String(data.distance);
    }
    if (distText !== w.distanceText) {
      w.distanceText = distText;
      setOptionalText(E.wpDist, distText);
    }
    let bearing = w.bearing;
    if (data.bearing !== null && data.bearing !== undefined && Number.isFinite(Number(data.bearing))) {
      bearing = norm360(Number(data.bearing));
    } else if (data.bearing === null) {
      bearing = null;
    }
    if (bearing !== w.bearing) {
      w.bearing = bearing;
      updateCompassWp();
    }
    layoutWaypoint();
  }

  /* ── compass ──────────────────────────────────────────────────────── */
  function buildCompass() {
    if (!E.compassTape) return;
    const frag = document.createDocumentFragment();
    for (let d = -180; d <= 540; d += 5) {
      const card = ((d % 45) + 45) % 45 === 0;
      const major = d % 15 === 0;
      const tick = document.createElement('i');
      tick.className = 'ctick' + (card ? ' ctick--card' : major ? ' ctick--major' : '');
      tick.style.left = `${((d + 180) * COMPASS_PPD).toFixed(2)}px`;
      frag.appendChild(tick);
      if (card) {
        const label = document.createElement('span');
        label.className = 'clabel' + (d % 90 === 0 ? ' clabel--main' : ' clabel--diag');
        label.style.left = `${((d + 180) * COMPASS_PPD).toFixed(2)}px`;
        label.textContent = CARD_NAMES[Math.round(norm360(d) / 45) % 8];
        frag.appendChild(label);
      }
    }
    for (const k of [-1, 0, 1]) {
      const m = document.createElement('span');
      m.className = 'compass-wp';
      m.dataset.k = String(k);
      m.setAttribute('aria-hidden', 'true');
      frag.appendChild(m);
      compassWpEls.push(m);
    }
    E.compassTape.appendChild(frag);
    E.compassTape.style.transform = `translate3d(${(-180 * COMPASS_PPD).toFixed(2)}px, 0, 0)`;
  }
  function compass(degrees, waypointBearing) {
    const d = norm360(num(degrees, 0));
    const c = state.compass;
    if (c.heading === null || Math.abs(d - c.heading) > 0.005) {
      c.heading = d;
      if (E.compassTape) E.compassTape.style.transform = `translate3d(${(-(d + 180) * COMPASS_PPD).toFixed(2)}px, 0, 0)`;
    }
    const rounded = Math.round(d) % 360;
    if (rounded !== c.rounded) {
      c.rounded = rounded;
      setText(E.compassDeg, `${String(rounded).padStart(3, '0')}°`);
      const card = CARD_NAMES[Math.round(rounded / 45) % 8];
      if (card !== c.card) {
        c.card = card;
        setText(E.compassCard, card);
      }
    }
    if (arguments.length >= 2) {
      let wb = null;
      if (waypointBearing !== null && waypointBearing !== undefined && Number.isFinite(Number(waypointBearing))) {
        wb = norm360(Number(waypointBearing));
      }
      if (wb !== c.argBearing) {
        c.argBearing = wb;
        updateCompassWp();
      }
    }
  }

  /* ── crosshair ────────────────────────────────────────────────────── */
  function applyCrosshairVisibility(visible) {
    state.crosshair.visible = !!visible;
    if (E.crosshair) {
      E.crosshair.classList.toggle('is-hidden', !visible);
      E.crosshair.setAttribute('aria-hidden', 'true');
    }
  }
  function crosshair(data) {
    if (!isObject(data)) return;
    const c = state.crosshair;
    const visible = data.visible !== false;
    if (visible !== c.visible) applyCrosshairVisibility(visible);
    const spread = clamp(num(data.spread, c.spread), 0, 1);
    const aim = !!data.aim;
    if (aim !== c.aim) {
      c.aim = aim;
      toggleClass(E.crosshair, 'is-aim', aim);
    }
    if (Math.abs(spread - c.spread) > 0.002) {
      c.spread = spread;
      const gap = Math.round((5 + spread * 15) * 10) / 10;
      if (gap !== c.gap) {
        c.gap = gap;
        E.crosshair.style.setProperty('--gap', `${gap}px`);
      }
    }
  }

  /* ── objective / anchors / pause summary ──────────────────────────── */
  function buildPips(container, total, withText) {
    if (!container) return;
    container.replaceChildren();
    container.__total = total;
    for (let i = 0; i < total; i++) {
      const pip = document.createElement('span');
      pip.className = 'pip';
      pip.dataset.i = String(i);
      const d = document.createElement('i');
      d.className = 'pip__d';
      d.setAttribute('aria-hidden', 'true');
      const n = document.createElement('em');
      n.className = 'pip__n';
      n.textContent = roman(i);
      pip.appendChild(d);
      pip.appendChild(n);
      if (withText) {
        const t = document.createElement('span');
        t.className = 'pip__t';
        t.textContent = '';
        pip.appendChild(t);
      }
      container.appendChild(pip);
    }
  }
  function paintPips(container, total, synced, current, withText) {
    if (!container) return;
    if (container.__total !== total) buildPips(container, total, withText);
    const nodes = container.children;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const isSynced = i < synced;
      const isActive = !isSynced && i === current && synced < total;
      node.classList.toggle('is-synced', isSynced);
      node.classList.toggle('is-active', isActive);
      if (withText) {
        const t = node.querySelector('.pip__t');
        setText(t, isSynced ? '已稳定' : isActive ? '进行中' : '未唤醒');
      }
      node.setAttribute('aria-label', `锚点 ${roman(i)}：${isSynced ? '已稳定' : isActive ? '当前目标' : '未唤醒'}`);
    }
    container.setAttribute('aria-label', `记忆锚点：已稳定 ${synced} / ${total}`);
  }
  function objectiveNumbers() {
    const o = state.objective;
    const total = clamp(Math.round(num(o.total, 3)), 1, 9);
    const current = clamp(Math.round(num(o.index, 0)), 0, total);
    const synced = clamp(Math.round(num(state.hud.anchorsSynced, 0)), 0, total);
    return { total, current, synced };
  }
  function renderObjective() {
    const o = state.objective;
    const { total, current, synced } = objectiveNumbers();
    setText(E.objIndex, `${pad2(Math.min(current + 1, total))} / ${pad2(total)}`);
    setText(E.objTitle, o.title || OBJECTIVE_DEFAULT.title);
    setText(E.objDetail, o.detail || OBJECTIVE_DEFAULT.detail);
    paintPips(E.anchorPips, total, synced, current, false);
    const hasCount = o.count !== null && o.count !== undefined && Number.isFinite(Number(o.count));
    if (hasCount) {
      const c = Math.max(0, Math.round(Number(o.count)));
      const ct = o.countTotal !== null && o.countTotal !== undefined && Number.isFinite(Number(o.countTotal)) ? Math.max(0, Math.round(Number(o.countTotal))) : null;
      setText(E.objCountVal, ct !== null ? `${pad2(c)} / ${pad2(ct)}` : `${pad2(c)}`);
      setOptionalText(E.objCount.querySelector('span'), ct !== null ? '残敌' : '剩余');
      E.objCount.hidden = false;
    } else {
      E.objCount.hidden = true;
    }
    renderPausePips(total, synced, current);
  }
  function renderPausePips(total, synced, current) {
    if (!E.pausePips) return;
    paintPips(E.pausePips, total, synced, current, true);
  }
  function setObjective(obj) {
    if (!isObject(obj)) return;
    const cur = state.objective;
    if (obj.index !== undefined && Number.isFinite(Number(obj.index))) cur.index = clamp(Math.round(Number(obj.index)), 0, 9);
    if (obj.total !== undefined && Number.isFinite(Number(obj.total))) cur.total = clamp(Math.round(Number(obj.total)), 1, 9);
    if (typeof obj.title === 'string') cur.title = obj.title;
    if (typeof obj.detail === 'string') cur.detail = obj.detail;
    if ('count' in obj) cur.count = obj.count === null || obj.count === undefined ? null : Number(obj.count);
    if ('countTotal' in obj) cur.countTotal = obj.countTotal === null || obj.countTotal === undefined ? null : Number(obj.countTotal);
    if (cur.count === null) {
      cur.countTotal = null;
    } else if (cur.countTotal === null && obj.countTotal === undefined && obj.total !== undefined && obj.count !== undefined) {
      // legacy robustness: { count, total } without countTotal → use total as wave size only when it exceeds the anchor count
      const legacyTotal = Number(obj.total);
      if (Number.isFinite(legacyTotal) && legacyTotal > 9) cur.countTotal = legacyTotal;
    }
    renderObjective();
  }

  function updatePauseSummary() {
    setText(E.pauseObjTitle, state.objective.title || OBJECTIVE_DEFAULT.title);
    setText(E.pauseObjDetail, state.objective.detail || OBJECTIVE_DEFAULT.detail);
    setText(E.pauseTime, formatTime(state.hud.time));
    setText(E.pauseKills, formatInt(state.hud.kills));
    setText(E.pauseScore, String(Math.max(0, Math.round(num(state.hud.score, 0)))));
    const { total, current, synced } = objectiveNumbers();
    renderPausePips(total, synced, current);
  }

  /* ── boss ─────────────────────────────────────────────────────────── */
  function renderBossHealth(force) {
    const b = state.boss;
    const hp = clamp(num(b.health, 1), 0, 1);
    const key = Math.round(hp * 1000);
    if (force || key !== hudCache.bossHp) {
      hudCache.bossHp = key;
      const pct = `${(hp * 100).toFixed(2)}%`;
      if (E.bossHpFill) E.bossHpFill.style.width = pct;
      if (E.bossHpLag) E.bossHpLag.style.width = pct;
      setText(E.bossHpPct, `${Math.round(hp * 100)}%`);
      toggleClass(E.boss, 'is-low', hp <= 0.25);
      setAttr(E.boss, 'aria-valuenow', String(Math.round(hp * 100)));
    }
  }
  function setBoss(data) {
    if (!isObject(data)) {
      data = { active: false };
    }
    const b = state.boss;
    if ('active' in data) b.active = !!data.active;
    if (data.name !== null && data.name !== undefined) b.name = String(data.name);
    if (data.subtitle !== null && data.subtitle !== undefined) b.subtitle = String(data.subtitle);
    if (data.health !== null && data.health !== undefined && Number.isFinite(Number(data.health))) b.health = clamp(Number(data.health), 0, 1);
    if (data.phase !== undefined && data.phase !== null) b.phase = data.phase;
    const active = !!b.active;
    toggleClass(E.boss, 'is-active', active);
    toggleClass(E.hud, 'has-boss', active);
    E.boss.setAttribute('aria-hidden', active ? 'false' : 'true');
    if (active) {
      setText(E.bossName, b.name || BOSS_DEFAULT.name);
      setText(E.bossSub, b.subtitle || BOSS_DEFAULT.subtitle);
      const p = phaseLabel(b.phase);
      setText(E.bossPhase, `阶段 ${p.cn} · ФАЗА ${p.ru}`);
      renderBossHealth(false);
      layoutWaypoint();
    }
  }
  function resetBossState() {
    state.boss = { ...BOSS_DEFAULT };
    toggleClass(E.boss, 'is-active', false);
    toggleClass(E.boss, 'is-low', false);
    toggleClass(E.hud, 'has-boss', false);
    E.boss.setAttribute('aria-hidden', 'true');
    delete hudCache.bossHp;
    layoutWaypoint();
  }

  /* ── HUD: vitals / ammo / ability / meta ──────────────────────────── */
  function buildAmmoTicks(mag) {
    if (!E.ammoTicks) return;
    const count = clamp(Math.round(mag), 1, 32);
    E.ammoTicks.replaceChildren();
    ammoTickEls = [];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const tick = document.createElement('i');
      tick.className = 'ammo-tick';
      frag.appendChild(tick);
      ammoTickEls.push(tick);
    }
    E.ammoTicks.appendChild(frag);
    E.ammoTicks.style.setProperty('--ticks', String(count));
    hudCache.ammoShown = -1;
  }
  function paintAmmoTicks(ammo, mag) {
    const count = ammoTickEls.length;
    if (!count) return;
    const filled = clamp(Math.round((clamp(ammo, 0, mag) / Math.max(1, mag)) * count), 0, count);
    for (let i = 0; i < count; i++) {
      ammoTickEls[i].classList.toggle('is-on', i < filled);
    }
  }
  function renderHud() {
    const s = state.hud;
    if (!mounted) return;

    /* vitals */
    const maxHealth = Math.max(1, num(s.maxHealth, 100));
    const health = clamp(num(s.health, 0), 0, maxHealth);
    const ratio = health / maxHealth;
    setText(E.healthVal, String(Math.round(health)));
    const hpKey = Math.round(ratio * 1000);
    if (hpKey !== hudCache.hpKey) {
      hudCache.hpKey = hpKey;
      if (E.healthFill) E.healthFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
    const band = ratio < 0.3 ? 'low' : ratio < 0.6 ? 'hurt' : 'ok';
    if (band !== hudCache.hpBand) {
      hudCache.hpBand = band;
      toggleClass(E.vitals, 'is-low', band === 'low');
      toggleClass(E.vitals, 'is-hurt', band === 'hurt');
      setText(E.healthState, band === 'low' ? '危急 · CRITICAL' : band === 'hurt' ? '受损 · STRAINED' : '稳定 · STABLE');
    }

    /* ammo */
    const mag = Math.max(1, Math.round(num(s.magSize, 24)));
    const ammo = Math.max(0, Math.round(num(s.ammo, 0)));
    if (mag !== hudCache.mag) {
      hudCache.mag = mag;
      buildAmmoTicks(mag);
      setText(E.ammoMax, String(mag));
    }
    setText(E.ammoVal, String(ammo));
    if (ammo !== hudCache.ammo || hudCache.ammoShown !== ammo) {
      hudCache.ammo = ammo;
      hudCache.ammoShown = ammo;
      paintAmmoTicks(ammo, mag);
    }
    const lowAmmo = ammo <= Math.max(1, Math.ceil(mag * 0.25));
    if (lowAmmo !== hudCache.lowAmmo) {
      hudCache.lowAmmo = lowAmmo;
      toggleClass(E.weapon, 'is-low', lowAmmo);
    }
    const reloading = !!s.reloading;
    if (reloading !== hudCache.reloading) {
      hudCache.reloading = reloading;
      toggleClass(E.weapon, 'is-reloading', reloading);
    }
    if (reloading) {
      const rp = clamp(num(s.reloadProgress, 0), 0, 1);
      const rKey = Math.round(rp * 200);
      if (rKey !== hudCache.reloadKey) {
        hudCache.reloadKey = rKey;
        if (E.reloadFill) E.reloadFill.style.transform = `scaleX(${rp.toFixed(3)})`;
      }
    }

    /* ability */
    let cd = clamp(num(s.abilityCooldown, 1), 0, 1);
    const ready = s.abilityReady === undefined || s.abilityReady === null ? cd >= 0.999 : !!s.abilityReady;
    if (ready) cd = 1;
    const cdKey = Math.round(cd * 200);
    if (cdKey !== hudCache.cdKey) {
      hudCache.cdKey = cdKey;
      if (E.abilityArc) E.abilityArc.style.strokeDashoffset = String((100 - cd * 100).toFixed(1));
      if (E.abilityFill) E.abilityFill.style.transform = `scaleX(${cd.toFixed(3)})`;
    }
    if (ready !== hudCache.abilityReady) {
      const wasInit = hudCache.abilityInit === true;
      hudCache.abilityReady = ready;
      hudCache.abilityInit = true;
      toggleClass(E.ability, 'is-ready', ready);
      if (ready) {
        setText(E.abilityState, '就绪 · READY');
        setAttr(E.ability, 'aria-label', '相位脉冲，已就绪，按 Q 释放');
        if (wasInit && !hudCache.abilityInitSuppress) {
          toggleClass(E.ability, 'just-ready', true);
          if (abilityPulseTimer) clearTimeout(abilityPulseTimer);
          abilityPulseTimer = setTimeout(() => {
            abilityPulseTimer = null;
            toggleClass(E.ability, 'just-ready', false);
          }, 700);
        }
      } else {
        setAttr(E.ability, 'aria-label', '相位脉冲，充能中');
      }
    }
    if (!ready) {
      const pct = Math.round(cd * 100);
      if (pct !== hudCache.abilityPct) {
        hudCache.abilityPct = pct;
        setText(E.abilityState, `充能 ${pct}%`);
      }
    }

    /* session meta */
    setText(E.timeVal, formatTime(s.time));
    setText(E.killsVal, formatInt(s.kills));
    setText(E.scoreVal, String(Math.max(0, Math.round(num(s.score, 0)))));

    /* body state classes */
    const sprinting = !!s.sprinting;
    if (sprinting !== hudCache.sprinting) {
      hudCache.sprinting = sprinting;
      toggleClass(E.hud, 'is-sprinting', sprinting);
    }
    const aiming = !!s.aiming;
    if (aiming !== hudCache.aiming) {
      hudCache.aiming = aiming;
      toggleClass(E.hud, 'is-aiming', aiming);
    }

    /* anchor pips follow anchorsSynced */
    const anchors = clamp(Math.round(num(s.anchorsSynced, 0)), 0, 3);
    if (anchors !== hudCache.anchors) {
      hudCache.anchors = anchors;
      renderObjective();
    } else if (state.screen === 'pause') {
      updatePauseSummary();
    }
  }

  function updateHUD(input) {
    if (!isObject(input)) return;
    const s = state.hud;
    if ('health' in input && Number.isFinite(Number(input.health))) s.health = Number(input.health);
    if ('maxHealth' in input && Number.isFinite(Number(input.maxHealth)) && Number(input.maxHealth) > 0) s.maxHealth = Number(input.maxHealth);
    if ('ammo' in input && Number.isFinite(Number(input.ammo))) s.ammo = Number(input.ammo);
    if ('magSize' in input && Number.isFinite(Number(input.magSize)) && Number(input.magSize) > 0) s.magSize = Number(input.magSize);
    if ('reloading' in input) s.reloading = !!input.reloading;
    if ('reloadProgress' in input && Number.isFinite(Number(input.reloadProgress))) s.reloadProgress = Number(input.reloadProgress);
    if ('abilityCooldown' in input && Number.isFinite(Number(input.abilityCooldown))) s.abilityCooldown = Number(input.abilityCooldown);
    if ('abilityReady' in input) s.abilityReady = input.abilityReady === null || input.abilityReady === undefined ? undefined : !!input.abilityReady;
    if ('time' in input && Number.isFinite(Number(input.time))) s.time = Number(input.time);
    if ('score' in input && Number.isFinite(Number(input.score))) s.score = Number(input.score);
    if ('kills' in input && Number.isFinite(Number(input.kills))) s.kills = Number(input.kills);
    if ('anchorsSynced' in input && Number.isFinite(Number(input.anchorsSynced))) s.anchorsSynced = Number(input.anchorsSynced);
    if ('sprinting' in input) s.sprinting = !!input.sprinting;
    if ('aiming' in input) s.aiming = !!input.aiming;
    if (isObject(input.objective)) setObjective(input.objective);
    renderHud();
  }

  function resetHudData() {
    state.hud = defaultHud();
    state.objective = { ...OBJECTIVE_DEFAULT };
    state.crosshair = { visible: true, spread: 0.3, aim: false, gap: null };
    state.prompt = { visible: false, key: '', text: '', progress: null };
    for (const k of Object.keys(hudCache)) delete hudCache[k];
    if (E.crosshair) {
      E.crosshair.classList.remove('is-hidden', 'is-aim');
      E.crosshair.style.setProperty('--gap', '9.5px');
    }
    if (E.vitals) E.vitals.classList.remove('is-low', 'is-hurt');
    if (E.weapon) E.weapon.classList.remove('is-low', 'is-reloading');
    if (E.hud) E.hud.classList.remove('is-sprinting', 'is-aiming');
    if (E.ability) E.ability.classList.remove('is-ready', 'just-ready');
    if (E.abilityArc) E.abilityArc.style.strokeDashoffset = '0';
    if (E.abilityFill) E.abilityFill.style.transform = 'scaleX(1)';
    if (E.healthFill) E.healthFill.style.transform = 'scaleX(1)';
    if (E.reloadFill) E.reloadFill.style.transform = 'scaleX(0)';
    renderHud();
    renderObjective();
    updatePauseSummary();
  }

  /* ── transient HUD clear ──────────────────────────────────────────── */
  function clearTransientHud() {
    hideAnnounce();
    hideSubtitle();
    hidePrompt();
    hideHint();
    clearFeed();
    clearDamage();
    clearHitmarker();
    hideWaypoint();
    if (E.waypoint) E.waypoint.classList.remove('is-visible', 'is-offscreen');
  }
  function resetHudVisualsFresh() {
    resetVignetteFlash();
    setVignette(0);
    hideAnnounce();
    hideSubtitle();
    hidePrompt();
    hideHint();
    clearFeed();
    clearDamage();
    clearHitmarker();
    hideWaypoint();
    resetBossState();
    state.crosshair.visible = true;
    state.crosshair.aim = false;
    state.crosshair.spread = 0.3;
    state.crosshair.gap = null;
    if (E.crosshair) {
      E.crosshair.classList.remove('is-hidden', 'is-aim', 'is-hit');
      E.crosshair.style.setProperty('--gap', '9.5px');
    }
  }

  /* ── intro ────────────────────────────────────────────────────────── */
  function clearIntroTimers() {
    for (const id of state.intro.timers) clearTimeout(id);
    state.intro.timers = [];
  }
  function cancelIntro() {
    state.intro.token++;
    state.intro.done = true;
    clearIntroTimers();
    if (E.intro) E.intro.classList.remove('is-finishing');
  }
  function setIntroLine(i, total) {
    const n = clamp(i, 0, E.introLines.length - 1);
    E.introLines.forEach((el, idx) => el.classList.toggle('is-current', idx === n));
    setText(E.introCount, pad2(n + 1));
    if (total) {
      // (count total is static in template; nothing else to do)
    }
  }
  function finishIntro(token) {
    if (state.screen !== 'intro' || state.intro.done) return;
    if (token !== undefined && token !== state.intro.token) return;
    state.intro.done = true;
    clearIntroTimers();
    if (E.intro) E.intro.classList.add('is-finishing');
    fire('onIntroFinished');
    // Safety net: if the lead's callback did not change screens, don't leave the player on black.
    if (state.screen === 'intro' && state.intro.token === token) {
      const tid = setTimeout(() => {
        if (mounted && state.screen === 'intro' && state.intro.token === token) {
          if (E.intro) E.intro.classList.remove('is-finishing');
          showHUD();
        }
      }, 900);
      state.intro.timers.push(tid);
    }
  }
  function showIntro() {
    closeModalInstant();
    clearTransientHud();
    resetVignetteFlash();
    setVignette(0);
    clearIntroTimers();
    state.intro.token++;
    const token = state.intro.token;
    state.intro.done = false;
    blurFocus();
    setScreen('intro');
    if (E.intro) E.intro.classList.remove('is-finishing');
    setIntroLine(0);
    // reset + run the progress bar
    if (E.introProgressFill) {
      E.introProgressFill.style.transition = 'none';
      E.introProgressFill.style.width = '0%';
      void E.introProgressFill.offsetWidth;
      E.introProgressFill.style.transition = `width ${INTRO_MS}ms linear`;
      E.introProgressFill.style.width = '100%';
    }
    INTRO_LINE_AT.forEach((ms, i) => {
      if (i === 0 || !ms) return;
      const id = setTimeout(() => {
        if (mounted && state.intro.token === token && state.screen === 'intro' && !state.intro.done) setIntroLine(i);
      }, ms);
      state.intro.timers.push(id);
    });
    const endId = setTimeout(() => finishIntro(token), INTRO_MS);
    state.intro.timers.push(endId);
  }
  function skipIntro() {
    if (state.screen !== 'intro' || state.intro.done) return;
    finishIntro(state.intro.token);
  }

  /* ── loading / title / HUD lifecycle ──────────────────────────────── */
  function showLoading(label) {
    cancelIntro();
    closeModalInstant();
    clearTransientHud();
    resetVignetteFlash();
    setVignette(0);
    resetBossState();
    state.crosshair.visible = true;
    if (E.crosshair) E.crosshair.classList.remove('is-hidden');
    blurFocus();
    resetHudData();
    setText(E.loadingLabel, typeof label === 'string' && label.trim().length ? label.trim() : '正在校准记忆层');
    setScreen('loading');
  }

  function showTitle() {
    const wasTitle = state.screen === 'title' && !state.modal;
    cancelIntro();
    closeModalInstant();
    clearTransientHud();
    resetVignetteFlash();
    setVignette(0);
    resetBossState();
    blurFocus();
    resetHudData();
    if (wasTitle && E.title) {
      // restart the entrance choreography
      E.title.classList.remove('is-active');
      void E.title.offsetWidth;
    }
    setScreen('title');
  }

  function showHUD() {
    const prev = state.screen;
    const fresh = prev !== 'hud' && prev !== 'pause';
    cancelIntro();
    closeModalInstant();
    if (fresh) {
      clearTransientHud();
      resetHudVisualsFresh();
      state.crosshair.visible = true;
      state.crosshair.aim = false;
      if (E.crosshair) E.crosshair.classList.remove('is-hidden', 'is-aim', 'is-hit');
    } else {
      clearHitmarker();
    }
    blurFocus();
    setScreen('hud');
  }

  function hideHUD() {
    if (state.modal) closeModalInstant();
    clearHitmarker();
    if (state.screen === 'hud' || state.screen === 'pause') {
      setScreen('hidden');
    }
    blurFocus();
  }

  function showPause() {
    if (state.screen !== 'hud' && state.screen !== 'pause') return;
    if (state.modal) {
      state.modal = null;
      state.lastFocus = null;
    }
    updatePauseSummary();
    setScreen('pause');
    focusScope(E.pause);
  }
  function hidePause() {
    if (state.modal) {
      state.modal = null;
      state.lastFocus = null;
    }
    if (state.screen === 'pause') {
      setScreen('hud');
    } else {
      if (E.pause) E.pause.classList.remove('is-active');
    }
    blurFocus();
  }

  /* ── death / victory ──────────────────────────────────────────────── */
  function fillDeathStats(raw) {
    const s = isObject(raw) ? raw : {};
    setText(E.deathTime, formatTime(s.time));
    setText(E.deathKills, formatInt(s.kills, '0'));
    setText(E.deathAccuracy, formatAccuracyPct(s.accuracy));
    setText(E.deathAnchors, String(clamp(Math.round(num(s.anchors, 0)), 0, 3)));
    setText(E.deathHealth, formatHealthPct(s.health));
    setText(E.deathScore, s.score === null || s.score === undefined ? '—' : formatInt(s.score, '0'));
  }
  function fillVictoryStats(raw) {
    const s = isObject(raw) ? raw : {};
    setText(E.victoryTime, formatTime(s.time));
    setText(E.victoryKills, formatInt(s.kills, '0'));
    setText(E.victoryAccuracy, formatAccuracyPct(s.accuracy));
    setText(E.victoryHeadshots, s.headshots === null || s.headshots === undefined ? '0' : formatInt(s.headshots, '0'));
    setText(E.victoryAnchors, String(clamp(Math.round(num(s.anchors, 3)), 0, 3)));
    setText(E.victoryScore, s.score === null || s.score === undefined ? '—' : formatInt(s.score, '0'));
  }
  function showDeath(stats) {
    cancelIntro();
    closeModalInstant();
    clearTransientHud();
    resetVignetteFlash();
    fillDeathStats(stats);
    setScreen('death');
    focusScope(E.death);
  }
  function showVictory(stats) {
    cancelIntro();
    closeModalInstant();
    clearTransientHud();
    resetVignetteFlash();
    setVignette(0);
    fillVictoryStats(stats);
    setScreen('victory');
    focusScope(E.victory);
  }
  function hideAllOverlays() {
    cancelIntro();
    closeModalInstant();
    clearTransientHud();
    resetVignetteFlash();
    setVignette(0);
    resetBossState();
    state.crosshair.visible = true;
    state.crosshair.aim = false;
    if (E.crosshair) {
      E.crosshair.classList.remove('is-hidden', 'is-aim', 'is-hit');
    }
    blurFocus();
    setScreen('hidden');
  }

  /* Additive helpers used by the lead's checkpoint restart: hide just the death / victory layer. */
  function hideDeath() {
    if (state.screen === 'death') {
      if (state.modal) closeModalInstant();
      blurFocus();
      setScreen('hidden');
    }
  }
  function hideVictory() {
    if (state.screen === 'victory') {
      if (state.modal) closeModalInstant();
      blurFocus();
      setScreen('hidden');
    }
  }

  /* ── keyboard / click / hover ─────────────────────────────────────── */
  function getFocusable(scope) {
    if (!scope) return [];
    return $$('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]', scope).filter(
      (el) => !el.hidden && el.getClientRects().length > 0 && el.tabIndex !== -1
    );
  }
  function trapTab(e) {
    const scope = activeFocusScope();
    if (!scope) return;
    const list = getFocusable(scope);
    if (!list.length) {
      e.preventDefault();
      focusEl(scope);
      return;
    }
    const active = document.activeElement;
    const idx = list.indexOf(active);
    if (e.shiftKey) {
      if (idx <= 0) {
        e.preventDefault();
        focusEl(list[list.length - 1]);
      }
    } else if (idx === -1) {
      e.preventDefault();
      focusEl(list[0]);
    } else if (idx === list.length - 1) {
      e.preventDefault();
      focusEl(list[0]);
    }
  }
  function onKeyDown(e) {
    if (!mounted || !e) return;
    const key = e.key;
    if (key === 'Escape' || key === 'Esc') {
      if (state.modal) {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
        sound('back');
      }
      return;
    }
    if ((key === ' ' || key === 'Spacebar' || e.code === 'Space') && state.screen === 'intro') {
      e.preventDefault();
      e.stopPropagation();
      sound('click');
      skipIntro();
      return;
    }
    if (key === 'Tab') trapTab(e);
  }

  let lastHoverAt = 0;
  function onPointerOver(e) {
    if (!mounted) return;
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const btn = t.closest('button');
    if (!btn || !root.contains(btn) || btn.disabled) return;
    const rel = e.relatedTarget;
    if (rel instanceof Node && btn.contains(rel)) return;
    const now = performance.now();
    if (now - lastHoverAt < 70) return;
    lastHoverAt = now;
    sound('hover');
  }

  const actionFallbackTimers = new Set();
  function afterActionFallback(action, screenAtAction) {
    // If a lead handler did not perform the obvious UI transition, finish it so the player is
    // never stranded on a dead overlay. The fallback is deferred: handlers that navigate /
    // reload or transition synchronously win, and nothing flashes in between.
    if (action === 'resume') {
      if (state.screen === 'pause') hidePause();
      return;
    }
    if (action !== 'restart' && action !== 'title') return;
    if (screenAtAction !== 'pause' && screenAtAction !== 'death' && screenAtAction !== 'victory') return;
    const id = setTimeout(() => {
      actionFallbackTimers.delete(id);
      if (!mounted || state.modal || state.screen !== screenAtAction) return;
      if (action === 'restart') showHUD();
      else showTitle();
    }, 360);
    actionFallbackTimers.add(id);
  }

  function onClick(e) {
    if (!mounted) return;
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const btn = t.closest('button');
    if (!btn || !root.contains(btn) || btn.disabled) return;

    const q = btn.dataset.quality;
    if (q) {
      selectQuality(q);
      return;
    }
    const action = btn.dataset.action || '';
    switch (action) {
      case 'start':
        sound('click');
        fire('onStart');
        break;
      case 'controls':
        sound('open');
        openModal('controls', btn);
        break;
      case 'settings':
        sound('open');
        openModal('settings', btn);
        break;
      case 'close-modal':
        sound('back');
        closeModal();
        break;
      case 'resume': {
        sound('click');
        const prevR = state.screen;
        fire('onResume');
        afterActionFallback('resume', prevR);
        break;
      }
      case 'restart': {
        sound('click');
        const prevS = state.screen;
        fire('onRestart');
        afterActionFallback('restart', prevS);
        break;
      }
      case 'title': {
        sound('back');
        const prevT = state.screen;
        fire('onReturnToTitle');
        afterActionFallback('title', prevT);
        break;
      }
      case 'skip-intro':
        sound('click');
        skipIntro();
        break;
      case 'reset-settings':
        resetSettings();
        break;
      default:
        sound('click');
        break;
    }
  }

  function onResize() {
    layoutWaypoint();
  }
  function onSensitivity() {
    updateSensitivityFromInput();
  }
  function onVolume() {
    updateVolumeFromInput();
  }

  /* ── wiring ───────────────────────────────────────────────────────── */
  buildCompass();
  syncSettingsUI();
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onResize, { passive: true });
  root.addEventListener('pointerover', onPointerOver);
  root.addEventListener('click', onClick);
  if (E.setSensitivity) E.setSensitivity.addEventListener('input', onSensitivity);
  if (E.setVolume) E.setVolume.addEventListener('input', onVolume);

  // initial state — loading veil, defaults rendered underneath
  persistSettings();
  state.screen = 'loading';
  root.dataset.modal = '';
  syncLayers();
  resetHudData();
  resetBossState();
  setIntroLine(0);

  /* ── controller ───────────────────────────────────────────────────── */
  const controller = {
    showLoading,
    showTitle,
    showIntro,
    skipIntro,
    showHUD,
    hideHUD,
    updateHUD,
    setObjective,
    announce,
    notify,
    subtitle,
    prompt,
    hitmarker,
    damage,
    setBoss,
    waypoint,
    compass,
    crosshair,
    setVignette,
    showPause,
    hidePause,
    showDeath,
    showVictory,
    hideDeath,
    hideVictory,
    hideAllOverlays,
    showHint,
    // additive QA helpers (not part of the core contract; safe to ignore)
    getSettings,
    openControls() {
      if (state.screen === 'title' || state.screen === 'pause') {
        sound('open');
        openModal('controls');
      }
    },
    openSettings() {
      if (state.screen === 'title' || state.screen === 'pause') {
        sound('open');
        openModal('settings');
      }
    },
    getState() {
      return {
        screen: state.screen,
        modal: state.modal,
        settings: settingsSnapshot(),
        boss: { ...state.boss },
        objective: { ...state.objective },
        hud: { ...state.hud },
        waypoint: { ...state.waypoint },
        lastHandlerError: lastHandlerError.value,
      };
    },
    dispose() {
      if (!mounted) return;
      mounted = false;
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('click', onClick);
      if (E.setSensitivity) E.setSensitivity.removeEventListener('input', onSensitivity);
      if (E.setVolume) E.setVolume.removeEventListener('input', onVolume);
      clearIntroTimers();
      if (annTimer) clearTimeout(annTimer);
      if (subTimer) clearTimeout(subTimer);
      if (hintTimer) clearTimeout(hintTimer);
      if (hitTimer) clearTimeout(hitTimer);
      if (crossTimer) clearTimeout(crossTimer);
      if (abilityPulseTimer) clearTimeout(abilityPulseTimer);
      if (flashFallbackTimer) clearTimeout(flashFallbackTimer);
      for (const id of actionFallbackTimers) clearTimeout(id);
      actionFallbackTimers.clear();
      if (flashAnim) {
        try {
          flashAnim.cancel();
        } catch {
          /* ignore */
        }
      }
      clearFeed();
      clearDamage();
      if (root.__komaUI === controller) root.__komaUI = null;
    },
  };

  root.__komaUI = controller;
  return controller;
}

/* ───────────────────────────── no-DOM fallback ───────────────────────────── */
/* createUI must never throw, even if imported during SSR / a test without a document. */
function makeNoopController() {
  const noop = () => {};
  const settings = { ...DEFAULTS };
  return {
    showLoading: noop,
    showTitle: noop,
    showIntro: noop,
    skipIntro: noop,
    showHUD: noop,
    hideHUD: noop,
    updateHUD: noop,
    setObjective: noop,
    announce: noop,
    notify: noop,
    subtitle: noop,
    prompt: noop,
    hitmarker: noop,
    damage: noop,
    setBoss: noop,
    waypoint: noop,
    compass: noop,
    crosshair: noop,
    setVignette: noop,
    showPause: noop,
    hidePause: noop,
    showDeath: noop,
    showVictory: noop,
    hideDeath: noop,
    hideVictory: noop,
    hideAllOverlays: noop,
    showHint: noop,
    getSettings: () => ({ ...settings }),
    openControls: noop,
    openSettings: noop,
    getState: () => ({ screen: 'loading', settings: { ...settings } }),
    dispose: noop,
  };
}
