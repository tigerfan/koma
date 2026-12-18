# 异界：逆位记忆 · KOMA — INVERTED MEMORY

> 这是一座由昏迷者记忆筑成的城。你醒来的地方，不是现实。

一款以俄罗斯科幻电影《异界 / KOMA》（2020）中的「记忆空间」为灵感的**电影化第一人称射击游戏**。
整个体验——场景、角色、武器、界面、音乐与音效——均为原创并实时生成，不含任何电影素材或外部美术/音频资源。

> ### ▶ 在线试玩：<https://tigerfan.github.io/koma/>
> GitHub 仓库：<https://github.com/tigerfan/koma> · 建议桌面端 Chrome / Edge、1440×900 或更高分辨率、佩戴耳机（首次点击后开启声音）。
> 本地生产构建同样在运行：<http://127.0.0.1:4173/>。

[![在线试玩](https://img.shields.io/badge/▶_PLAY_ONLINE-tigerfan.github.io%2Fkoma-ff6b25?style=for-the-badge&labelColor=0b1417)](https://tigerfan.github.io/koma/)

![标题画面](screenshots/title.webp)

---

## 一分钟上手

| 操作 | 按键 |
| --- | --- |
| 移动 | `W` `A` `S` `D` |
| 视角 | 鼠标 |
| 射击 | 鼠标左键（按住连发） |
| 瞄准 | 鼠标右键 |
| 换弹 | `R` |
| 冲刺 | `Shift` |
| 跳跃 | `Space` |
| 与记忆锚点同步 | `E` |
| 相位脉冲（范围冲击） | `Q` |
| 暂停 / 释放鼠标 | `Esc` |

**目标**：逆位之城正在崩塌。跟随金色信标，找到三座**记忆锚点**，靠近后按 `E` 稳定它，
击退被信标引来的**清除者**。三座锚点全部对齐后，城市心口的「**遗忘之核**」将会苏醒——击碎它暴露的灼热核心，
重写最后一段记忆。

- 清除者有两种常规形态：贴地突进的 **追猎者**，以及悬浮施法的 **凝视者**。
- 爆头（以及命中 Boss 暴露的核心）造成 **1.5 倍**伤害。
- 击败清除者会掉落可回复稳定度的 **记忆碎片**；每稳定一座锚点也会回复 30 点稳定度。
- `Q` 相位脉冲可清除 11 米内的敌人并打断它们的攻击，冷却 10 秒。
- 死亡后可从最近的记忆锚点重新连接，而不是从头开始。

---

## 为什么说它「3A」？

- **一座完整、可通关的电影化关卡**：标题 → 可跳过的记忆传输序章 → 探索 → 三场递进式锚点防守战 → 分阶段的 Boss 战 → 胜利结算 / 死亡与检查点重连。
- **原创的「逆位之城」**：程序化构建的湿裂广场、倒悬与倾斜的城市群、破碎高架、漂浮岩岛、巨大的黑色日蚀与裂开的纪念塔，
  所有几何、材质、纹理与天空着色器都在引擎内实时生成。没有通用素材包，没有方正灰盒。
- **可读且可怕的清除者**：追猎者、凝视者与「遗忘之核」拥有独立的多部件雕塑、余烬裂纹、核心、触须/碎片环、
  生成门、受击闪白、碎裂/溶解死亡、弹道与地面裂隙预警。
- **手感扎实的第一人称武器**：ПМ-7 «ЭХО» 脉冲步枪与双手第一人称模型——分层金属/搪瓷、管线、发光电池、
  西里尔铭文、机械瞄具、后坐力弹簧、换弹动作、枪口焰、曳光与命中反馈；右键进入机瞄。
- **完整的 HUD 与过场语言**：电影化标题、动态准星、命中/击杀标记、目标与罗盘、3D 信标、Boss 血条、方向受击指示、
  低生命红晕、镜头抖动、伤害/冲刺/落地 FOV 与镜头晃动、无线电字幕与阶段播报。
- **自适应的原创配乐与 50+ 合成音效**：Web Audio 实时合成的深海氛围、弓弦金属、心跳、合唱、战鼓与 Boss 主题，
  按探索 / 战斗 / Boss / 胜利 / 死亡切换；枪声、换弹、脚步、敌人、环境与界面音效均为程序化合成。
- **电影级后处理**：HDR 泛光、ACES 色调映射、冷暖分离调色、色差、水平光晕、24fps 胶片颗粒、暗角、受击红边、
  低生命心跳、相位冲击环与胜利暖调。
- **可访问性与稳定性**：完整设置（鼠标灵敏度、主音量、画质档位，本地持久化）、操作指南、暂停、失焦保护、
  指针锁定失败时的鼠标拖拽回退、检查点续玩、响应式 16:9/16:10 布局。

---

## 画面

> 以下截图均由 Playwright 在真实构建产物中自动游玩截取；更多截图位于 [`screenshots/`](screenshots/)。部分模块特写（`ui-*` / `world-*` / `enemies-*` / `weapon-*`）来自各自的独立实验台。

| | |
| --- | --- |
| ![标题](screenshots/title.webp) | ![战斗](screenshots/combat.webp) |
| ![Boss](screenshots/boss.webp) | ![胜利](screenshots/victory.webp) |

更多精选（共 98 张，全部位于 [`screenshots/`](screenshots/)）：[序章](screenshots/intro.webp) · [机瞄](screenshots/ads.webp) · [追猎者 / 凝视者战斗](screenshots/combat-warden.webp) · [开火瞬间](screenshots/combat-fire.webp) · [Boss 揭示](screenshots/boss-reveal.webp) · [Boss 二阶段](screenshots/boss-fight.webp) · [Boss 狂暴](screenshots/boss-enraged.webp) · [Boss 击破](screenshots/boss-defeat.webp) · [死亡](screenshots/death.webp) · [检查点重连](screenshots/checkpoint.webp) · [暂停](screenshots/pause.webp) · [操作指南](screenshots/controls.webp) · [设置](screenshots/settings.webp) · [相位脉冲](screenshots/ability.webp) · [换弹](screenshots/reload.webp) — 以及 `ui-*`（27 张界面）、`world-*`（21 张场景）、`enemies-*`（19 张清除者）、`weapon-*`（11 张武器）。

---

## 启动

环境：Node.js 20+（本项目在 Node 26 / Apple M4 上开发），现代桌面 WebGL 2 浏览器。

```bash
# 1. 安装依赖（已安装可跳过）
npm install

# 2. 开发模式（热更新）
npm run dev
# → http://127.0.0.1:4173/

# 3. 生产构建 + 本地预览
npm run build
npm run preview
# → http://127.0.0.1:4173/
```

本地生产构建当前已在后台运行于 <http://127.0.0.1:4173/>（由 `npm run preview` 提供）。若需重新启动：

```bash
npm run build
nohup npm run preview > /tmp/koma-preview-4173.log 2>&1 &
```

若想修改代码，可在另一个端口使用 `npm run dev -- --port 5173`（开发热更新）。

### 部署到 GitHub Pages

`main` 分支保存源码与文档；在线试玩由 `gh-pages` 分支上的 `dist/` 构建产物提供（仓库 Settings → Pages → Source: `gh-pages` / root）。更新部署：

```bash
./scripts/deploy-pages.sh
```

脚本会执行 `npm run build`，把 `dist/` 复制到临时目录、生成 `.nojekyll` 并推送到 `gh-pages` 分支。

> 若浏览器未自动启用音频：请先点击画面任意位置；音乐与音效通过 Web Audio 实时合成，全部在本地运行，无需联网。
> 首次进入请允许指针锁定；若浏览器拒绝，游戏会自动回退为「移动鼠标即可环视」模式。

### 画质与性能

设置中可选 `电影 / 平衡 / 性能` 三档（影响渲染分辨率）。默认「电影」在 Retina 屏上以最高 1.5× 像素比渲染，
含 4× MSAA HDR 缓冲与泛光。若帧率偏低，请切换「平衡」或「性能」。推荐 1440×900 及以上、支持 WebGL 2 的独立/ Apple Silicon GPU。

---

## 技术栈与结构

- **Three.js 0.187** + **Vite 8**，零 UI 框架的 Vanilla ES Modules。
- 自研后处理链：`RenderPass → UnrealBloomPass → SMAA（线性空间）→ OutputPass (ACES) → KOMA Grade Shader`（HDR HalfFloat；避免 MSAA 与自定义调色链的缓冲冲突）。
- 自研敌人 AI / 弹道 / 命中球体 / Boss 阶段状态机；自研第一人称武器动画与相机弹簧。
- 所有纹理与材质由 Canvas 2D / GLSL 运行时生成；所有音乐与音效由 Web Audio 实时合成。
- 字体自托管：`Unbounded` / `Manrope` / `JetBrains Mono`；中文使用系统宋体/苹方回退。
- 无外部运行时请求；构建产物可离线运行。

```
index.html                页面外壳 + 静态启动幕
src/main.js               Boot、渲染器、模块装配、错误兜底
src/game.js               完整玩法状态机、玩家、武器逻辑、锚点波次、Boss、HUD 同步、QA 钩子
src/enemies.js + enemies/ 清除者模型、材质、AI、弹道、Boss 与事件
src/world.js + world/     逆位之城：天空、日蚀、广场、倒悬城市、纪念塔、记忆锚点、粒子与灯光
src/weapon.js             ПМ-7 «ЭХО» 第一人称武器、手臂与动画
src/ui.js + ui/ + style.css   全部界面、HUD、标题、过场、暂停、设置、结算
src/audio.js              自适应配乐与音效引擎
src/post.js               后处理与调色
qa/                       Playwright 全流程自动试玩、截图与性能/控制台检查
scripts/deploy-pages.sh   生产构建 → gh-pages 分支的一键部署脚本
ARCHITECTURE.md           美术圣经、坐标布局与模块契约
```

### 自动化 QA

```bash
npm run qa
```

`npm run qa` 会构建生产包，并依次运行：

1. **完整无作弊自动试玩**（`qa/autoplay.mjs`）：真实移动鼠标瞄准、按住左键射击、打完三座锚点的全部波次与 Boss 三个阶段直到胜利；不开启无敌。
2. **检查点与章节重启**（`qa/checkpoint-test.mjs`）：稳定锚点后死亡 → 从检查点复活；暂停菜单重开本章。
3. **系统测试**（`qa/systems-test.mjs`）：移动/冲刺/跳跃、鼠标视角、机瞄、连发、换弹、相位脉冲、暂停/操作指南/设置持久化、敌人近战伤害、死亡与检查点。
4. **Boss 检查点**（`qa/boss-checkpoint-test.mjs`）：在 Boss 战中阵亡 → 从 Boss 检查点重连 → Boss 满血重生。

结果记录在 [`qa/autoplay-results.json`](qa/autoplay-results.json)，完整验收报告见 [`qa/REPORT.md`](qa/REPORT.md)。注意：脚本使用本机缓存的 Chromium，若路径不同可通过 `KOMA_CHROME=/path/to/chrome` 指定。

**最终实测（含 GitHub Pages 线上复测）**：直接对 <https://tigerfan.github.io/koma/> 完整自动通关——**0 死亡**、21 击杀（20 次爆头）、命中率 59%、得分 5225、35.9 秒；平均 **59.9 FPS**（最低 55.8），**0** 控制台错误/警告、0 失败请求。Retina 2× 屏（渲染 2160×1350）下 57–60 FPS。


---

## 实测数据（Apple M4 / 24 GB / Chromium 1228 Metal）

| 项目 | 结果 |
| --- | --- |
| 完整自动试玩（真实瞄准/射击，无无敌） | 胜利；0 死亡；21 击杀；20 爆头；命中率 59%（94/160）；得分 5225；35.9 s |
| 平均 / 最低帧率（1440×900，1× DPR） | **59.9 / 55.8 FPS**（战斗 + Boss 全程） |
| Retina 2× 屏（画质=电影，内部 2160×1350） | 57–60 FPS |
| 场景规模 | ≈ 350 draw calls / 383k triangles；149 geometries / 63 textures（世界实验台实测） |
| 控制台 | 0 errors / 0 warnings / 0 WebGL errors（最终三套 QA + 标题/设置/Retina 测试） |
| 生产包 | JS 1.24 MB（gzip 365 KB）、CSS 98 KB（gzip 20 KB）；字体与全部内容随构建打包，可离线运行 |

### 已知边界

- 桌面端优先：需要 WebGL 2 的现代浏览器；窄屏（≤900px）会显示桌面端提示，不提供触屏操作。
- 指针锁定：正常浏览器中点击画面进入鼠标锁定；若浏览器拒绝（如部分无头/嵌入式环境），游戏自动回退为「移动鼠标环视」并给出点击锁定提示。
- 音频：受浏览器自动播放策略限制，需首次点击/按键后才会初始化；配乐在后台拼接生成（数秒内就绪），期间播放氛围垫音。
- 无头截图在极重帧下偶发空白画布是 Chromium 的已知截图时序问题，不是游戏渲染错误；人工浏览器游玩不受影响。
- 截图与试玩为自动化无头 Chromium 证据，音频电平/频谱经过仪器验证，但未经过人类双耳听感评审。

---

## 创作说明

- 灵感来自阿格诺夫执导的俄罗斯电影《异界 / KOMA》（2020）中「由昏迷者记忆共同构建、物理法则失效的奇幻空间」，
  以及其中的「清除者」设定。本作是原创的同人式互动致敬：没有使用电影片段、剧照、角色形象、标识或原声，
  剧情、场景、角色造型、武器、音乐与界面均为本项目原创。
- 世界名称、地标与文案（「逆位之城」「记忆锚点」「遗忘之核」「灯塔」等）为游戏原创叙事。
- 致谢：所有参与本项目的世界、界面、武器、敌人与音频构建者；以及 Three.js、Vite、Playwright 开源社区。

> **KOMA // 记忆不是牢笼。不要遗忘。**
>
> 在线试玩：<https://tigerfan.github.io/koma/> · 源码：<https://github.com/tigerfan/koma>
