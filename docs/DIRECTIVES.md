# 用户指令总台账（唯一真实源 · 原话照抄）

> **本文件是项目里用户需求的唯一权威来源。** 与本文件冲突的任何代码注释、旧文档、任务书，都以本文件为准。
> 只允许追加/更新状态，**不允许删除条目**（用户 2026-12-06：「我上面说的所有话都不能落下」「不能落下」）。
> 执行器（neon）每轮开工第一件事：读 `docs/00-INDEX.md` → 读本文件 → 读 `docs/STATE.md`。

状态图例：`✅ 已实现（commit）` / `🟡 进行中（车道名）` / `⏳ 待做` / `🚫 已被后续指令取代（不删，保留原话）`

---

## A. 场景与美术基准

**A1** ✅ 「帮我找到 seer observatory 项目 在里面做一个新场景 模仿这几张图片 基础资产可以用腾讯 api 生成（先用 seedream 生成单张图片我审核）场景设计开发用 neon 看图做。做的是赛尔号海洋星 模仿洛克王国 3d 场景 风格化的 3a 大作」
— 场景 ID `ocean-star`，代码 `src/game/ocean-star.ts` + `src/render/ocean-star.ts`。

**A2** ✅ 「对这张图遵从度最高」— 指 REF1（水上珊瑚浅滩）。

**A3** ✅ 「不是让你重新生成图片了已经。我发的几张图就是标准参考图」
— 用户的图 = 唯一参考，不再自造概念图。

**A4** ✅ 「你已经不能负责生成图片了 只能我给你图片你去生成3d资产」
— Hermes（调度方）不生成任何图片；只把用户给的图切成单件后送 Tripo 生成 3D。

**A5** ✅ 「记住 这四个图片是我们遵循的唯一参考图 场景标准 尤其第一张图 占比权重最大 跟我确认」
— 落库 `docs/OCEAN-STAR-REFERENCE.md`：REF1 50% / REF2 25% / REF3 15% / REF4 10%；图片 `docs/reference/oceanstar/REF1..REF4-*.jpg`。

**A6** ✅ 「保存好图片和文档写入项目」— 图片、REFERENCE、GOAL 均已提交（`7c93a5d`）。

**A16** ✅ 「我觉得原神的画风画质更好 可以模仿原神风格画质」
— 画风基线改为二次元卡通渲染（2–3 阶 ramp、冷紫阴影、柔和高光、边缘光、手绘感贴图、分层雾与空气透视、ACES + 轻 bloom、风格化焦散、风吹植被、稀疏粒子）；版式/地标仍以 REF1 为准。见 `OCEAN-STAR-REFERENCE.md` §5。

**A17** ✅ 「还记得参考图做得多好吗 为什么画质做那么差」
— 诊断落库 `docs/OCEAN-STAR-QUALITY-GAP.md`（资产单图转 3D 上限 / 材质纯色 / 阴影 AO 未开 / 无后处理 / 密度与构图不足），并给出追赶顺序。

**A18** ✅ 「这些你都可以试试 以及网上优质免费素材也可以下载采用 模型不能质量太低了 但是也别滥用api生成素材 一次生成超过10个肯定要跟我确认」
— 允许 CC0 免费素材（Poly Haven / ambientCG / Quaternius / KayKit / three.js examples），登记 `THIRD_PARTY_NOTICES.md`；
  Tripo 单批 ≤10 个可自行生成，**超过 10 个必须先问用户**。任务书 `GOAL-QUALITY.md`。

**A19** ✅ 「还有就是 你确定这样一个场景是neon high做的不是dsflash做的吗 太垃圾了吧 技术到底用对了吗 为什么庞镇可以做那么好」
— 已核对并回复：场景骨架为 neon-medium，接资产与重构为 neon-high，画质迭代此前未开始；技术诊断见 `OCEAN-STAR-QUALITY-GAP.md`。

**A20** 🚫 「不用移植庞镇 就看看用了什么技术 webgl啥的都用了吗」— 已被 A24 取代（本人后续允许复刻复用）；此处保留原话。
— **不移植庞镇代码**；只参考其技术清单（WebGL2 + three r187、shadowMap PCF、onBeforeCompile 25 处、ShaderMaterial 18 个文件、InstancedMesh 14 个文件、PMREM 22 个文件、Worker、meshopt）。

**A21** ✅ 「地形是可以参考开源项目优质源码的。用好看的材质和地形」
— 允许 MIT/CC0 开源地形与材质实现（three.js `webgl_geometry_terrain` / `webgl_shaders_sky` / `Water`、simplex-noise、triplanar 多层混合、CC0 PBR 贴图）；要求真高度场 + 高度坡度混合 + macro variation + detail normal + 焦散湿边 + 天空穹顶与三层雾 + 地形分块 LOD + KTX2。见 `GOAL-QUALITY.md` §1.5。

**A22** ✅ 「这两张也可以作为参考图 保存。因为这两张3d感更强」
— 已存 `docs/reference/oceanstar/REF5-underwater-3d-lite.jpg`、`REF6-underwater-3d-clear.jpg`，并在 `OCEAN-STAR-REFERENCE.md` §6 规定：版式/地标仍以 REF1 为准，REF5/REF6 用来校准**体积感与材质分层**（块面倒角、气孔内阴影、珊瑚圆柱明暗、沙地颗粒），不得把场景刷成深蓝水下。

**A23** ✅ 「注意是海底的场景 所以你现在做的场景其实也是错的」
— 场景世界观纠正为**海底**：无天空/云，上方为水面穹顶（波纹 + 透过水面的光），主光自水面 downward，体积光束 + 水下散射 + 青蓝雾化衰减；湿沙 + 流动焦散；悬浮微粒/气泡/鱼群/海草摆动；颜色按 REF5/REF6 的青蓝基调，暖色只作地标点缀；版式与 8 地标仍按 REF1。见 `OCEAN-STAR-REFERENCE.md` §7。

**A24** ✅ 「可以照抄复刻的直接拿过来用」
— 允许直接从自有项目 web3A（庞镇）复刻/改编可复用系统：高度雾（`fogRig`）、接触阴影（`contactShadow`）、环境粒子（`ambientParticles`）、
  远景山脊（`distantMountains`）、水面（`pondWater`）、地面材质分层（`ground`）。源码副本已入库 `docs/reference/port-source/web3A/`（不参与构建），
  改编后须在 README 与 `THIRD_PARTY_NOTICES.md` 标注来源与改动。同时允许直接采用 MIT/CC0 的开源实现。

---

## B. 资产与生成纪律

**B1** ✅ 「最多20个资产 你挑选这个场景最常用最必须的 去用腾讯api借助Tripo生成 然后就开始用neon（最低也用high档位）开始开发海洋星场景」
— 已生成 20 件（21 次调用、630 积分），清单见 `docs/OCEAN-STAR.md`；`public/models/oceanstar/` 2.5 MB（draco）。

**B2** ✅ 「我搞了资产图 你试试让neon裁切这些图片分割成若干个单个资产图 这个过程是不需要用生图模型的 我审核单个资产你再继续用3d生成模型」
— 纯程序化切图（PIL/NumPy/SciPy，未调用生图模型），81 件单件资产 + `manifest.json` + 编号审核拼图，7 条机器验收全过；分支 `oceanstar-assets` commit `a2af19f`。

---

## C. 项目结构与 UI

**C1** ✅ 「而且ui能不参考别的代码的吗 那些都是垃圾 我建议你删掉那些场景」
**C2** ✅ 「除了主人公有个模型 别删掉 复用」
**C3** ✅ 「全删 现在只留我们自己目前在做的场景 赛尔模型留着复用」
**C4** ✅ 「旧流程删呀」
— 已删除 space / cabin / dock / scan / archive / ocean-deep / 四星球星域 / 旧 HUD；保留并复用 `public/models/seer-express.glb` + `seer.glb` + `src/render/robot.ts`；海洋星独立 UI `src/ui/ocean-star/`；入口直进海洋星。commit `a286df4`，线上 `openfolio.uk/seer/`。

**C5** 🟡 「还有就是页面按钮 ui 尽量用透明化高级精致的设计去搞 白色透明 不要用其它审美的按钮 文字也是」
— UI 统一为**白色半透明玻璃拟态**：`backdrop-filter: blur()` + 白色低透明度底（约 rgba(255,255,255,.12–.2)）、
  1px 白色细边（rgba(255,255,255,.35)）、克制的外阴影与内高光、圆角一致、字色白色（正文 rgba(255,255,255,.92)、次要 .72）；
  禁止彩色实心按钮、渐变色块、emoji 图标、花哨描边。所有按钮/文字/面板（含加载界面、提示条、错误提示）同一套 token，
  集中在 `src/ui/ocean-star/theme.ts`，并断言无硬编码色值散落。

---

## D. 质量与迭代方式

**D1** ✅ 「neon要反复对照修改场景呀 场景光照 啥的 材质 都要好好修正」
— 任务书 `GOAL-ITERATE.md`：≥4 轮自审循环、同机位截图、`round-<n>-cmp.png` 左右对照、光照/材质/配色/纵深逐项清单 + 机器断言。

**D2** ✅ 「你用的技术有点差 我们做庞镇用的是啥技术」
— 技术基线写入 `GOAL-ITERATE.md`：EffectComposer + ACES + Bloom + SMAA、屏幕空间描边 + 边缘光、接触阴影/AO、KTX2/meshopt、沙地焦散 + 体积光 + 三层雾、InstancedMesh + LoD。

**D3** ✅ 「对的 也可以让neon思考一下用什么技术 针对我们项目来说」
— 迭代第一步做技术选型自评，写 `docs/OCEAN-STAR-TECH.md`（2–3 套候选逐套列可达成项/移动端代价/复杂度/风险，明确不需要什么，给最终选择与理由）。

**D4** 🟡 「为什么初始一直有一个这样的机器人占位 这个太丑了 能删吗 其它资产也是 不要有任何占位操作 就直接加载最终态 太丑给用户看到体验很差」
— 要求：删掉 `primitiveRig()` 与所有程序化占位/替换逻辑；主角 + 20 件 glb 全部就绪后一次性 reveal；加载期间只显示成品级加载界面（进度 + 重试）；失败不许退回可见占位；e2e 等 ready 事件并断言画面内无 primitive 节点。车道 `lane-iterate2`（Mac）。

**D5** 🟡 「做的审核和迭代 都让neon看 neon自己写文档做迭代 而不是你（dsflash）做迭代 你只负责调度驱动」
— 分工固定：视觉审核/迭代/迭代文档全部由 neon 完成；Hermes 只派单、跑机器门禁、搬产物、部署。已写入 skill `seer-observatory-dev` 与两份 GOAL。

**D6** ⏳ 「你试试一定就是 生成精美画质的思路 思路让neon来提供 就是如何步步拆解提示词指导agent开发出接近原神画质的场景 而且是能符合我们的参考图 让它提供提示词再写入文档丰富文档」
— 由 neon 自己产出**画质达成方法论 + 提示词体系**，写进 `docs/OCEAN-STAR-LOOK-PROMPTS.md`，内容至少包括：
  ① 从参考图拆解到渲染要素的步骤（版式→体块→材质→光照→后处理→构图）；
  ② 每一层的**可复用提示词模板**（给后续 agent 直接照抄执行，不是给人看的散文）；
  ③ 每个模板对应的**机器可验证判据**（截图/像素/比例/色相断言）；
  ④ 与 REF1–REF4 的对应关系表（哪条提示词对齐哪张图的哪个区域）；
  ⑤ 失败案例库（试过但更糟的做法 + 原因），防止后续 agent 重复踩坑。

---

## E. 工程与协作

**E1** 🟡 「而且这个项目可以放在mac上开发验收 服务器仅仅做部署会快一些的哦」
— 开发/验收在 Mac（`~/wb-oceanstar`，18 核，`caffeinate -i` 防睡眠）；服务器只合并 + `scripts/ci-deploy.sh` + HTTP 冒烟。

**E2** ✅ 「以后用git同步不就行了吗你」
— 服务器 ↔ Mac 一律走 git（`origin` = github.com/zhangsscc99/seer-observatory），不再用 rsync 搬文件。

**E3** ✅ 「对对 然后项目里记得用一个统一的文档入口 唯一真实的源」
— `docs/00-INDEX.md` 为唯一入口；本文件 `docs/DIRECTIVES.md` 为需求唯一真实源；`docs/STATE.md` 为当前状态唯一真实源。

**E4** ✅ 「我上面说的所有话都不能落下」「不能落下」
— 本文件收录全部原话，且**只增不删**；被取代的条目降级为 🚫 但仍保留原话与原因。

**E5** ✅ 「记住 我们的项目不能永medium 最低用high」（原话有笔误：不能“用”medium）
— 本项目所有 agy 车道**最低 `gemini-4-neon-high`**；禁止 `neon-medium` / `neon-low` / `hydrogen` / `flash` / `carbon`。
  历史例外仅限第一阶段骨架（`neon-medium`），此后一律 high；需要更高质量时用 `neon-xhigh`。

---

## 已被后续指令取代（保留原话，不执行）

- 🚫 「先用 seedream 生成单张图片我审核」— 被 A3/A4 取代：用户提供图片，Hermes 不再生成图片。
- 🚫 「基础资产可以用腾讯 api 生成」中的“生成图片”部分 — 被 A4 取代；腾讯 API 仅用于图 → 3D。
- 🚫 旧的多星球/太空飞行/瞭望舱玩法 — 被 C1–C4 取代：全部删除。

**A25** 🟡 「很多石头的质感材质不行 以及从下往上看水面贴图感很强 注意这是在水下呢」「还有就是 这个地面地形 不高质量」「还有就是梯子间有间隙 最好是一体成型自然」
— 手机真机截图见 `docs/reference/oceanstar/feedback/2026-12-06-phone-live.jpg`。四项必修：
  ① 石头（程序化巨石与岩块）质感：低模纯色块面 → 需要真实岩石分层/法线细节/曲率暗部/边缘磨损/尺寸变化，禁止"水晶块"观感；
  ② 水面穹顶：贴图感过强（像天空云图）→ 必须读作"从水下看水面"（Snell 窗、折射扭曲、明暗流动的光带、深度渐变），禁止云/天空图案；
  ③ 地形质量：地面高度与材质变化单调、焦散呈网格裂纹感 → 需要多尺度高度细节、沙纹、碎石细节散布、焦散打散成流动斑块；
  ④ 台阶/梯级之间有空隙 → 要一体成型、自然过渡（台阶与台地/岩体无缝衔接，无可见缝隙与浮空边）。
