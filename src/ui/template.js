/**
 * KOMA — 异界：逆位记忆 · UI markup.
 *
 * A single static template mounted into #ui-root by createUI() in ../ui.js.
 * Every dynamic value is written through textContent / CSS custom properties by ui.js,
 * so nothing here interpolates untrusted strings and nothing here needs network assets.
 *
 * Layer order (z-index, see style.css): HUD 20 · title 30 · pause 40 · death/victory 50
 * · loading 60 · intro 70 · modals 80 · grain 90 · narrow-screen note 95.
 */

const BRAND = `
  <span class="brand" aria-label="KOMA — 异界：逆位记忆">
    <svg class="brand__glyph" viewBox="0 0 28 28" aria-hidden="true">
      <circle cx="14" cy="14" r="10.5" fill="none" stroke="currentColor" stroke-width="1" opacity=".5"/>
      <path d="M14 3.5a10.5 10.5 0 0 1 0 21" fill="none" stroke="var(--ember)" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="14" cy="14" r="3.2" fill="var(--ember)"/>
    </svg>
    <span class="brand__word">KOMA</span>
    <span class="brand__slash" aria-hidden="true">/</span>
    <span class="brand__cn">异界：逆位记忆</span>
  </span>`;

/* ────────────────────────────── title seal (SVG) ────────────────────────────── */
const TITLE_SEAL = `
<svg class="title-seal" viewBox="0 0 640 640" fill="none" aria-hidden="true">
  <defs>
    <radialGradient id="ts-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ff8a3c" stop-opacity=".3"/>
      <stop offset="52%" stop-color="#ff6b25" stop-opacity=".11"/>
      <stop offset="100%" stop-color="#ff6b25" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ts-arc" x1="60" y1="60" x2="580" y2="580" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffb36b"/>
      <stop offset=".42" stop-color="#ff6b25"/>
      <stop offset=".74" stop-color="#ffe2b8"/>
      <stop offset="1" stop-color="#ff6b25"/>
    </linearGradient>
    <radialGradient id="ts-disc" cx="42%" cy="36%" r="72%">
      <stop offset="0%" stop-color="#0b181a"/>
      <stop offset="52%" stop-color="#050b0d"/>
      <stop offset="100%" stop-color="#010304"/>
    </radialGradient>
    <filter id="ts-blur" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="5"/>
    </filter>
    <filter id="ts-blur-lg" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="18"/>
    </filter>
    <path id="ts-ring" d="M 320,320 m -272,0 a 272,272 0 1,1 544,0 a 272,272 0 1,1 -544,0"/>
  </defs>

  <circle cx="320" cy="320" r="316" fill="url(#ts-glow)"/>
  <circle cx="320" cy="320" r="306" stroke="rgba(242,232,213,.15)" stroke-width="1"/>
  <circle cx="320" cy="320" r="296" stroke="rgba(242,232,213,.09)" stroke-width="1" stroke-dasharray="1 6"/>

  <!-- rotating tick ring + ember arcs -->
  <g class="seal-spin-a">
    <circle cx="320" cy="320" r="260" pathLength="360" stroke="rgba(242,232,213,.42)" stroke-width="7" stroke-dasharray="0.45 4.55" transform="rotate(-90 320 320)"/>
    <circle cx="320" cy="320" r="260" pathLength="360" stroke="rgba(242,232,213,.68)" stroke-width="14" stroke-dasharray="0.8 14.2" transform="rotate(-90 320 320)"/>
    <circle cx="320" cy="320" r="250" pathLength="360" stroke="url(#ts-arc)" stroke-width="5" stroke-linecap="round" stroke-dasharray="64 296" transform="rotate(-48 320 320)" filter="url(#ts-blur)" opacity=".9"/>
    <circle cx="320" cy="320" r="250" pathLength="360" stroke="url(#ts-arc)" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="60 300" transform="rotate(-48 320 320)"/>
  </g>

  <!-- text along a slow orbit -->
  <g class="seal-spin-b">
    <text fill="rgba(242,232,213,.58)" font-family="'JetBrains Mono', monospace" font-size="12.5" letter-spacing="5">
      <textPath href="#ts-ring" startOffset="330">ПРОСТРАНСТВО ПАМЯТИ · ПАМЯТЬ НЕ ПРОЩАЕТ · ВЫХОД ЕСТЬ · НЕ ЗАБЫВАЙ · СИГНАЛ 17 ·</textPath>
    </text>
  </g>

  <!-- second orbit -->
  <circle cx="320" cy="320" r="224" stroke="rgba(242,232,213,.17)" stroke-width="1" stroke-dasharray="2 9"/>
  <g class="seal-spin-c">
    <circle cx="320" cy="320" r="208" pathLength="360" stroke="rgba(255,150,80,.72)" stroke-width="1.6" stroke-dasharray="24 336" stroke-linecap="round" transform="rotate(28 320 320)"/>
    <circle cx="320" cy="320" r="208" pathLength="360" stroke="rgba(255,150,80,.4)" stroke-width="1.6" stroke-dasharray="9 351" stroke-linecap="round" transform="rotate(168 320 320)"/>
    <circle cx="320" cy="218" r="3.2" fill="#ffb36b"/>
  </g>

  <!-- corona -->
  <g class="seal-flare" filter="url(#ts-blur-lg)">
    <circle cx="320" cy="320" r="180" stroke="#ff7a30" stroke-width="13" opacity=".55"/>
  </g>
  <g class="seal-spin-d">
    <circle cx="320" cy="320" r="186" pathLength="360" stroke="url(#ts-arc)" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="44 316" transform="rotate(-70 320 320)"/>
    <circle cx="320" cy="320" r="182" pathLength="360" stroke="#ffcf9a" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="24 336" transform="rotate(20 320 320)"/>
    <circle cx="320" cy="320" r="191" pathLength="360" stroke="#ff6b25" stroke-width="9" stroke-dasharray="0.8 29.2" opacity=".8" transform="rotate(-90 320 320)"/>
  </g>

  <!-- eclipse disc -->
  <circle cx="320" cy="320" r="166" fill="url(#ts-disc)" stroke="rgba(255,145,80,.5)" stroke-width="1.4"/>
  <circle cx="320" cy="320" r="159" stroke="rgba(255,160,90,.16)" stroke-width="1"/>
  <circle cx="320" cy="320" r="148" pathLength="360" stroke="rgba(242,232,213,.26)" stroke-width="6" stroke-dasharray="0.3 2.7" transform="rotate(-90 320 320)"/>

  <g text-anchor="middle">
    <text x="320" y="256" fill="rgba(242,232,213,.58)" font-family="'JetBrains Mono', monospace" font-size="10.5" letter-spacing="4.2">СЕКТОР 17 · SECTOR 17</text>
    <text x="320" y="345" fill="#f2e8d5" font-family="'Songti SC', 'STSong', 'Noto Serif SC', serif" font-weight="900" font-size="96" letter-spacing="3">XVII</text>
    <text x="320" y="386" fill="rgba(242,232,213,.74)" font-family="'PingFang SC', 'Hiragino Sans GB', sans-serif" font-size="13" letter-spacing="5">第 17 记忆层</text>
    <text x="320" y="408" fill="rgba(255,150,80,.8)" font-family="'JetBrains Mono', monospace" font-size="9" letter-spacing="3.6">MEMORY LAYER</text>
  </g>

  <g stroke="rgba(242,232,213,.55)" stroke-width="1">
    <path d="M320 5v18M320 617v18M5 320h18M617 320h18"/>
  </g>
  <g fill="rgba(242,232,213,.55)" font-family="'JetBrains Mono', monospace" font-size="9" letter-spacing="2.4">
    <text x="320" y="19" text-anchor="middle">N · 北</text>
    <text x="320" y="635" text-anchor="middle">S · 南</text>
    <text x="9" y="323" text-anchor="start">W</text>
    <text x="631" y="323" text-anchor="end">E</text>
  </g>
</svg>`;

/* ────────────────────────────── victory sun seal (SVG) ────────────────────────────── */
const VICTORY_SEAL = `
<svg class="victory-seal" viewBox="0 0 640 640" fill="none" aria-hidden="true">
  <defs>
    <radialGradient id="vs-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffe9bd" stop-opacity=".85"/>
      <stop offset="34%" stop-color="#ffc87c" stop-opacity=".42"/>
      <stop offset="66%" stop-color="#f39a4b" stop-opacity=".15"/>
      <stop offset="100%" stop-color="#f39a4b" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vs-sun" cx="46%" cy="42%" r="62%">
      <stop offset="0%" stop-color="#fffbea"/>
      <stop offset="42%" stop-color="#ffe8b8"/>
      <stop offset="78%" stop-color="#f2c078"/>
      <stop offset="100%" stop-color="#d98e46"/>
    </radialGradient>
    <linearGradient id="vs-ring" x1="60" y1="60" x2="580" y2="580" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff6de"/>
      <stop offset=".5" stop-color="#f2c078"/>
      <stop offset="1" stop-color="#b7743d"/>
    </linearGradient>
    <filter id="vs-blur" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="14"/>
    </filter>
    <filter id="vs-blur-sm" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="4"/>
    </filter>
    <path id="vs-ringpath" d="M 320,320 m -270,0 a 270,270 0 1,1 540,0 a 270,270 0 1,1 -540,0"/>
  </defs>

  <circle cx="320" cy="320" r="318" fill="url(#vs-glow)"/>

  <!-- rays -->
  <g class="vs-rays" filter="url(#vs-blur-sm)" opacity=".55">
    <path d="M320 320 L320 -20 M320 320 L596 32 M320 320 L660 320 M320 320 L596 608 M320 320 L320 660 M320 320 L44 608 M320 320 L-20 320 M320 320 L44 32" stroke="#ffdca4" stroke-width="2"/>
    <path d="M320 320 L500 22 M320 320 L618 190 M320 320 L618 450 M320 320 L500 618 M320 320 L140 618 M320 320 L22 450 M320 320 L22 190 M320 320 L140 22" stroke="#ffe6ba" stroke-width="1"/>
  </g>

  <!-- outer orbital rings -->
  <circle cx="320" cy="320" r="306" stroke="rgba(255,236,200,.34)" stroke-width="1"/>
  <circle cx="320" cy="320" r="296" stroke="rgba(255,236,200,.22)" stroke-width="1" stroke-dasharray="1 6"/>
  <g class="vs-spin-a">
    <circle cx="320" cy="320" r="260" pathLength="360" stroke="rgba(255,240,208,.5)" stroke-width="7" stroke-dasharray="0.45 4.55" transform="rotate(-90 320 320)"/>
    <circle cx="320" cy="320" r="260" pathLength="360" stroke="rgba(255,246,224,.8)" stroke-width="14" stroke-dasharray="0.8 14.2" transform="rotate(-90 320 320)"/>
    <circle cx="320" cy="320" r="246" pathLength="360" stroke="url(#vs-ring)" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="92 268" transform="rotate(-38 320 320)"/>
  </g>
  <g class="vs-spin-b">
    <text fill="rgba(255,240,212,.66)" font-family="'JetBrains Mono', monospace" font-size="12.5" letter-spacing="5">
      <textPath href="#vs-ringpath" startOffset="360">ПАМЯТЬ ВОЗВРАЩЕНА · СВЕТ ВЕРНУЛСЯ · ДВЕРИ ОТКРЫТЫ · НЕ ЗАБЫВАЙ ·</textPath>
    </text>
  </g>

  <!-- halo + open corona ring -->
  <g filter="url(#vs-blur)" opacity=".8">
    <circle cx="320" cy="320" r="182" stroke="#fff0cc" stroke-width="16"/>
  </g>
  <circle cx="320" cy="320" r="196" stroke="rgba(255,246,224,.5)" stroke-width="1" stroke-dasharray="2 7"/>
  <circle cx="320" cy="320" r="206" pathLength="360" stroke="url(#vs-ring)" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="86 274" transform="rotate(200 320 320)"/>
  <circle cx="320" cy="320" r="206" pathLength="360" stroke="url(#vs-ring)" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="58 302" transform="rotate(32 320 320)"/>
  <circle cx="320" cy="320" r="178" pathLength="360" stroke="#fff8e8" stroke-width="8" stroke-dasharray="0.7 29.3" opacity=".8" transform="rotate(-78 320 320)"/>

  <!-- the sun / open eclipse -->
  <circle cx="320" cy="320" r="152" fill="url(#vs-sun)"/>
  <circle cx="320" cy="320" r="152" stroke="rgba(255,252,240,.9)" stroke-width="1.6"/>
  <circle cx="320" cy="320" r="140" stroke="rgba(126,78,36,.28)" stroke-width="1"/>
  <circle cx="320" cy="320" r="122" pathLength="360" stroke="rgba(104,62,28,.34)" stroke-width="7" stroke-dasharray="0.35 4.65" transform="rotate(-90 320 320)"/>

  <g text-anchor="middle" fill="#3a2412">
    <text x="320" y="270" font-family="'JetBrains Mono', monospace" font-size="10" letter-spacing="4.4" fill="rgba(58,36,18,.72)">СИГНАЛ ВОССТАНОВЛЕН</text>
    <text x="320" y="348" font-family="'Songti SC', 'STSong', 'Noto Serif SC', serif" font-weight="900" font-size="88" letter-spacing="2">XVII</text>
    <text x="320" y="388" font-family="'PingFang SC', 'Hiragino Sans GB', sans-serif" font-size="13" letter-spacing="5" fill="rgba(58,36,18,.84)">记忆归位 · 门已打开</text>
    <text x="320" y="410" font-family="'JetBrains Mono', monospace" font-size="8.5" letter-spacing="3.4" fill="rgba(58,36,18,.62)">MEMORY RESTORED</text>
  </g>

  <!-- three stabilised anchors on the orbit -->
  <g class="vs-anchors">
    <g transform="translate(143 172)">
      <rect x="-12" y="-12" width="24" height="24" transform="rotate(45)" fill="#10201f" stroke="#ffe8bd" stroke-width="1.4"/>
      <circle r="3.4" fill="#9ff2ea"/>
      <text y="-24" text-anchor="middle" fill="#ffe8bd" font-family="'JetBrains Mono', monospace" font-size="10" letter-spacing="2">I</text>
    </g>
    <g transform="translate(497 172)">
      <rect x="-12" y="-12" width="24" height="24" transform="rotate(45)" fill="#10201f" stroke="#ffe8bd" stroke-width="1.4"/>
      <circle r="3.4" fill="#9ff2ea"/>
      <text y="-24" text-anchor="middle" fill="#ffe8bd" font-family="'JetBrains Mono', monospace" font-size="10" letter-spacing="2">II</text>
    </g>
    <g transform="translate(320 537)">
      <rect x="-12" y="-12" width="24" height="24" transform="rotate(45)" fill="#10201f" stroke="#ffe8bd" stroke-width="1.4"/>
      <circle r="3.4" fill="#9ff2ea"/>
      <text y="33" text-anchor="middle" fill="#ffe8bd" font-family="'JetBrains Mono', monospace" font-size="10" letter-spacing="2">III</text>
    </g>
  </g>

  <g stroke="rgba(255,240,212,.5)" stroke-width="1">
    <path d="M320 5v18M320 617v18M5 320h18M617 320h18"/>
  </g>
  <g fill="rgba(255,240,212,.62)" font-family="'JetBrains Mono', monospace" font-size="9" letter-spacing="2.4">
    <text x="320" y="19" text-anchor="middle">N · 北</text>
    <text x="320" y="635" text-anchor="middle">S · 南</text>
    <text x="9" y="323" text-anchor="start">W</text>
    <text x="631" y="323" text-anchor="end">E</text>
  </g>
</svg>`;

/* ────────────────────────────── death erased seal (SVG) ────────────────────────────── */
const DEATH_SEAL = `
<svg class="death-seal" viewBox="0 0 640 640" fill="none" aria-hidden="true">
  <defs>
    <radialGradient id="ds-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#e2412f" stop-opacity=".33"/>
      <stop offset="55%" stop-color="#a11c17" stop-opacity=".13"/>
      <stop offset="100%" stop-color="#a11c17" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="ds-disc" cx="44%" cy="38%" r="70%">
      <stop offset="0%" stop-color="#170a0a"/>
      <stop offset="55%" stop-color="#0a0506"/>
      <stop offset="100%" stop-color="#020303"/>
    </radialGradient>
    <linearGradient id="ds-arc" x1="80" y1="80" x2="560" y2="560" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ff6a55"/>
      <stop offset=".5" stop-color="#b51f19"/>
      <stop offset="1" stop-color="#5c0e0c"/>
    </linearGradient>
    <filter id="ds-blur" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="14"/>
    </filter>
    <path id="ds-ring" d="M 320,320 m -270,0 a 270,270 0 1,1 540,0 a 270,270 0 1,1 -540,0"/>
  </defs>

  <circle cx="320" cy="320" r="314" fill="url(#ds-glow)"/>
  <circle cx="320" cy="320" r="306" stroke="rgba(242,232,213,.14)" stroke-width="1"/>
  <circle cx="320" cy="320" r="296" stroke="rgba(242,232,213,.09)" stroke-width="1" stroke-dasharray="1 6"/>

  <g class="ds-spin-a">
    <circle cx="320" cy="320" r="260" pathLength="360" stroke="rgba(242,232,213,.34)" stroke-width="7" stroke-dasharray="0.45 4.55" transform="rotate(-90 320 320)"/>
    <circle cx="320" cy="320" r="260" pathLength="360" stroke="rgba(255,120,100,.55)" stroke-width="14" stroke-dasharray="0.8 14.2" transform="rotate(-90 320 320)"/>
    <circle cx="320" cy="320" r="248" pathLength="360" stroke="url(#ds-arc)" stroke-width="3" stroke-linecap="round" stroke-dasharray="26 74 8 120 40 132" transform="rotate(-64 320 320)"/>
  </g>
  <g class="ds-spin-b">
    <text fill="rgba(255,150,135,.52)" font-family="'JetBrains Mono', monospace" font-size="12.5" letter-spacing="5">
      <textPath href="#ds-ring" startOffset="360">СИГНАЛ ПОТЕРЯН · ВЫ СТЁРТЫ · ПАМЯТЬ ПОВРЕЖДЕНА · ОШИБКА 17 ·</textPath>
    </text>
  </g>

  <g filter="url(#ds-blur)" opacity=".5">
    <circle cx="320" cy="320" r="176" stroke="#e2412f" stroke-width="12"/>
  </g>
  <circle cx="320" cy="320" r="178" pathLength="360" stroke="url(#ds-arc)" stroke-width="5" stroke-dasharray="32 44 10 92 46 60 6 70" transform="rotate(-30 320 320)"/>
  <circle cx="320" cy="320" r="188" pathLength="360" stroke="rgba(255,140,120,.45)" stroke-width="1.6" stroke-dasharray="3 8 20 30" transform="rotate(12 320 320)"/>

  <circle cx="320" cy="320" r="160" fill="url(#ds-disc)" stroke="rgba(210,60,45,.6)" stroke-width="1.4"/>
  <circle cx="320" cy="320" r="152" stroke="rgba(255,120,100,.14)" stroke-width="1"/>

  <!-- fracture lines -->
  <g stroke="#ff5a44" stroke-width="1.6" stroke-linejoin="round" opacity=".8">
    <path d="M320 160 L302 238 L336 286 L304 330 L350 386 L322 444 L338 480"/>
    <path d="M336 286 L402 262 L436 286"/>
    <path d="M304 330 L238 356 L206 338"/>
    <path d="M350 386 L410 420 L428 462"/>
    <path d="M302 238 L260 214 L232 230"/>
  </g>
  <g stroke="rgba(255,150,130,.35)" stroke-width="1" opacity=".7">
    <path d="M320 160 L302 238 L336 286 L304 330 L350 386 L322 444 L338 480" transform="translate(3 0)" stroke="#6b0f0c"/>
  </g>

  <g text-anchor="middle">
    <text x="320" y="242" fill="rgba(255,160,140,.55)" font-family="'JetBrains Mono', monospace" font-size="10" letter-spacing="4.2">СИГНАЛ ПОТЕРЯН</text>
    <text x="320" y="352" fill="#f2e8d5" font-family="'Songti SC', 'STSong', 'Noto Serif SC', serif" font-weight="900" font-size="96" letter-spacing="3" opacity=".92">XVII</text>
    <text x="320" y="394" fill="rgba(255,150,135,.8)" font-family="'PingFang SC', 'Hiragino Sans GB', sans-serif" font-size="13" letter-spacing="5">记忆层 17 · 同步中断</text>
  </g>

  <g stroke="rgba(242,232,213,.4)" stroke-width="1">
    <path d="M320 5v18M320 617v18M5 320h18M617 320h18"/>
  </g>
  <g fill="rgba(255,150,135,.55)" font-family="'JetBrains Mono', monospace" font-size="9" letter-spacing="2.4">
    <text x="12" y="323" text-anchor="start">ERR 17</text>
    <text x="628" y="323" text-anchor="end">LOST</text>
  </g>
</svg>`;

/* ────────────────────────────── controls manual rows ────────────────────────────── */
const MANUAL_ROWS = [
  {
    keys: ['W', 'A', 'S', 'D'],
    name: '移动',
    ru: 'ДВИЖЕНИЕ',
    desc: '在逆位广场中行走、侧移与后撤。',
  },
  {
    keys: ['鼠标'],
    wide: true,
    name: '视角',
    ru: 'ОБЗОР',
    desc: '转动视角，在倒悬的城市里寻找清除者。',
  },
  {
    keys: ['LMB'],
    wide: true,
    name: '开火',
    ru: 'ОГОНЬ',
    desc: '扣动 ПМ-7 «ЭХО» 的扳机，消耗一枚 ЭХО-заряд。',
  },
  {
    keys: ['RMB'],
    wide: true,
    name: '瞄准',
    ru: 'ПРИЦЕЛ',
    desc: '收束准星、降低散布，让每一发都算数。',
  },
  {
    keys: ['R'],
    name: '装填',
    ru: 'ПЕРЕЗАРЯДКА',
    desc: '更换 ЭХО 能量弹匣；装填时无法开火。',
  },
  {
    keys: ['Shift'],
    name: '冲刺',
    ru: 'РЫВОК',
    desc: '短距离加速移动，奔跑时准星会略微散开。',
  },
  {
    keys: ['Space'],
    name: '跳跃',
    ru: 'ПРЫЖОК',
    desc: '越过障碍与低矮残骸；落地后恢复稳定。',
  },
  {
    keys: ['E'],
    name: '稳定记忆锚点',
    ru: 'СТАБИЛИЗАЦИЯ',
    desc: '靠近记忆锚点后按下，唤醒它，并守住随之而来的清除者。',
  },
  {
    keys: ['Q'],
    name: '相位脉冲',
    ru: 'ФАЗОВЫЙ ИМПУЛЬС',
    desc: '释放范围冲击波，将贴近的清除者震退。',
  },
  {
    keys: ['Esc'],
    name: '暂停',
    ru: 'ПАУЗА',
    desc: '冻结时间，查看当前目标、操作指南与设置。',
  },
];

const manualRowsHTML = MANUAL_ROWS.map((row, i) => {
  const no = String(i + 1).padStart(2, '0');
  const keys = row.keys
    .map((k) => `<kbd class="keycap${row.wide ? ' keycap--word' : ''}">${k}</kbd>`)
    .join('');
  return `
    <div class="manual-row">
      <span class="manual-no" aria-hidden="true">${no}</span>
      <div class="manual-keys" aria-hidden="true">${keys}</div>
      <div class="manual-info">
        <div class="manual-name">${row.name}<em>${row.ru}</em></div>
        <div class="manual-desc">${row.desc}</div>
      </div>
    </div>`;
}).join('');

const INTRO_LINES = [
  {
    kicker: 'ЗАПИСЬ 031 · 第 17 记忆层',
    cn: '你在别人的梦里醒来。',
    ru: 'ВЫ ПРОСНУЛИСЬ В ЧУЖОМ СНЕ.',
  },
  {
    kicker: 'СИГНАЛ 17 · 逆位之城',
    cn: '这里的钟，都倒着走。',
    ru: 'ЗДЕСЬ ЧАСЫ ИДУТ НАЗАД.',
  },
  {
    kicker: 'ПРОТОКОЛ ОЧИЩЕНИЯ · 清除协议',
    cn: '他们清除不肯遗忘的人。',
    ru: 'ОНИ СТИРАЮТ ТЕХ, КТО ПОМНИТ.',
  },
  {
    kicker: 'ЗАДАЧА АРХИТЕКТОРА · 建筑师',
    cn: '把三段记忆，接回原处。',
    ru: 'ВЕРНИТЕ ПАМЯТЬ НА МЕСТО.',
  },
];

const introLinesHTML = INTRO_LINES.map(
  (line, i) => `
    <div class="intro-line${i === 0 ? ' is-current' : ''}" data-line="${i}">
      <div class="intro-line__kicker"><i class="sq"></i>${line.kicker}</div>
      <p class="intro-line__cn">${line.cn}</p>
      <p class="intro-line__ru">${line.ru}</p>
    </div>`
).join('');

/* ────────────────────────────── main template ────────────────────────────── */
export const TEMPLATE = `
<div class="koma-ui" id="koma-ui" data-screen="loading">

  <!-- ══════════════ LOADING ══════════════ -->
  <section class="koma-layer layer-loading is-active" id="layer-loading" aria-label="正在载入">
    <div class="loading-bg" aria-hidden="true">
      <div class="loading-glow"></div>
      <div class="loading-ring loading-ring--a"></div>
      <div class="loading-ring loading-ring--b"></div>
      <div class="loading-ring loading-ring--c"></div>
      <div class="loading-ghost">XVII</div>
    </div>
    <header class="frame-top frame-top--loading">
      ${BRAND}
      <span class="frame-top__mid">ПРОСТРАНСТВО ПАМЯТИ <i>·</i> 昏迷记忆档案</span>
      <span class="frame-top__right">ЗАГРУЗКА · 17 / 031</span>
    </header>
    <div class="loading-stage">
      <div class="kicker kicker--ember loading-kicker"><i class="sq"></i><span>ВХОД В ПАМЯТЬ · 接入记忆层</span><em>АРХИВ 17</em></div>
      <h1 class="loading-title">正在进入<span>异界</span></h1>
      <div class="loading-status">
        <span class="loading-pulse" aria-hidden="true"></span>
        <span class="loading-label" id="loading-label" role="status">正在校准记忆层</span>
        <span class="loading-ellipsis" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>
        <span class="loading-id">LAYER 17 · SYNC</span>
      </div>
      <div class="loading-bar" role="progressbar" aria-label="载入中，进度不确定"><i></i></div>
      <p class="loading-note">不要睡着。不要忘记。<em>НЕ ЗАСЫПАЙТЕ. НЕ ЗАБЫВАЙТЕ.</em></p>
    </div>
    <footer class="frame-foot frame-foot--loading">
      <span class="frame-foot__meta">KOMA — 异界：逆位记忆 <i>·</i> ГЛАВА I — ОБРАТНЫЙ ГОРОД</span>
      <span class="frame-foot__mid">请保持清醒，建筑师。</span>
      <span class="frame-foot__right">ПОЖАЛУЙСТА, ПОДОЖДИТЕ</span>
    </footer>
    <div class="side-rail side-rail--loading" aria-hidden="true"><span>НЕ ЗАБЫВАЙ</span><i></i><span>ВЫХОД ЕСТЬ</span></div>
  </section>

  <!-- ══════════════ TITLE ══════════════ -->
  <section class="koma-layer layer-title" id="layer-title" aria-labelledby="title-heading">
    <div class="title-scrim" aria-hidden="true"></div>
    <div class="title-edge" aria-hidden="true"></div>
    <header class="frame-top frame-top--title">
      ${BRAND}
      <span class="frame-top__mid">ПРОСТРАНСТВО ПАМЯТИ <i>·</i> 昏迷记忆档案</span>
      <span class="frame-top__right"><i class="live-dot"></i> ГЛАВА I — ОБРАТНЫЙ ГОРОД</span>
    </header>

    <div class="title-stage">
      <div class="title-col">
        <div class="title-kicker anim anim-1">
          <i class="sq"></i>
          <span>АРХИВ КОМЫ · 第 17 记忆层</span>
          <em>第一章 · 逆位之城</em>
        </div>

        <div class="title-lockup">
          <div class="title-row-a">
            <h1 class="title-cn anim anim-2" id="title-heading" aria-label="异界：逆位记忆">异界</h1>
            <div class="title-stamp anim anim-3" aria-hidden="true">
              <span class="title-stamp__no">01</span>
              <span class="title-stamp__vert">逆位之城</span>
              <span class="title-stamp__ru">ГЛАВА I</span>
            </div>
          </div>
          <div class="title-subline anim anim-3">
            <span class="title-subline__rule" aria-hidden="true"></span>
            <span class="title-subline__cn">逆位记忆</span>
            <span class="title-subline__en">INVERTED<br/>MEMORY</span>
          </div>
          <div class="title-koma anim anim-4">
            <span class="title-koma__word">КОМА</span>
            <span class="title-koma__meta">ПРОСТРАНСТВО ПАМЯТИ<br/><i>THE MEMORY SPACE</i></span>
          </div>
        </div>

        <p class="title-desc anim anim-5">在一场不属于你的梦里，<br/>找回你拒绝遗忘的东西。</p>

        <div class="title-actions anim anim-6">
          <button class="btn-enter" type="button" data-action="start">
            <span class="btn-enter__no">01</span>
            <span class="btn-enter__copy"><b>进入异界</b><i>ENTER THE MEMORY</i></span>
            <span class="btn-enter__arrow" aria-hidden="true">→</span>
          </button>
          <div class="title-menu">
            <button class="btn-text btn-text--menu" type="button" data-action="controls">
              <span class="btn-text__no">02</span><span class="btn-text__label">操作指南</span><em>РУКОВОДСТВО</em><span class="btn-text__glyph" aria-hidden="true">↗</span>
            </button>
            <button class="btn-text btn-text--menu" type="button" data-action="settings">
              <span class="btn-text__no">03</span><span class="btn-text__label">设置</span><em>НАСТРОЙКИ</em><span class="btn-text__glyph" aria-hidden="true">↗</span>
            </button>
          </div>
        </div>

        <div class="title-note anim anim-7">
          <svg class="title-note__icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M3.5 12V9.5a6.5 6.5 0 0 1 13 0V12" stroke="currentColor" stroke-width="1.3"/>
            <rect x="2" y="10.4" width="3.6" height="6" rx="1.5" stroke="currentColor" stroke-width="1.3"/>
            <rect x="14.4" y="10.4" width="3.6" height="6" rx="1.5" stroke="currentColor" stroke-width="1.3"/>
          </svg>
          <span>建议佩戴耳机游玩</span>
          <em>STEREO · 48 kHz · 全程程序化音频</em>
        </div>
      </div>

      <div class="title-art" aria-hidden="true">
        <div class="seal-wrap">
          ${TITLE_SEAL}
          <div class="seal-tag seal-tag--a"><span>СЕКТОР 17</span><i>逆位之城 · ОБРАТНЫЙ ГОРОД</i></div>
          <div class="seal-tag seal-tag--b"><span>55.75° N</span><span>37.61° E</span><span>03:47:12</span></div>
          <div class="seal-tag seal-tag--c"><i class="live-dot"></i><span>СИГНАЛ СТАБИЛЕН</span></div>
        </div>
      </div>
    </div>

    <div class="side-rail side-rail--title" aria-hidden="true"><span>НЕ ЗАБЫВАЙ</span><i></i><span>ВЫХОД ЕСТЬ</span></div>

    <footer class="frame-foot frame-foot--title">
      <div class="title-keys" aria-label="操作提示">
        <span><kbd>WASD</kbd>移动</span>
        <span><kbd>鼠标</kbd>瞄准</span>
        <span><kbd>E</kbd>稳定记忆</span>
        <span><kbd>Q</kbd>相位脉冲</span>
        <span><kbd>Esc</kbd>暂停</span>
      </div>
      <span class="frame-foot__meta">KOMA — 异界：逆位记忆 <i>·</i> 原创虚构作品 <i>·</i> СБОРКА 1.0</span>
    </footer>
  </section>

  <!-- ══════════════ INTRO ══════════════ -->
  <section class="koma-layer layer-intro" id="layer-intro" aria-label="序幕">
    <div class="intro-bg" aria-hidden="true">
      <div class="intro-glow"></div>
      <div class="intro-ghost">XVII</div>
      <div class="intro-vline"></div>
    </div>
    <header class="intro-bar intro-bar--top">
      <span class="intro-bar__left">ПЕРЕДАЧА ПАМЯТИ <em>· 记忆传输</em></span>
      <span class="intro-bar__center"><i class="live-dot live-dot--crimson"></i> ЗАПИСЬ 031 · 正在播放</span>
      <span class="intro-bar__right">СИГНАЛ 17 · 02:47:12</span>
    </header>
    <div class="intro-stage">
      <div class="intro-count" aria-hidden="true"><span id="intro-count">01</span><i>/ 04</i></div>
      <div class="intro-lines" id="intro-lines">${introLinesHTML}
      </div>
      <div class="intro-coord" aria-hidden="true"><span>55.75° N</span><span>37.61° E</span><span>−17 m</span></div>
    </div>
    <footer class="intro-bar intro-bar--bottom">
      <span class="intro-bar__left">АРХИВ КОМЫ <em>— 昏迷档案</em></span>
      <div class="intro-progress" aria-hidden="true"><i id="intro-progress-fill"></i></div>
      <button class="intro-skip" id="btn-skip-intro" type="button" data-action="skip-intro">
        <span>跳过序幕</span><em>ПРОПУСТИТЬ</em><kbd>SPACE</kbd><i aria-hidden="true">→</i>
      </button>
    </footer>
  </section>

  <!-- ══════════════ HUD ══════════════ -->
  <section class="hud" id="hud" aria-hidden="true" aria-label="游戏抬头显示">
    <div class="hud-scrim" aria-hidden="true"></div>
    <div class="vignette-low" id="vignette-low" aria-hidden="true"></div>
    <div class="vignette-flash" id="vignette-flash" aria-hidden="true"></div>
    <div class="dmg-layer" id="dmg-layer" aria-hidden="true"></div>

    <!-- top-left: objective -->
    <aside class="objective" id="objective" aria-label="当前目标">
      <div class="obj-head">
        <span class="hud-label"><i class="tick"></i>当前目标 <em>· ЗАДАЧА</em></span>
        <span class="obj-index" id="obj-index">01 / 03</span>
      </div>
      <div class="obj-title" id="obj-title">稳定记忆锚点</div>
      <div class="obj-detail" id="obj-detail">循着信标，前往第一座记忆锚点。</div>
      <div class="obj-foot">
        <div class="anchor-pips" id="anchor-pips" aria-label="记忆锚点进度"></div>
        <div class="obj-count" id="obj-count" hidden><span>残敌</span><b id="obj-count-val">0 / 0</b></div>
      </div>
    </aside>

    <!-- top-center: compass + boss -->
    <div class="hud-top">
      <div class="compass" id="compass" aria-label="罗盘">
        <div class="compass-window">
          <div class="compass-tape" id="compass-tape"></div>
          <div class="compass-needle" aria-hidden="true"></div>
        </div>
        <div class="compass-readout"><span id="compass-deg">000°</span><i></i><span id="compass-card">北 · N</span></div>
      </div>

      <div class="boss" id="boss" aria-hidden="true">
        <div class="boss-head">
          <span class="boss-kicker">最终威胁 <em>· ФИНАЛЬНАЯ УГРОЗА</em></span>
          <span class="boss-phase" id="boss-phase">阶段 I · ФАЗА I</span>
        </div>
        <div class="boss-title-row">
          <span class="boss-sigil" aria-hidden="true">◆</span>
          <h2 class="boss-name" id="boss-name">遗忘之核</h2>
          <span class="boss-sub" id="boss-sub">THE ERASER · СТИРАТЕЛЬ ПАМЯТИ</span>
        </div>
        <div class="boss-bar">
          <i class="boss-lag" id="boss-hp-lag"></i>
          <i class="boss-fill" id="boss-hp-fill"></i>
          <span class="boss-bar__ticks" aria-hidden="true"></span>
          <span class="boss-cap boss-cap--l" aria-hidden="true"></span>
          <span class="boss-cap boss-cap--r" aria-hidden="true"></span>
        </div>
        <div class="boss-foot"><span>ПОГЛОЩЕНИЕ ПАМЯТИ</span><span id="boss-hp-pct">100%</span></div>
      </div>
    </div>

    <!-- top-right: session meta -->
    <div class="hud-meta">
      <div class="hud-meta__row hud-meta__row--top">
        <span class="hud-label">第 17 记忆层</span><i></i><span class="hud-label hud-label--dim">逆位之城</span>
      </div>
      <div class="hud-meta__row">
        <span class="meta-stat"><em>时间</em><b id="time-val">00:00</b></span>
        <span class="meta-stat"><em>清除</em><b id="kills-val">0</b></span>
        <span class="meta-stat"><em>得分</em><b id="score-val">0</b></span>
      </div>
    </div>

    <!-- kill feed -->
    <div class="feed" id="feed" aria-live="off"></div>

    <!-- waypoint -->
    <div class="waypoint" id="waypoint" aria-hidden="true">
      <div class="wp-inner">
        <span class="wp-arrow" id="wp-arrow"></span>
        <span class="wp-diamond"><i></i></span>
        <span class="wp-label" id="wp-label">记忆锚点</span>
        <span class="wp-dist" id="wp-dist">0 m</span>
      </div>
    </div>

    <!-- centre: crosshair + hitmarker -->
    <div class="crosshair" id="crosshair" aria-hidden="true">
      <i class="ch ch--t"></i><i class="ch ch--r"></i><i class="ch ch--b"></i><i class="ch ch--l"></i><i class="ch-dot"></i>
    </div>
    <div class="hitmarker" id="hitmarker" aria-hidden="true"><i></i><i></i><i></i><i></i><b></b></div>

    <!-- centre prompts (prompt + hint stack) -->
    <div class="center-prompts">
      <div class="prompt" id="prompt" role="status">
        <div class="prompt-main"><kbd class="keycap keycap--lg" id="prompt-key">E</kbd><span class="prompt-text" id="prompt-text">稳定记忆锚点</span></div>
        <div class="prompt-progress" id="prompt-progress"><i id="prompt-fill"></i></div>
      </div>
      <div class="hint" id="hint"><i class="hint-dot" aria-hidden="true"></i><span id="hint-text"></span></div>
    </div>

    <!-- announcement -->
    <div class="announce" id="announce" role="status" aria-live="polite">
      <div class="announce-rule"><i></i></div>
      <div class="announce-kicker" id="ann-kicker"></div>
      <div class="announce-title" id="ann-title"></div>
      <div class="announce-sub" id="ann-sub"></div>
      <div class="announce-rule"><i></i></div>
    </div>

    <!-- subtitle -->
    <div class="subtitle" id="subtitle" role="status">
      <span class="sub-speaker" id="sub-speaker"></span>
      <span class="sub-text" id="sub-text"></span>
    </div>

    <!-- bottom: vitals + ability + weapon -->
    <div class="hud-bottom">
      <div class="hud-bottom__left">
        <div class="vitals" id="vitals">
          <div class="vitals-head">
            <span class="hud-label"><i class="tick"></i>生命 <em>· СОСТОЯНИЕ</em></span>
            <span class="hud-label hud-label--dim">建筑师 · АРХИТЕКТОР</span>
          </div>
          <div class="vitals-main">
            <div class="health-num"><span id="health-val">100</span><small>%</small></div>
            <div class="health-side">
              <div class="health-track"><i id="health-fill"></i></div>
              <div class="health-foot">
                <svg class="ekg" viewBox="0 0 64 16" aria-hidden="true"><polyline points="0,9 14,9 19,9 22,3 26,13 30,7 33,9 64,9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>
                <span id="health-state">稳定 · STABLE</span>
              </div>
            </div>
          </div>
        </div>

        <div class="ability" id="ability" aria-label="相位脉冲，按 Q 释放">
          <div class="ability-gauge">
            <svg viewBox="0 0 56 56" aria-hidden="true">
              <circle cx="28" cy="28" r="24" class="ability-track"/>
              <circle cx="28" cy="28" r="24" class="ability-arc" id="ability-arc" pathLength="100" transform="rotate(-90 28 28)"/>
              <circle cx="28" cy="28" r="19" class="ability-inner"/>
            </svg>
            <kbd class="ability-key">Q</kbd>
          </div>
          <div class="ability-copy">
            <span class="hud-label">相位脉冲 <em>· ФАЗОВЫЙ ИМПУЛЬС</em></span>
            <span class="ability-state" id="ability-state">就绪</span>
            <div class="ability-bar"><i id="ability-fill"></i></div>
          </div>
        </div>
      </div>

      <div class="weapon" id="weapon">
        <div class="weapon-head">
          <span class="weapon-emblem" aria-hidden="true">Э</span>
          <span class="weapon-id">
            <span class="weapon-name">ПМ-7 «ЭХО»</span>
            <span class="hud-label">脉冲步枪 <em>· PULSE RIFLE</em></span>
          </span>
        </div>
        <div class="weapon-main">
          <div class="ammo"><span id="ammo-val">24</span><span class="ammo-max">/ <span id="ammo-max">24</span></span></div>
          <div class="weapon-side">
            <div class="ammo-ticks" id="ammo-ticks" aria-hidden="true"></div>
            <div class="reload" id="reload">
              <span class="reload-label">装填中 <em>· ПЕРЕЗАРЯДКА</em></span>
              <div class="reload-track"><i id="reload-fill"></i></div>
            </div>
            <div class="weapon-foot"><span>АВТО · 自动</span><span>5.45 · ЭХО-ЗАРЯД</span></div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- ══════════════ PAUSE ══════════════ -->
  <section class="koma-layer layer-pause" id="layer-pause" role="dialog" aria-modal="true" aria-labelledby="pause-title" tabindex="-1">
    <header class="frame-top frame-top--pause">
      ${BRAND}
      <span class="frame-top__mid">СЕАНС ПРИОСТАНОВЛЕН <i>·</i> 记忆冻结</span>
      <span class="frame-top__right">ГЛАВА I — ОБРАТНЫЙ ГОРОД</span>
    </header>
    <div class="pause-stage">
      <div class="pause-main">
        <div class="kicker kicker--ember rise rise-1"><i class="sq"></i><span>ПАУЗА · СЕАНС ПРИОСТАНОВЛЕН</span></div>
        <h2 class="pause-title rise rise-2" id="pause-title">暂停</h2>
        <div class="pause-sub rise rise-2">PAUSED — MEMORY FROZEN <i>·</i> 记忆暂停流动</div>
        <div class="pause-menu rise rise-3" role="group" aria-label="暂停菜单">
          <button class="menu-row menu-row--primary" type="button" data-action="resume">
            <span class="menu-row__no">01</span>
            <span class="menu-row__label">继续游戏<em>ПРОДОЛЖИТЬ</em></span>
            <span class="menu-row__key"><kbd>Esc</kbd></span>
            <span class="menu-row__arrow" aria-hidden="true">→</span>
          </button>
          <button class="menu-row" type="button" data-action="controls">
            <span class="menu-row__no">02</span>
            <span class="menu-row__label">操作指南<em>РУКОВОДСТВО</em></span>
            <span class="menu-row__arrow" aria-hidden="true">→</span>
          </button>
          <button class="menu-row" type="button" data-action="settings">
            <span class="menu-row__no">03</span>
            <span class="menu-row__label">设置<em>НАСТРОЙКИ</em></span>
            <span class="menu-row__arrow" aria-hidden="true">→</span>
          </button>
          <button class="menu-row" type="button" data-action="restart">
            <span class="menu-row__no">04</span>
            <span class="menu-row__label">重新开始本章<em>НАЧАТЬ ЗАНОВО</em></span>
            <span class="menu-row__arrow" aria-hidden="true">→</span>
          </button>
          <button class="menu-row" type="button" data-action="title">
            <span class="menu-row__no">05</span>
            <span class="menu-row__label">返回标题<em>В АРХИВ</em></span>
            <span class="menu-row__arrow" aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      <aside class="session-card rise rise-4" aria-label="本次记忆摘要">
        <div class="session-card__head"><span class="session-card__kicker">当前记忆 <em>· ТЕКУЩАЯ ПАМЯТЬ</em></span><span class="live-tag"><i class="live-dot"></i>ЗАМОРОЖЕНО</span></div>
        <div class="session-card__title" id="pause-obj-title">稳定记忆锚点</div>
        <div class="session-card__detail" id="pause-obj-detail">循着信标，前往第一座记忆锚点。</div>
        <div class="session-card__pips" id="pause-pips" aria-hidden="true"></div>
        <div class="session-card__stats">
          <div><span>存活时间 <em>ВРЕМЯ</em></span><b id="pause-time">00:00</b></div>
          <div><span>清除者 <em>УСТРАНЕНО</em></span><b id="pause-kills">0</b></div>
          <div><span>得分 <em>СЧЁТ</em></span><b id="pause-score">0</b></div>
        </div>
        <div class="session-card__rule" aria-hidden="true"></div>
        <div class="session-card__weapon">
          <span class="session-card__weapon-k">装备 <em>· СНАРЯЖЕНИЕ</em></span>
          <b>ПМ-7 «ЭХО»</b>
          <span>脉冲步枪 · PULSE RIFLE</span>
        </div>
        <div class="session-card__quote">«记忆不是牢笼。»<em>ПАМЯТЬ — НЕ КЛЕТКА.</em></div>
      </aside>
    </div>
    <footer class="frame-foot frame-foot--pause">
      <span class="frame-foot__meta"><kbd>Esc</kbd> 继续游戏 <i>·</i> ПРОДОЛЖИТЬ</span>
      <span class="frame-foot__mid">不要相信静止的钟 · НЕ ДОВЕРЯЙТЕ ОСТАНОВИВШИМСЯ ЧАСАМ</span>
      <span class="frame-foot__right">KOMA ARCHIVE · 17</span>
    </footer>
  </section>

  <!-- ══════════════ DEATH ══════════════ -->
  <section class="koma-layer layer-death" id="layer-death" role="dialog" aria-modal="true" aria-labelledby="death-title" tabindex="-1">
    <div class="death-bg" aria-hidden="true">
      <div class="death-glow"></div>
      <div class="death-art">${DEATH_SEAL}</div>
      <svg class="death-ekg" viewBox="0 0 1440 80" preserveAspectRatio="none" aria-hidden="true">
        <polyline points="0,42 380,42 410,42 424,14 442,68 460,42 520,42 550,42 552,42 1440,42" fill="none" stroke="rgba(255,104,86,.4)" stroke-width="1.4"/>
      </svg>
    </div>
    <header class="frame-top frame-top--death">
      ${BRAND}
      <span class="frame-top__mid">СИГНАЛ ПОТЕРЯН <i>·</i> 同步中断</span>
      <span class="frame-top__right"><i class="live-dot live-dot--crimson"></i> АРХИВ 17 · ERR</span>
    </header>
    <div class="death-stage">
      <div class="death-main">
        <div class="kicker kicker--crimson rise rise-1"><i class="sq"></i><span>СИГНАЛ ПОТЕРЯН · 同步中断</span><em>ОШИБКА 17</em></div>
        <h2 class="death-title rise rise-2" id="death-title">你已被清除</h2>
        <div class="death-ru rise rise-2">ВЫ СТЁРТЫ <i>·</i> THE ERASER TOOK YOUR NAME</div>
        <p class="death-copy rise rise-3">清除者拿走了你的名字。<br/>但记忆，总会找到回来的路。</p>
        <div class="screen-actions rise rise-4">
          <button class="btn-primary btn-primary--crimson" type="button" data-action="restart">
            <span class="btn-primary__no">01</span>
            <span class="btn-primary__copy"><b>重新连接记忆</b><i>RE-ENTER THE MEMORY</i></span>
            <span class="btn-primary__arrow" aria-hidden="true">→</span>
          </button>
          <button class="btn-text btn-text--light" type="button" data-action="title">
            <span class="btn-text__label">返回标题</span><em>В АРХИВ</em><span class="btn-text__glyph" aria-hidden="true">↗</span>
          </button>
        </div>
      </div>

      <aside class="stat-panel stat-panel--death rise rise-3" aria-label="本次会话数据">
        <div class="stat-panel__head"><span class="stat-panel__kicker">本次残留 <em>· ОСТАТОК СЕАНСА</em></span><span class="stat-panel__tag">ERR · 17</span></div>
        <div class="stat-grid stat-grid--death">
          <div class="stat stat--time">
            <span class="stat-label">存活时间 <em>ВРЕМЯ</em></span>
            <b class="stat-value" id="death-time">00:00</b>
          </div>
          <div class="stat">
            <span class="stat-label">清除者 <em>УСТРАНЕНО</em></span>
            <b class="stat-value" id="death-kills">0</b>
          </div>
          <div class="stat">
            <span class="stat-label">命中率 <em>ТОЧНОСТЬ</em></span>
            <b class="stat-value"><span id="death-accuracy">0</span><small>%</small></b>
          </div>
          <div class="stat">
            <span class="stat-label">稳定锚点 <em>ЯКОРЯ</em></span>
            <b class="stat-value"><span id="death-anchors">0</span><small>/ 3</small></b>
          </div>
          <div class="stat">
            <span class="stat-label">残余生命 <em>СОСТОЯНИЕ</em></span>
            <b class="stat-value"><span id="death-health">0</span><small>%</small></b>
          </div>
          <div class="stat">
            <span class="stat-label">记忆残值 <em>СЧЁТ</em></span>
            <b class="stat-value" id="death-score">0</b>
          </div>
        </div>
        <div class="stat-panel__foot"><span class="stat-panel__mark" aria-hidden="true">◆</span>你曾来过——这一点无法被清除。</div>
      </aside>
    </div>
    <footer class="frame-foot frame-foot--death">
      <span class="frame-foot__meta">KOMA — 异界：逆位记忆 <i>·</i> ГЛАВА I — ОБРАТНЫЙ ГОРОД</span>
      <span class="frame-foot__mid">不要睡着 · НЕ ЗАСЫПАЙ</span>
      <span class="frame-foot__right">СБОРКА 1.0 · 第 17 记忆层</span>
    </footer>
  </section>

  <!-- ══════════════ VICTORY ══════════════ -->
  <section class="koma-layer layer-victory" id="layer-victory" role="dialog" aria-modal="true" aria-labelledby="victory-title" tabindex="-1">
    <div class="victory-bg" aria-hidden="true">
      <div class="victory-glow"></div>
      <div class="victory-horizon"></div>
      <div class="victory-art">${VICTORY_SEAL}</div>
      <div class="victory-dust"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
    </div>
    <header class="frame-top frame-top--victory">
      ${BRAND}
      <span class="frame-top__mid">ПАМЯТЬ ВОЗВРАЩЕНА <i>·</i> 记忆已归位</span>
      <span class="frame-top__right"><i class="live-dot live-dot--gold"></i> СИГНАЛ ВОССТАНОВЛЕН</span>
    </header>
    <div class="victory-stage">
      <div class="victory-main">
        <div class="kicker kicker--gold rise rise-1"><i class="sq"></i><span>ПАМЯТЬ ВОЗВРАЩЕНА · 记忆已归位</span><em>ФИНАЛ</em></div>
        <h2 class="victory-title rise rise-2" id="victory-title">记忆归还</h2>
        <div class="victory-ru rise rise-2">THE MEMORY RETURNS <i>·</i> ПАМЯТЬ ВОЗВРАЩЕНА</div>
        <p class="victory-copy rise rise-3">逆位之城安静下来，钟声第一次向前走。<br/>你带回了不属于你的记忆，也带回了自己的名字。</p>
        <div class="victory-stats rise rise-4" aria-label="本次会话数据">
          <div class="vstat"><span>记忆时长 <em>ВРЕМЯ</em></span><b id="victory-time">00:00</b></div>
          <div class="vstat"><span>清除者 <em>УСТРАНЕНО</em></span><b id="victory-kills">0</b></div>
          <div class="vstat"><span>命中率 <em>ТОЧНОСТЬ</em></span><b><span id="victory-accuracy">0</span><small>%</small></b></div>
          <div class="vstat"><span>精准击杀 <em>В ГОЛОВУ</em></span><b id="victory-headshots">0</b></div>
          <div class="vstat"><span>稳定锚点 <em>ЯКОРЯ</em></span><b><span id="victory-anchors">3</span><small>/ 3</small></b></div>
          <div class="vstat"><span>记忆残值 <em>СЧЁТ</em></span><b id="victory-score">0</b></div>
        </div>
        <div class="screen-actions rise rise-5">
          <button class="btn-primary btn-primary--gold" type="button" data-action="restart">
            <span class="btn-primary__no">01</span>
            <span class="btn-primary__copy"><b>再次进入记忆</b><i>ENTER AGAIN</i></span>
            <span class="btn-primary__arrow" aria-hidden="true">→</span>
          </button>
          <button class="btn-text btn-text--light" type="button" data-action="title">
            <span class="btn-text__label">返回标题</span><em>В АРХИВ</em><span class="btn-text__glyph" aria-hidden="true">↗</span>
          </button>
        </div>
      </div>

      <div class="victory-art-caption" aria-hidden="true">
        <span class="victory-art-caption__k"><i class="live-dot live-dot--gold"></i>СИГНАЛ ВОССТАНОВЛЕН <i>·</i> 信号恢复</span>
        <span class="victory-art-caption__v">XVII · 记忆层已闭合 · 三座锚点归位</span>
      </div>
    </div>
    <footer class="frame-foot frame-foot--victory">
      <span class="frame-foot__meta">KOMA — 异界：逆位记忆 <i>·</i> ГЛАВА I — ОБРАТНЫЙ ГОРОД</span>
      <span class="frame-foot__mid">记忆不是牢笼 · ПАМЯТЬ — НЕ КЛЕТКА</span>
      <span class="frame-foot__right">СБОРКА 1.0 · 第 17 记忆层</span>
    </footer>
  </section>

  <!-- ══════════════ CONTROLS MODAL ══════════════ -->
  <section class="koma-layer layer-modal" id="modal-controls" role="dialog" aria-modal="true" aria-labelledby="controls-title" tabindex="-1">
    <div class="modal-frame modal-frame--controls">
      <header class="modal-head">
        <div class="modal-head__copy">
          <div class="kicker kicker--ember"><i class="sq"></i><span>ПОЛЕВОЕ РУКОВОДСТВО · 战地手册</span></div>
          <h2 class="modal-title" id="controls-title">操作指南</h2>
          <p class="modal-lede">十种动作，一座逆位之城。先学会不忘记，再学会活下去。</p>
        </div>
        <button class="btn-close" type="button" data-action="close-modal">
          <span>返回</span><kbd>Esc</kbd><i aria-hidden="true">✕</i>
        </button>
      </header>
      <div class="manual-grid">
        ${manualRowsHTML}
      </div>
      <footer class="modal-foot">
        <span class="modal-quote">«不要相信静止的钟。» <em>НЕ ДОВЕРЯЙТЕ ОСТАНОВИВШИМСЯ ЧАСАМ.</em></span>
        <span class="modal-foot__meta">ПОЛЕВОЕ РУКОВОДСТВО · ИЗДАНИЕ 17</span>
      </footer>
    </div>
  </section>

  <!-- ══════════════ SETTINGS MODAL ══════════════ -->
  <section class="koma-layer layer-modal" id="modal-settings" role="dialog" aria-modal="true" aria-labelledby="settings-title" tabindex="-1">
    <div class="modal-frame modal-frame--settings">
      <header class="modal-head">
        <div class="modal-head__copy">
          <div class="kicker kicker--ember"><i class="sq"></i><span>КОНФИГУРАЦИЯ СЕАНСА · 会话校准</span></div>
          <h2 class="modal-title" id="settings-title">设置</h2>
          <p class="modal-lede">校准你的感官。所有更改即时生效，并留存在这台设备上。</p>
        </div>
        <button class="btn-close" type="button" data-action="close-modal">
          <span>返回</span><kbd>Esc</kbd><i aria-hidden="true">✕</i>
        </button>
      </header>

      <div class="settings-list">
        <div class="setting-row">
          <div class="setting-info">
            <span class="setting-no" aria-hidden="true">01</span>
            <div>
              <label class="setting-label" for="set-sensitivity">鼠标灵敏度 <em>ЧУВСТВИТЕЛЬНОСТЬ</em></label>
              <p class="setting-desc">调整视角转动的速度。数值越高，转身越灵敏。</p>
            </div>
          </div>
          <div class="setting-control setting-control--range">
            <div class="range-head"><span>慢 · 0.40</span><output id="set-sensitivity-out" for="set-sensitivity">1.00</output><span>2.50 · 快</span></div>
            <input class="range" id="set-sensitivity" type="range" min="0.4" max="2.5" step="0.05" value="1" autocomplete="off" />
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <span class="setting-no" aria-hidden="true">02</span>
            <div>
              <label class="setting-label" for="set-volume">主音量 <em>ГРОМКОСТЬ</em></label>
              <p class="setting-desc">总控音乐、环境声与武器音效。建议佩戴耳机游玩。</p>
            </div>
          </div>
          <div class="setting-control setting-control--range">
            <div class="range-head"><span>静音 · 0</span><output id="set-volume-out" for="set-volume">80%</output><span>100% · 最大</span></div>
            <input class="range" id="set-volume" type="range" min="0" max="1" step="0.01" value="0.8" autocomplete="off" />
          </div>
        </div>

        <div class="setting-row setting-row--quality">
          <div class="setting-info">
            <span class="setting-no" aria-hidden="true">03</span>
            <div>
              <label class="setting-label" id="quality-label">画面品质 <em>КАЧЕСТВО</em></label>
              <p class="setting-desc">选择渲染精度与后期效果的取舍，改动即时生效。</p>
            </div>
          </div>
          <div class="quality-group" role="radiogroup" aria-labelledby="quality-label">
            <button class="quality-opt" type="button" role="radio" aria-checked="true" data-quality="cinematic">
              <span class="quality-opt__top"><span class="quality-opt__letter">A</span><span class="quality-opt__dot" aria-hidden="true"></span></span>
              <span class="quality-opt__name">电影级<em>CINEMATIC</em></span>
              <span class="quality-opt__desc">完整后期、体积光与最高细节</span>
            </button>
            <button class="quality-opt" type="button" role="radio" aria-checked="false" data-quality="balanced">
              <span class="quality-opt__top"><span class="quality-opt__letter">B</span><span class="quality-opt__dot" aria-hidden="true"></span></span>
              <span class="quality-opt__name">均衡<em>BALANCED</em></span>
              <span class="quality-opt__desc">画面表现与帧率的平衡之选</span>
            </button>
            <button class="quality-opt" type="button" role="radio" aria-checked="false" data-quality="performance">
              <span class="quality-opt__top"><span class="quality-opt__letter">C</span><span class="quality-opt__dot" aria-hidden="true"></span></span>
              <span class="quality-opt__name">性能<em>PERFORMANCE</em></span>
              <span class="quality-opt__desc">优先保证帧率与操作响应</span>
            </button>
          </div>
        </div>
      </div>

      <footer class="modal-foot modal-foot--settings">
        <button class="btn-reset" type="button" data-action="reset-settings"><span class="btn-reset__icon" aria-hidden="true">↺</span><span>恢复默认</span><em>СБРОС</em></button>
        <span class="modal-foot__hint">设置自动保存于此设备 <i>·</i> 即时生效</span>
        <button class="btn-done" type="button" data-action="close-modal">
          <span>完成</span><em>ПРИМЕНИТЬ</em><span class="btn-done__arrow" aria-hidden="true">→</span>
        </button>
      </footer>
    </div>
  </section>

  <!-- ══════════════ AMBIENT GRAIN ══════════════ -->
  <div class="koma-grain" aria-hidden="true"></div>

  <!-- ══════════════ NARROW SCREEN NOTE ══════════════ -->
  <div class="narrow-note" role="note">
    <div class="narrow-note__inner">
      <div class="kicker kicker--ember"><i class="sq"></i><span>DESKTOP ADVISED · 桌面端体验</span></div>
      <h2 class="narrow-note__title">请使用桌面端</h2>
      <p class="narrow-note__copy">本作以键盘与鼠标体验设计。<br/>请在 1280 × 720 以上的横屏桌面环境中进入异界。</p>
      <div class="narrow-note__meta">KOMA — 异界：逆位记忆 <i>·</i> ГЛАВА I — ОБРАТНЫЙ ГОРОД</div>
    </div>
  </div>

  <!-- screen-reader announcements -->
  <div class="sr-only" id="sr-live" aria-live="polite"></div>
</div>
`;

export const INTRO = { lines: INTRO_LINES };
