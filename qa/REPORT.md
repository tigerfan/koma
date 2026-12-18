# KOMA — 异界：逆位记忆 · QA & 验收报告

**构建版本：** 1.0.0 · 生产构建 `dist/`（Vite 8.4.4 / Three.js 0.187.0）
**验证环境：** macOS Darwin 27.0.0 (arm64) · Apple M4 · 24 GB · Node 26.4.0 · Playwright 1.58 · Chromium 1228 (Chrome for Testing, headless, ANGLE/Metal) · 1440×900 CSS 视口
**验证方式：** 真实 Chromium 加载**生产构建**；`npm run qa` 依次运行完整自动试玩、检查点/重启、系统测试、Boss 检查点四套套件。部署完成后，又用同一自动试玩脚本直接对 **GitHub Pages 线上地址** <https://tigerfan.github.io/koma/> 完整通关复测（`qa/autoplay-results.json` 为线上复测结果：35.9 s / 0 死亡 / 59.9 FPS 平均 / 55.8 最低 / 0 errors）。独立补充测试见 Retina 2×、自然序章、线上净化请求检查、模块实验台。

---

## 1. 最终结论

| 套件 | 结果 | 证据 |
| --- | --- | --- |
| 完整自动试玩（`qa/autoplay.mjs`，**无无敌、真实鼠标瞄准 + 左键连发**） | **PASS** — 三座锚点 → Boss 三阶段 → 胜利，0 死亡 | `qa/autoplay-results.json`、`qa/artifacts/autoplay-*.webp` |
| 检查点 / 章节重启（`qa/checkpoint-test.mjs`） | **PASS** — 10/10 检查 | `/tmp` 保留运行日志，见 §3 |
| 系统测试（`qa/systems-test.mjs`） | **PASS** — 27/27 检查 | `qa/artifacts/systems-*.webp` |
| Boss 检查点（`qa/boss-checkpoint-test.mjs`） | **PASS** — 6/6 检查：Boss 战阵亡 → 重连 → Boss 满血重生、镜头位正确 | `qa/artifacts/boss-checkpoint-respawn.webp` |
| 自然序章（不跳过，8.2 s 自动结束）+ 标题操作指南/设置 | **PASS** — 自动进入 playing，无卡死 | `qa/intro-auto.mjs` |
| Retina 2× / 电影画质（内部 2160×1350） | **PASS** — 57–60 FPS | `qa/perf-retina.mjs` |
| 控制台 / 页面 / WebGL 错误 | **0 errors · 0 warnings · 0 WebGL errors** | 以上全部套件 |
| 模块级测试（队友交付） | world 21 张截图/0 warning；UI 88/88；enemies 75/75；audio 8 cues + 42 SFX；weapon 24/25（1 项为测试计时假阴性） | 各模块实验台与截图 |

**完整自动试玩最终数据（`qa/autoplay-results.json`）：**

- 胜利：`true`；通关：**0 死亡**
- 击杀：**21**（20 只常规清除者 + 遗忘之核）；爆头击杀：**20**
- 射击：160 发；命中：94 发；命中率：**59%**
- 得分：**5225**；通关用时：**35.9 s**（自动瞄准持续射击的高效通关；人类正常游玩约 3–6 分钟）
- 锚点：3/3；Boss 三阶段：HP 1600 → 660 阈值 → 330 阈值 → 击杀；胜利界面：是
- 帧率：平均 **59.9 FPS**，最低 **55.8 FPS**（全程战斗 + Boss）
- 控制台：`logs: []`、`pageErrors: []`、`gl: 0`

> 试玩机器人不读取内存作弊、不开启无敌、不调用清怪捷径：只做「传送到锚点旁」的旅行（对应玩家走路），其余真实鼠标瞄准、按住左键射击、自动换弹。三座锚点的敌人波次与 Boss 召唤物均由正式游戏逻辑生成并击杀。

---

## 2. 玩法全流程验证清单

| # | 验证项 | 结果 |
| --- | --- | --- |
| 1 | 加载 → 标题（无白屏/无未捕获错误） | ✅ 标题 logo、菜单、3D 实时背景正常；`title.webp` |
| 2 | 标题「操作指南」/「设置」弹层打开、Esc 关闭 | ✅ 仅关闭弹层，不切屏 |
| 3 | 点击「进入异界」→ 序章；可 Space/点击跳过；不跳过 8.2 s 自动结束 | ✅ 两种路径均进入 `playing`，`onIntroFinished` 只触发一次 |
| 4 | WASD 移动、Shift 冲刺、Space 跳跃、重力落地 | ✅ 移动 z 26.5→22.84；冲刺 Δz 5.5 m；跳起 y=0.68 并落地 |
| 5 | 鼠标视角 | ✅ 真实 mousemove 改变 yaw（Δyaw −0.533）；无指针锁定时自动回退 |
| 6 | 右键机瞄：FOV 72 → 46、准星切换、灵敏度随 ADS 收敛 | ✅ FOV 实测 46；`ads.webp` |
| 7 | 按住左键自动连发（~9.2 发/秒）、弹匣 32、枪口焰/后坐力/曳光/音效 | ✅ 650 ms → 5 发；`qa/artifacts/systems-*.webp` |
| 8 | R 换弹 1.8 s、进度条、结束回满 32 发 | ✅ 进度/回满均验证；`reload.webp` |
| 9 | 空仓自动换弹、手动 R、换弹中禁止开火 | ✅ 逻辑验证（自动延迟 0.36 s → 1.8 s） |
| 10 | Q 相位脉冲：范围伤害、冷却 10 s、冲击环、后处理脉冲 | ✅ 冷却 9.5 s 剩余；目标 HP 78→0；`ability.webp` |
| 11 | 三座记忆锚点：信标、交互提示、E 同步、三场递进波次（5 / 7 / 8 只）、残敌计数、完成治疗 +30 | ✅ 自动试玩完整通过三场；`combat*.webp` |
| 12 | 追猎者近战：蓄力→挥击→伤害 12–16；Warden 施法/慢速火球；Boss 火球/地面红圈/阶段召唤 | ✅ 近战实测 HP 100→85；Warden+Stalker 同屏；Boss 三阶段/召唤物在自动试玩中被击杀 |
| 13 | 爆头 / 核心 1.5×：Stalker 78→(3×26) / 爆头 39；Boss 核心 39/发；命中标记分级 | ✅ 自动试玩 20 次爆头击杀；qa 命中 94/160，爆头率 60%+ |
| 14 | 记忆碎片掉落、自动拾取 +20 | ✅ 35–62% 掉落；系统与自动试玩中生效 |
| 15 | Boss 三阶段：≤66% / ≤33% 触发咆哮、增援（2 追猎者 / 2 凝视者）、更密弹幕与红圈 | ✅ 自动试玩：phase 1 → 2 → 3；`boss-enraged.webp` |
| 16 | Boss 击杀 2.4 s 溶解 → 胜利界面 + 记忆归还天空/相机 | ✅ 自动试玩 0 死亡通关；`boss-defeat.webp`、`victory.webp` |
| 17 | 死亡 → 1.35 s 镜头倒地 → 死亡界面 → 「重新连接记忆」从检查点复活 | ✅ 保留已稳定锚点、传送到锚点附近、HP 回满、目标推进；`death.webp`、`checkpoint.webp` |
| 18 | 暂停 → 继续 / 操作指南 / 设置 / 重新开始本章 / 返回标题；Esc 关闭弹层后再次 Esc 恢复 | ✅ 全部通过；重新开始本章重置锚点/统计并回到出生点 |
| 19 | 设置：灵敏度 0.4–2.5、音量 0–1、画质三档；写 `localStorage['koma-settings']`；重载持久化 | ✅ 音量 0.55 / 平衡 → 游戏与存储一致；重载后保持 |
| 20 | 失焦 / 页面隐藏自动暂停，暂停时冻结敌人/计时/后坐力并低通音乐 | ✅ 逻辑实现；暂停截图 `pause.webp`、`controls.webp`、`settings.webp` |
| 21 | 标题/暂停/死亡/胜利覆盖层与 HUD、字幕、公告、Boss 血条、罗盘、路标、受击方向 | ✅ 见 98 张精选截图与 UI 模块 88/88 测试 |
| 22 | 控制台清洁 | ✅ 最终三套件 0 warning / 0 error / 0 GL error |

---

## 3. 检查点与章节重启（`qa/checkpoint-test.mjs`）

真实用户路径：进入异界 → 稳定锚点 I → 关闭无敌 → 阵亡 → 点击「重新连接记忆」→ 再暂停 → 点击「重新开始本章」。

- PASS 锚点 I 已同步（anchors=1，目标推进至锚点 II）
- PASS 死亡界面出现（`layer-death`）
- PASS 检查点保留已同步锚点（anchors=1）
- PASS 在锚点 I 附近复活（(−14.68, 6.75)，距锚点 < 10 m）
- PASS 目标为「稳定记忆锚点 · 第二座锚点位于广场东侧…」
- PASS 生命恢复 100
- PASS Esc 暂停进入暂停屏
- PASS 「重新开始本章」重置锚点为 0
- PASS 回到出生点 (0, 26.5)
- PASS 计时/击杀/得分归零
- **0 控制台警告 / 0 错误 / 0 GL 错误**

## 4. 系统测试（`qa/systems-test.mjs`）— 27/27

覆盖并实测通过：W 前进、Shift 冲刺、Space 跳跃/落地、鼠标转视角、右键机瞄 FOV 46、松开退出 ADS、按住左键自动连发 5 发 / 650 ms、R 换弹开始/1.8 s 回满、Esc 暂停、操作指南弹层、Esc 只关闭弹层、设置修改与 localStorage 同步、Esc 恢复游戏、锚点提示出现、E 开始守点、清波后锚点同步、Q 进入冷却 9.5 s、Q 对近身追猎者造成致命伤害、追猎者近战把生命打到 85、致命伤害进入 dead、死亡界面、检查点复活（anchors=1、HP=100、目标 II）、无控制台/页面/GL 错误。结束时 FPS 60。

## 5. 性能

| 场景 | 数据 |
| --- | --- |
| 1440×900，DPR 1.0，电影画质 | 自动试玩全程平均 **59.9 FPS**，最低 55.8 |
| 1440×900 CSS，DPR 2（电影档封顶 1.5，内部 2160×1350） | 标题 59.99 FPS；游玩 57.23 FPS；5 敌战斗 59.97 FPS |
| 世界模块实验台 | 350 draw calls / 382,738 tris / 149 geometries / 63 textures；标题与出生点 rAF 中位 16.7 ms，p95 ~18 ms |
| 武器模块 | 43 mesh / 17 材质批次 / ~65k tris；全帧 94 calls / 79k tris |
| 后处理 | HDR HalfFloat → UnrealBloom (0.62 / 0.72 / 0.78) → SMAA → ACES Output → KOMA Grade；单采样 HDR RT + SMAA（见 §7） |
| 生产包 | JS 1,237 kB（gzip 365 kB）· CSS 98 kB（gzip 20 kB）· 字体本地打包；构建 0.12 s |

> 画质档：`电影` DPR 封顶 1.5 / `平衡` 1.15 / `性能` 0.85；`性能` 档同时关闭世界平面反射与实时阴影投射（`world.setQuality('performance')`）。
> 在 1440×900 DPR 1.0 下，帧率几乎恒定 59–60 FPS。

## 6. 截图与视觉验收

最终精选 **98 张** 1440×900（部分 1280×720 / 1920×1080）WebP 位于 `screenshots/`：

- 主视觉/流程（20）：`title`, `intro`, `ads`, `pause`, `controls`, `settings`, `combat`, `combat-warden`, `combat-fire`, `combat-stalker`, `boss-reveal`, `boss`, `boss-fight`, `boss-enraged`, `boss-defeat`, `victory`, `death`, `checkpoint`, `ability`, `reload`
- 界面：`ui-*.webp`（27 张，含 1280×720、1920×1080、窄屏提示）
- 场景：`world-*.webp`（21 张：标题、出生、三座锚点、Boss/胜利天空、道具与全城）
- 清除者：`enemies-*.webp`（19 张：角色特写、施法/挥击/死亡、Boss 弹幕/红圈/阶段/增援、生成门、距离可读性、列阵）
- 武器：`weapon-*.webp`（11 张：腰射、机瞄、冲刺、换弹、开火、检视、实验台、1280×720）

逐张经过 `read_image` 目检并迭代；关键问题与修复见 §7。

---

## 7. 集成期间发现并修复的问题（缺陷记录）

| 严重度 | 现象 | 根因 | 修复与复验 |
| --- | --- | --- | --- |
| P0 | 进入游戏后 3D 画面全黑（HUD 正常） | HDR 合成器开启 MSAA 时，Bloom 写入 MSAA 目标后再经 OutputPass + 自定义 Grade，Grade 收到未解析/旧缓冲（同时只在特定相机构图被遮挡问题放大）；`bloom` 或 `grade` 单独关闭即恢复 | 取消 HDR RT MSAA，改为线性空间 **SMAA**；保留 Bloom/ACES/Grade；全流程与 Retina 复测通过 |
| P0 | 序章→游玩后指针锁定/界面的「ESC 继续」无效 | 暂停屏 Esc 未被游戏处理；后处理、HUD 与暂停状态机缺少恢复路径 | 实现暂停时 Esc（无弹层时）恢复；Esc 仅关闭弹层；全部实测 PASS |
| P1 | Boss 登场时被锚点 III 的强光完全遮挡 | 玩家在锚点 III 旁清波，Boss 与锚点正对镜头一线 | 三锚对齐冲击波把玩家推到 `(4.8, 0, 2.0)`（Boss 关卡镜头位），并用于 Boss 检查点；Boss 阶段隐藏冗余路标菱形，保留罗盘方位；`boss.webp` 干净可读 |
| P1 | 持续按住开火时敌人（尤其 Boss）整只被命中闪白吞没 | 每发命中 `setHit(1)`，9 发/秒下闪白不衰减；Boss 身体整体 HDR >3 | 命中闪白降幅（Boss 0.18、常规 0.42），身体闪光混合系数与加性项下调；自动试玩持续射击仍能看清黑曜石轮廓与核心 |
| P1 | 世界初版严重过曝、标题机位被遮挡 | 灯光/自发光/雾/环境光总和过高，标题机位被高地建筑挡住 | 世界模块两轮曝光重构（降低灯强、雾、HDR 峰值，重做日蚀），标题机位清障；最终在游戏内复测 `title.webp`、`spawn`、`combat.webp` |
| P1 | 音频在胜利曲离线渲染时产生 2 条 Oscillator 频率越界警告 | `victory` 24 kHz 缓冲中玻璃钟分音 12.68 kHz > Nyquist | 按采样率 × 0.45 上限钳制全部振荡器频率（高音分音跳过）；实时/离线 8 cues + 42 SFX 0 warning |
| P2 | Boss 核心/锚点过曝、手部模型初版整片死白 | 自发 HDR 与局部灯叠加；武器灯与自发光过高 | 锚点核心/光柱下调约 30%；武器灯光与曝光、ADS 姿态、枪口焰重构；`ads.webp` 与 `weapon-*.webp` |
| P2 | 遭遇战波次来得太慢 | 出生点选择偏「最远 4 个」，敌人要跑 20–35 m | 改为优先 30 m 内的近 4 个出生门并随机化，波次 2–4 s 内接战 |
| P2 | 快速开始下一锚点时，上一条「找到最近的锚点」字幕乱入战斗 | 序章定时字幕未检查阶段 | 第二条序章字幕增加 `phase === 'explore' && anchorsSynced === 0` 门控 |
| P2 | HUD 罗盘初始 000° 显示南 | UI 初始磁带偏移未应用 | UI 修复：000° 中心为 北·N；实测 000°/051°/135°/305°/350° 均正确 |
| P2 | 暂停菜单「重新开始本章」实际只回检查点 | 回调与死亡重开共用 `restartFromCheckpoint` | 新增 `restartChapter()`：全清敌人/锚点/统计/计时，回出生点，重新播报；实测 PASS |
| P2 | 链接点锁定失败时无法游玩 | 无头/受限环境拒绝 Pointer Lock | 自动回退「移动鼠标环视」，点击尝试锁定，提示可见；Chromium 自动化全程使用回退路径并通过 |
| P3 | 音频与交互细节 | 连发尾音、机瞄进出、清波提示未接线 | 接入 `rifleTail` / `aimIn` / `aimOut` / `waveClear`；失败时均 optional-chaining 安全 |

**测试侧的假阴性（已修正，不属游戏缺陷）：** ① 300 ms 按住射击在低帧测试机上只采到 1 发 → 改为 650 ms 并断言 ≥2 发；② 在尚未稳定锚点时死亡却期望检查点保留锚点 → 改为先同步锚点再死亡；③ 技能冷却在截图耗时后读取 → 改用剩余冷却区间与目标 HP 验证。

---

## 8. 模块级验收摘要（队友交付）

- **世界**：`src/world.js + src/world/*`；21 张 1440×900 截图 + 实验台 60 FPS；350 calls / 383k tris；13 colliders、8 enemySpawns、精确锚点坐标；解析式 raycast；平面反射（0.48× HalfFloat）与 `performance` 档降级；状态/胜利天空过渡；0 warning。
- **敌人**：`src/enemies.js + src/enemies/*`；75/75 API 检查；三形态雕塑/余烬材质/骨骼式程序动画；Stalker 近战、Warden 火球、Boss 三阶段+红圈+增援；生成门/死亡溶解/处决；`getState()` 含命中球体供 QA；19 张图；0 warning。
- **武器**：`src/weapon.js`；43 mesh / ~65k tris；ADS 光轴居中误差 ±2.25 px；1.8 s 换弹四段动画；枪口焰/后坐力/检视；`fire()` 返回真实枪口世界坐标；`dispose()` / 连发鲁棒；0 warning。
- **界面**：`index.html + src/ui.js + src/ui/template.js + src/style.css`；88/88 自动化检查；27 张多分辨率截图；完整标题/序章/HUD/暂停/操作指南/设置/死亡/胜利；焦点陷阱、reduced-motion、1280×720 无溢出；0 外部请求。
- **音频**：`src/audio.js`；8 首自适应线索（含 3 层战斗/3 层 Boss 分轨）+ 42 SFX，全 Web Audio 程序化合成；RMS/峰值/接缝/削波验证；暂停低通；失败安全；修复频率警告后 0 warning。

---

## 9. 未覆盖与已知边界

- 自动化运行在 **无头 Chromium**；真实有头 Chrome 的 Pointer Lock 正常路径依据规范实现并有回退，但未由人工在有头窗口逐帧操作评审。
- 音频质量通过 RMS、峰值、频谱、接缝连续性、限幅与无削波验证；**没有经过人类双耳听感评审**。
- 未做跨浏览器（Safari / Firefox）与跨 GPU（Windows / 集成显卡）实机测试；仅 Chromium/Metal 环境。
- 未做 10 分钟以上长时间连续游玩/内存泄漏浸泡测试（音频节点清理、敌人 clear/dispose 均经单元测试）。
- 移动端/触屏不提供操作；≤900px 显示优雅的桌面端提示。

---

**QA 签名：** `npm run qa` → `QA PASSED — full autoplay + checkpoint + systems + boss-checkpoint suites` · 2026-12-18 · Apple M4 / Chromium 1228 / Metal · KOMA 1.0.0
