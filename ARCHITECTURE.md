# KOMA — 异界：逆位记忆 · Team Architecture & Art Bible

Read this entire file before writing code. Working dir: `/Users/tigerfan/Downloads/game3`.

## 1. The vision

A browser-based, cinematic first-person shooter inspired by the memory-space of the Russian film
**KOMA / 异界 (2020)**: a surreal world built from the overlapping memories of coma patients.
Roads, lakes and cities fit inside one room; physics is broken; buildings hang upside-down; a
living black "mold" eats the edges of the world; the **Cleansers / 清除者** erase anyone who
refuses to forget.

We are making a **short, complete, extraordinarily polished FPS chapter** — not a prototype.
Reference quality bar: a AAA game's vertical slice / a title-screen reveal trailer. Every frame
must feel art-directed: Russian constructivist poster typography meets a dark, wet, monumental
surrealist dreamscape. Deep abyssal teal-black, bone/cream, burning ember orange, alarm crimson,
with cold cyan reserved for the player's technology and stabilized memory.

**Title:** `异界：逆位记忆` / `KOMA — INVERTED MEMORY` / `КОМА · ПРОСТРАНСТВО ПАМЯТИ`
**Chapter:** `第一章 · 逆位之城` (`ГЛАВА I — ОБРАТНЫЙ ГОРОД`)
**Player:** the Architect / 建筑师, armed with the `ПМ-7 «ЭХО»` pulse rifle.
**Enemies:** Cleansers (清除者) — Stalkers (追猎者, melee), Wardens (凝视者, ranged), and the boss
**The Eraser / 遗忘之核**. They are living black obsidian / ink / tar with burning ember-red
fractures and a glowing core. No generic zombies, no sci-fi marines, no neon cyberpunk.

The tone is solemn, eerie, monumental, poetic. Chinese is the primary UI language; Russian and
English appear as small editorial / technical secondary type. Copy should be terse and cinematic.

**Never** use copyrighted film footage, stills, logos or audio. Everything is original and
procedurally made in-engine (Three.js geometry/shaders/canvas textures + Web Audio synthesis).

## 2. Stack & constraints

- Node 26, Vite 8, Three.js 0.187 (installed), Playwright 1.58 (installed), Chromium already cached.
- Vanilla ES modules. No React. No external network requests at runtime. Fonts are self-hosted
  via `@fontsource-variable/unbounded`, `@fontsource-variable/manrope`, `@fontsource/jetbrains-mono`.
  Chinese: use system stacks `"Songti SC", "STSong", "Noto Serif SC", serif` for display and
  `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif` for UI. `@font-face` for a
  local Chinese webfont is optional; do NOT block on it.
- Desktop-first, 16:9 → 16:10. Target 1440×900 and 1920×1080. Must not overflow at 1280×720.
  No mobile controls required; on narrow screens show an elegant "请使用桌面端 / desktop advised" note.
- Vite dev server: `npm run dev` → `http://127.0.0.1:4173`. Do not start anything else on 4173/56000.
  You can make a lab page under `preview/<yourname>-lab.html` for isolated testing.
- Everything must work headless in Chromium (WebGL2, SwiftShader fallback) and look great on M4.
  Avoid exotic WebGL extensions. No top-level network fetches. No console errors.
- Write only the files in your scope. Do not edit other people's files. If you need a change in a
  shared interface, message the lead. Shared filesystem; other agents work concurrently.

## 3. Game flow (lead implements the controller)

1. **Loading** → **Title screen** with live 3D world backdrop (slow cinematic camera), logo,
   menu, controls manual, settings. Click `进入异界`.
2. **Intro** (≈8s, skippable): black/letterboxed memory transmission text over a slow camera
   move; audio swells; then HUD fades in.
3. **Gameplay**: first-person in a circular plaza (the Inverted Plaza) surrounded by tilted city.
   Walk to 3 Memory Anchors in order (`A → B → C`), press **E** to stabilize each; this triggers
   a wave of Cleansers. Kill the wave to complete the anchor. After all 3 are synced, the monolith
   tears open and the boss **遗忘之核 / THE ERASER** attacks. Defeat it → **victory**.
   Death → death overlay with checkpoint retry.
4. **Pause** (Esc / pointer-lock loss) → resume, settings, return to title.

Controls: `WASD` move · mouse look · `LMB` fire · `RMB` aim · `R` reload · `Shift` sprint ·
`Space` jump · `E` interact/stabilize anchor · `Q` Phase Pulse (AoE shockwave) · `Esc` pause.

## 4. World layout contract (coordinates in meters, Y up)

- North is **−Z**. Player spawns at `(0, 1.72, 26.5)` looking toward −Z.
- Circular walkable arena centered at origin, **walkable radius 35.5**. Visual slab extends to
  radius ≈ 42, with a broken rim and abyss/fog beyond. Keep the interior legible and walkable.
- **Monolith / Rift**: `(0, 0, -40)` beyond the north rim; a colossal shattered spire, 50m+ tall,
  visible from everywhere, framed by the eclipse in the sky to the north.
- **Memory Anchors** (exact positions; 3D structures ~5.5m tall, base radius ≈ 1.5):
  - `A = (-18.5, 0, 8.5)`
  - `B = (19.5, 0, 3.5)`
  - `C = (0, 0, -13.5)`
- **Boss spawn**: `(0, 7.5, -27)` — hovers/rises in front of the monolith once all anchors sync.
- **Enemy spawn points** (lead-owned): ring at radius ≈ 26–31, ground level; keep those spots
  free of big props: `(-26,-12) (26,-14) (-27,16) (27,18) (-8,-25) (9,-26) (-28,1) (29,1)`.
- **Hero cover props with colliders** (keep visible shapes close to these circles; player and
  enemies collide against these):
  - crashed Soviet bus / tram: center `(-10.5, 2.5)`, collision radius `3.2` (long ~8m, rotated)
  - concrete barricades: center `(9.5, 12)`, radius `2.4`
  - wrecked car: center `(10.5, -8.5)`, radius `2.2`
  - kiosk / overturned newsstand: center `(-8.5, -10)`, radius `2.0`
  - anchors: each radius `1.35`
  - Small rubble/debris may be non-colliding and kept near the perimeter, never blocking the
    direct paths from spawn to anchors. Keep center (`|x|<4, -10<z<24`) clear.
- Do NOT place tall props near the line from spawn `(0, 26.5)` to anchor C `(0,-13.5)` except the
  specified flank props. The arena's inner 20m should feel like a stage: wide, wet, legible.

## 5. Module contracts

### 5.1 `src/world.js` — world-builder owns

```js
export function createWorld({ scene, camera, renderer }) {
  // builds everything visual except weapon/enemies/pickups/post-processing
  return {
    update(dt, elapsed, state), // state: { mode, combat: 0..1, boss: bool, paused: bool }
    anchors: [{ position: THREE.Vector3, label: 'I'|'II'|'III' }],
    colliders: [{ x, z, r }],       // include hero props + anchors + any added obstacle
    boundsRadius: 35.5,
    spawn: new THREE.Vector3(0, 0, 26.5),
    enemySpawns: [THREE.Vector3, ...], // the 8 points above (or slightly jittered safe points)
    setAnchorState(index, 'dormant'|'active'|'synced'),
    pulseAnchor(index),            // shockwave / burst feedback
    setBossActive(bool),
    setVictory(),                  // sky/rift inversion -> calm luminous dawn
    raycast(origin, direction),    // -> { point: Vector3, distance: number, kind: string } | null
    resize(width, height),         // optional
    dispose(),
  };
}
```

Requirements:
- Everything visible in the world: sky dome, eclipse, lighting, fog, ground, city, monolith/rift,
  anchors, props, particles, distant landmarks, signs, wet reflections, god rays, floating debris.
- Use `scene` object passed in. May set `scene.fog` and `scene.environment`.
- Add and configure its own lights (including one shadow-casting directional key light).
- Do not touch renderer tone mapping / postprocessing; lead sets `renderer.toneMapping = ACESFilmic`,
  exposure, shadowMap. Use linear colors; emissive intensities in HDR are welcome (bloom is on).
- Remove/avoid anything inside the clear arena center except ground markings, fog, particles.
- `raycast` should use lightweight collision proxies (ground, hero props, monolith, rim) and be fast.
- Must export the exact function name and return shape. `update` is called every frame with dt
  clamped ≤ 0.05. `paused` freezes simulation but not fade; keep all animation deterministic by
  elapsed (use internally accumulated time when paused).
- Design & performance notes: see §6.

### 5.2 `src/weapon.js` — weapon-artist owns

```js
export function createWeapon({ camera, scene }) {
  return {
    group,                          // THREE.Group attached to camera
    update(dt, elapsed, state),     // state: { moving:0..1, sprinting:bool, aiming:bool, reloading:bool, grounded:bool, lookDX:number, lookDY:number }
    fire(),                         // visual recoil + muzzle flash + returns muzzle WORLD position (Vector3)
    startReload(durationSec),       // starts internal reload animation
    cancelReload(),
    muzzleWorldPosition(outVec3),   // current world muzzle point (for tracers)
    setVisible(bool),
    dispose(),
  };
}
```
- First-person viewmodel of the `ПМ-7 «ЭХО»` pulse rifle plus gloved hands/forearms. Attach the
  group to `camera`; place it lower-right, large enough to read as a hero prop, with a strong
  silhouette and close-up detail (beveled/rounded forms, layered panels, screws, vents, rails,
  coils, cables, magazine/cell, Cyrillic stencil markings, cream/red livery, cyan energy line).
- Its materials must still look sculpted in the dark world: add 1–2 small lights local to the
  weapon if useful (short range; don't blow out the world), use emissive accents, metal + paint.
  Aim down sights pose should line up credibly with screen center (lead reduces FOV to ~46 on aim).
- Convincing procedural animation: idle breathing/sway, walk bob, sprint tilt, ADS transition,
  recoil spring, reload (dip/rotate + cell or charging handle motion), muzzle flash geometry/sprite
  + brief point light. Keep resource creation budget sane; no uncontrolled allocations in update.
- `fire()` must never throw when called repeatedly; flashes/decays handled in `update`.
- May add subtle particles/tracers inside its own group but the lead handles bullet tracers/impacts.
- Must work when world is dark; test against any background (e.g. grey scene or via world module).
- Only write `src/weapon.js` (and your lab under `preview/`). Do not touch `main.js`/`index.html`.

### 5.3 `src/ui.js` + `src/style.css` + `index.html` — ui-designer owns

`index.html`: Vite entry. Must contain `<canvas id="game-canvas"></canvas>` and mount UI.
`src/ui.js`: `export function createUI(handlers)` returning the controller below. It may construct
all DOM dynamically or use static markup. `src/style.css` holds all styling. Import fonts in CSS
or JS. **Do not import `main.js`** in index.html's module script; the lead owns `<script type="module" src="/src/main.js">`.
`index.html` should contain that script tag once. Also include `<div id="ui-root"></div>`, title/meta,
and a loading-safe body background so there is no white flash.

Handlers (all optional, call with `?.()`):
```
onStart, onResume, onRestart, onReturnToTitle, onIntroFinished,
onSound(name),             // 'hover' | 'click' | 'back' | 'open' | 'slider'
onSettingsChange(settings) // { sensitivity: 0.4..2.5, volume: 0..1, quality: 'cinematic'|'balanced'|'performance' }
```
Settings persist in `localStorage['koma-settings']`; lead reads same key at boot. Defaults:
`{ sensitivity: 1, volume: 0.8, quality: 'cinematic' }`.

Controller methods (all idempotent, safe to call anytime; lead calls these):
```
showLoading(label?)                  // boot veil; progress bar is indeterminate/looping
showTitle()                          // title/menu overlay, hides loading/intro/HUD
showIntro()                          // cinematic intro; sequences lines; calls onIntroFinished when done
skipIntro()                          // skips immediately (also calls onIntroFinished once)
showHUD()                            // hides all overlays, fades HUD in
hideHUD()
updateHUD(state)                     // per-frame-ish; see state fields below
setObjective({index, title, detail, count, total}) // small objective refresh (optional if updateHUD includes it)
announce({kicker, title, subtitle, duration})      // center-screen cinematic banner
notify({title, subtitle, points, kind})            // kill-feed toast (kind: 'kill'|'headshot'|'info')
subtitle({speaker, text, duration})                // radio dialogue line
prompt({visible, key, text, progress})             // interaction prompt; progress 0..1 or null
hitmarker(kind)                                    // 'hit' | 'head' | 'kill' | 'break'
damage({angle, intensity})                         // directional damage indicator + red vignette; angle in radians (0=front/up)
setBoss({active, name, subtitle, health, phase})   // boss bar (health 0..1); active:false hides
waypoint({visible, x, y, distance, label, offscreen}) // x,y CSS px in viewport; marker stays inside safe area
compass(degrees)                                   // heading, 0 = north up
crosshair({visible, spread, aim})                  // spread: 0..1; aim:bool (hide center dot when true)
setVignette(amount)                                // 0..1 low-health vignette / hurt pulse
showPause() / hidePause()
showDeath(stats)                     // {time, kills, accuracy, anchors, health}
showVictory(stats)                   // {time, kills, accuracy, headshots, anchors}
hideAllOverlays()                    // utility
showHint(text, duration?)            // small non-blocking hint, e.g. pointer-lock instructions
```
`updateHUD(state)` fields:
```
{ health, maxHealth, ammo, magSize, reloading, reloadProgress (0..1),
  abilityCooldown (0..1, 1=ready), abilityReady,
  time (seconds), score, kills, anchorsSynced (0..3),
  objective: { index, total, title, detail, count, total },
  sprinting, aiming }
```
- First paint must look complete: do not wait for fonts/3D. The title screen must be breathtaking
  even with a dark/blurred backdrop. Design it as an editorial poster: massive `异界` / `КОМА`
  lockup, eclipse motif, chapter metadata, `进入异界` CTA, secondary menu (操作指南 / 设置),
  controls hints, headphone note. Think A24 × Russian constructivism × high-end game title screen.
- HUD: minimal, razor-sharp, diegetic-feeling; avoid generic sci-fi cyan boxes. Use cream type,
  hairline rules, ember accents, restrained glass/blur, tiny Cyrillic/English labels. Must remain
  readable over bright sky or dark ground (text shadows / subtle backdrop scrims).
- Intro: letterboxed black with grain, elegant staggered typography, skip affordance; auto-calls
  `onIntroFinished` after ~8s. If user clicks `跳过` / presses Space, call `skipIntro` logic and
  handler once. Lead also listens for Space and calls `ui.skipIntro()`.
- Pause, Death, Victory, Controls modal, Settings: all styled to the same bar. Victory = calm,
  luminous; Death = austere crimson; Pause = glass/editorial. Buttons must have hover/press/focus
  states and keyboard focus-visible. All interactive elements real `<button>`s.
- Crosshair: crisp, custom; 4 ticks + dot; reacts to spread; turns ember on hit? hitmarker separate.
  Waypoint: elegant diamond/ring marker with distance; smooth. Boss bar should look boss-grade.
- Respect `prefers-reduced-motion` mildly. No external images. SVGs/CSS/canvas noise are welcome.
- Do not call alert/confirm. Do not log to console.
- `index.html` title: `异界：逆位记忆 — KOMA`. Set `lang="zh-CN"`, dark background, favicon inline SVG.
- Test at 1440×900 and 1280×720 with Playwright screenshots (can make a `preview/ui-lab.html`
  that imports CSS/UI and calls methods with mock data; remove nothing from index.html needs).

### 5.4 `src/audio.js` — audio-designer owns

```js
export function createAudioEngine() {
  return {
    init(),                     // must be called from a user gesture; builds graph, resumes ctx
    unlock(),                   // alias/safe re-resume
    sfx(name, options?),        // see list; no-op safely if not initialized
    setMusic(state),            // 'title' | 'intro' | 'explore' | 'combat' | 'boss' | 'victory' | 'death' | 'paused'
    setIntensity(value),        // 0..1 combat intensity, crossfades layers
    setPaused(bool),            // pause/suspend musical motion (or lowpass)
    setVolume(value),           // 0..1 master
    getState(),                 // for QA/debug
    dispose(),
  };
}
```
- 100% procedural Web Audio. No audio files or fetches. Must be musical and cinematic, not beeps:
  layered evolving score (deep drones, bowed-metal textures, sub pulses, heartbeat, distant
  choir/voices, tense ostinato, taiko/big cinematic percussion for combat, huge boss motif,
  resolution for victory), convolution reverb from generated impulse, delay, filters, stereo width,
  sidechain-ish motion, master compressor + limiter. Start after `init()`; state transitions musically.
  Title must already have an evocative ambient bed. Combat must not become noise; use dynamics.
- SFX names to implement (at least; lead will call these exact names):
  `uiHover, uiClick, uiBack, uiOpen, introRise, rifleFire, rifleTail, dryFire, reloadStart, reloadEnd,
   aimIn, aimOut, hit, headshot, kill, playerHurt, playerDeath, footstep, jump, land, ability,
   abilityReady, anchorStart, anchorSynced, waveClear, portalOpen, enemyGrowl, enemySwing, enemyHit,
   enemyDeath, wardenCast, wardenOrbHit, bossRoar, bossHit, bossPhase, bossDeath, victory, pickup,
   alarm`
  (variation via options e.g. `{sprint:true, pitch:1}`, randomize internally; rate-limit high-frequency
  sounds like hit/footstep/rifleFire to avoid clipping or runaway nodes.)
- All sounds synthesized & shaped; avoid harshness/clipping; overall mix balanced (music under SFX).
  Master volume default `0.8`, persisted setting applied by lead via `setVolume`.
- Keep node/graph counts reasonable; clean up short-lived nodes; no leaks over 10 min.
- Test your audio with an offline or Playwright evaluation by calling methods and checking no
  errors; you can use `OfflineAudioContext` for render smoke tests if useful. Headless audio may be
  silent, so inspect your graph logic carefully. Add an internal debug state only, no console spam.
- Only write `src/audio.js` (and lab files under `preview/`).

### 5.5 Lead owns
`src/main.js`, `src/game.js`, `src/enemies.js`, `src/post.js`, `package.json`, `vite.config.js`,
`ARCHITECTURE.md`, `README.md`, `qa/`. Lead integrates everything and handles all gameplay logic,
enemy visuals/AI, shooting, damage, objective flow, camera, postprocessing, particles/tracers.
Do not modify lead files; message the lead with questions/findings.

## 6. Art direction — the world (`world.js`)
- **Sky**: a bruised, endless dream sky. Deep teal/ink gradient; a colossal **black eclipse**
  ringed in ember-orange coronal fire low in the north (behind the monolith); slow strata of
  luminous cloud/fog bands; sparse cold stars; faint giant "memory arcs" or broken colossal rings
  in the distance. Feathered horizon. Not a plain gradient, not a starfield screensaver.
- **Monolith**: at north, 50–60m tall, black basalt/crystal, violently fractured silhouette;
  a vertical wound of ember light runs through it, with floating shards, orbiting broken rings,
  tendrils/roots of black memory-mold creeping from its base, red light shafts. It is the visual
  anchor of every composition. When boss activates, the wound opens/blazes (controlled by
  `setBossActive`); on victory it turns to a luminous cream-gold/cyan "gate".
- **Inverted city**: all around/outside the arena at r≈40–95m — tilted, leaning, sideways and
  upside-down buildings, Soviet-modernist apartment slabs, constructivist towers, a huge
  inverted skyscraper hanging from a floating island (left/north), a bending overpass/road arcing
  over the sky, a tilted clock tower or radio mast, floating rock islands with dead trees/lit
  windows, scattered debris fields, giant half-buried statue/figure optional. City should read
  as towering silhouettes with glowing window grids, wet highlights and emissive signs, not
  simple gray boxes. Use instancing/merged geometry and canvas-generated facade textures.
- **Wet plaza**: circular broken concrete/asphalt slab, radius ~42m, cracked; embossed compass/
  memory rings and hazard chevrons; fissures with ember glow; shallow puddles with real-looking
  sky/city reflections (planar reflection or env-mapped glossy material; keep it convincing);
  wetness variation; scuffs. Ground must read well under low warm key light.
- **Hero props** (see §4 coordinates): crashed Soviet bus/tram with glowing interior + route sign;
  concrete barricades; wrecked car with headlights; flickering kiosk/newsstand; lamp posts with
  volumetric-ish pools of sodium/ember light; road signs & billboards with original Russian/
  Chinese text ("ПАМЯТЬ", "ВЫХОД ЕСТЬ", "НЕ ЗАБЫВАЙ", "ОСТОРОЖНО: СОН", "记忆不是牢笼",
  "第 17 记忆层", "ВЫ НЕ ЗДЕСЬ"); rebar, cables, rubble, dead trees, puddles. 
- **Anchors**: recognizable "memory tuning fork / gyroscope" monuments. Tripod or monolith base,
  concentric rotating gyro rings, hovering fractured crystal core, cable/root conduits, top beacon
  shaft to sky. Dormant: dim ember embers/flicker. Active: brighter pulsing core + upward beam.
  Synced: calm bright cyan-gold light, stable halo, beam to sky. World exposes state setters and
  a burst for transitions. Waypoint must be visible from spawn (beacon beams).
- **Atmosphere**: ground-hugging fog sheets, drifting ash and embers, slow floating memory shards
  (glassy, glowing edges), dust motes in light shafts, occasional distant lightning/eclipse pulse,
  subtle floating debris. Windows/signs flicker. Sound is handled elsewhere.
- **Lighting**: warm ember key from the north/eclipse + cool teal ambient + sodium accents from
  props + cyan anchor glow. One shadow-casting directional light is enough; add local point lights
  for anchors/lamp posts. HDR emissives are encouraged (bloom is applied by lead). Design for
  strong silhouettes and contrast; don't make everything uniformly bright.
- **Performance**: aim for ≤ ~350 draw calls and ≤ 450k triangles; use instancing + merged geometry,
  modest shadow casters, texture sizes 512–1024. Avoid real-time transmission/SSR/volumetric
  raymarch at full res in world (lead's post handles bloom/grade). Must hold 50+ fps at 1440×900.
- **API correctness matters more than feature count**: no errors, exact anchors/colliders, and the
  scene must look complete from: title camera ≈ `(5, 4.2, 31)` looking toward `(-1, 8, -22)`;
  gameplay eye at spawn `(0, 1.72, 26.5)`; and around all anchors.
- Provide an in-file header comment and concise inline docs. Keep everything in `src/world.js`
  (you may add `src/world/` submodules if cleaner, but then tell lead; prefer one or a few files
  under `src/world/`). If additional textures are generated at runtime, no network.

## 7. Quality bar / verification
- Screenshot every major state. We will do an integrated QA pass and iterate.
- No placeholder text, no lorem ipsum, no unstyled default buttons/scrollbars/white flashes.
- No console errors/warnings from app code; all assets loaded; all buttons work.
- Weapon, world, UI and audio must interlock via the exact APIs above. When in doubt, implement
  defensively (optional chaining, no-throw `fire()/sfx()/update()`, safe when called before init).
- Keep the lead informed: message `lead` when your module is interface-complete or if you hit a
  blocker. Finish with a short handoff message: what you built, API status, how to test, known risks.

## 8. File ownership summary
| Area | Owner | Files |
|---|---|---|
| World | world-builder | `src/world.js` (+ `src/world/*` if needed), `preview/world-lab.html` |
| UI | ui-designer | `index.html`, `src/ui.js`, `src/style.css`, `src/ui/*`, `public/*`, `preview/ui-lab.html` |
| Audio | audio-designer | `src/audio.js`, `preview/audio-lab.html` |
| Weapon | weapon-artist | `src/weapon.js`, `preview/weapon-lab.html` |
| Gameplay/integration/post | lead | `src/main.js`, `src/game.js`, `src/enemies.js`, `src/post.js`, `package.json`, `README.md`, `qa/*`, configs |

Screenshots go in `screenshots/` with clear names. Don't delete other agents' files.

## 9. `src/enemies.js` — enemy-artist owns (added)

Exports `createEnemyManager({ scene, camera, world, audio, onEvent })`.

Enemy kinds: `stalker` (追猎者, melee obsidian hulk), `warden` (凝视者, floating ranged wraith),
and the boss `遗忘之核 / THE ERASER`. They are black obsidian/ink/tar creatures with burning
ember-red fractures, a glowing core, faceted silhouette, embers/smoke. No generic zombies.

Returned manager:
```
{
  spawn(kind, position, options?),     // kind: 'stalker'|'warden'; position Vector3 on ground.
                                       // returns enemy handle. Manager handles spawn portal FX/rise-in.
  spawnBoss(position),                 // e.g. new THREE.Vector3(0, 7.5, -27); starts rise/roar; emits 'bossSpawned'
  update(dt, elapsed, player),         // player: { position: Vector3, eye: Vector3, velocity: Vector3, radius: 0.55, alive: boolean }
  hitscan(origin, direction, damage),  // ray vs enemy hit-spheres; returns
                                       // { hit, killed, headshot, point: Vector3, kind, enemy } (hit=false if none)
                                       // applies damage, hit flash, death; emits enemyKilled on death
  areaDamage(center, radius, damage),  // Q shockwave; damages/staggers enemies in range; returns array of {kind, killed, headshot:false}
  getAliveCount(kind?),                // living + still-spawning (exclude dying/removed)
  getBoss(),                           // { health, maxHealth, phase, alive } or null
  getState(),                          // debug snapshot for QA: counts, boss health
  clear(),                             // remove all enemies, projectiles, hazards, portals, particles
  dispose(),
}
```
`onEvent(event)` (lead consumes; emit exactly once per occurrence):
- `{ type:'playerDamage', amount, source: Vector3, kind: 'melee'|'orb'|'eruption'|'bossOrb' }` —
  the manager computes grace/invulnerability? No: lead applies i-frames/damage. Emit only when the
  player is actually inside the hit volume (and player.alive).
- `{ type:'enemyKilled', kind:'stalker'|'warden'|'boss', headshot:boolean, position: Vector3 }`
- `{ type:'bossSpawned' }`, `{ type:'bossPhase', phase: 2|3 }`, `{ type:'bossKilled' }`
  (boss death: play a ~2.4s shattering/dissolve sequence, then emit `bossKilled` once)
- `{ type:'bossHit' }` optional; lead derives hits from hitscan return.

Gameplay numbers (tunable constants at top of file):
- Stalker: HP 78, body hit-sphere r≈0.85 at y≈1.15, head r≈0.42 at y≈1.95; walk/run 3.2–4.3 m/s;
  melee windup ≈0.38s, range 2.7m, damage 12–16, cooldown 1.15s; base score 100.
- Warden: HP 124, body r≈1.0 at y≈1.75, head r≈0.38 at y≈2.5; hovers ~1.4m above ground,
  prefers 11–19m, fires slow readable ember orbs (`speed≈12`, direct hit 10–13 dmg) every ≈2.2s,
  cast telegraph ≈0.7s; base score 150.
- Boss: HP 1600, huge floating eraser-obelisk entity at `(0, 7.5, -27)`, body hit-sphere r≈3.3
  around y≈8.2 and exposed core (counts as headshot, 1.5×) r≈1.3; phases at 66% and 33% health:
  faster orb volleys/eruptions + adds (2 stalkers at phase 2, 2 wardens at phase 3); telegraphed
  ground eruptions (ring on floor for ≈1.2s, radius 2.8–3.2, 20 dmg, leave time to move); death
  sequence 2.4s dissolve → `bossKilled`. Base score 1000.
- Spawned enemies rise from a black ember portal (≈0.9s) before acting; they collide with world
  colliders + stay inside `world.boundsRadius - 1.5`; simple mutual separation so they don't stack.
- Hit feedback: brief white-hot flash + ember burst at hit point; headshots readable; kill emits
  shattering obsidian shards/embers. Use lighting/rim shader to read against dark world.
- Projectiles/hazards are owned by the manager (bright ember orbs with trails/glow, ground eruption
  rings + warning audio, impact bursts). Must not use real point lights per projectile.
- Boss audio via `audio.sfx`: `bossRoar`, `bossPhase`, `bossHit` (rate-limited), `bossDeath`.
  Enemy audio: `portalOpen`, `enemyGrowl`, `enemySwing`, `enemyDeath`, `wardenCast`, `wardenOrbHit`.
  Keep rate limits; guard optional audio.
- Use `world.colliders`, `world.boundsRadius`, `world.raycast` if useful. Do not modify world.
- Test in `preview/enemies-lab.html` with a simple dark ground/light rig: screenshot stalker,
  warden, boss, death, projectiles via Playwright; inspect with read_image and iterate until the
  creature design feels AAA. Save finals as `screenshots/enemies-*.png`.
- Lead calls manager.update every frame only while in gameplay states; it must be safe with any
  `player` fields and after `clear()`/before spawns. No console output.
