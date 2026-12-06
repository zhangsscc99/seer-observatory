> **开工必读顺序（唯一真实源）**：`docs/00-INDEX.md` → `docs/DIRECTIVES.md`（用户原话）→ `docs/STATE.md` → 本任务书。
> 任务书与 DIRECTIVES/REFERENCE 冲突时，以前两者为准。每轮结束更新 `docs/STATE.md` 并回填本任务书完成项。

# GOAL（第三阶段）— 反复对照 REF1 迭代：光照 / 材质 / 配色 / 沙地与远景

> 用户原话（2026-12-06）：
> 「neon要反复对照修改场景呀 场景光照 啥的 材质 都要好好修正」
>
> 这轮不是加功能，是**把画面修到像 REF1**。必须多轮自审，每轮都拿自己截的图和 REF1 并排比。

## 唯一的评判基准

`docs/OCEAN-STAR-REFERENCE.md`：REF1 权重最高（50%），REF2 25%，REF3 15%，REF4 10%。
**每一轮的第一件事是把 `docs/reference/oceanstar/REF1-coast-highest-weight.jpg` 打开看，再打开自己上一轮截图，逐项列出差异。**

## 技术基线（照庞镇 `/www/web3A` 的工业级做法，同 three r187，不换引擎）

用户反馈「你用的技术有点差」，要求向庞镇看齐。以下必须落实，不是可选项：

1. **后处理链**：`EffectComposer` + ACES Filmic 色调映射 + `UnrealBloomPass`（低强度）+ SMAA/FXAA；可选 SSAO。
   移动端要能在 DPR≤2 下跑，后处理开关按画质档位降级。
2. **风格化着色**：屏幕空间描边（后处理 Sobel 或反向外扩法线）+ 边缘光（rim light），替代现在纯平涂色块。
3. **接触阴影 / AO**：角色与岩块脚下必须有接触暗影（烘焙 AO 贴片或实时软阴影），物体不许"浮"在沙上。
4. **贴图与压缩**：纹理走 KTX2/Basis（`KTX2Loader`）+ glb 走 meshopt/draco；`public/models/oceanstar/` 体积仍 ≤14MB。
5. **水/沙/光**：沙地焦散（滚动的 caustic 贴图或程序化噪声）+ 体积光束（体积光贴片或屏幕空间 god rays）+ 近中远三层雾。
6. **性能工业化**：珊瑚/海草/蘑菇/海星走 `InstancedMesh` + 距离 LoD；目标 draw calls ≤320、三角面 ≤700k、
   移动端 p95 帧 ≤22ms（headless 不作数，用真机指标或同机降级实测并写清口径）。
7. **参考素材归档**：REF1–REF4 与 Tripo 预览图已在 `docs/reference/oceanstar/`，每轮改动先在文档里引用具体图区。

## 0. 用户追加硬要求（2026-12-06，最高优先）

> 「为什么初始一直有一个这样的机器人占位 这个太丑了 能删吗 其它资产也是 不要有任何占位操作 就直接加载最终态 太丑给用户看到体验很差」

- **彻底删除所有占位（placeholder / fallback 可见物）**：
  - `src/render/robot.ts` 的 `primitiveRig()` 程序化机器人不得再出现在画面里；
  - `src/render/ocean-star.ts` 里 `procedural placeholders`（8 锚点占位、道具批次占位、`hideProcProp` 那套"先占位后替换"）**全部移除**；
  - 加载失败时**不允许**退回可见占位，只允许重试（带进度/重试按钮的加载界面），失败就停在加载界面并提示。
- **必须先加载完再显示**：主角 `seer-express.glb` + 20 件场景 glb 全部就绪后才切入场景（一次性 reveal），
  加载期间用一屏**成品级加载界面**（与海洋星风格一致，进度百分比 + 提示文案），不要露出半成品画面。
- 截图与 e2e 的等待条件改成"等 ready 事件"，不再是 `waitForTimeout(200)`；断言：
  - 场景内**不存在**任何 primitive 机器人节点（按名字/材质断言）；
  - 首帧可见时 `heroSource === 'express'` 且 `glbs === 20/20`；
  - 加载界面在 ready 之后不可见。

## 技术选型由 neon 自己决定并给理由（用户原话：「也可以让neon思考一下用什么技术 针对我们项目来说」）

开工第一步先做**技术选型自评**，写进 `docs/OCEAN-STAR-TECH.md`：

1. 列出 2–3 套候选渲染方案（例如：A 纯前向 + 少量自定义着色器；B EffectComposer 后处理链 + cel/outline；
   C 部分预烘焙光照贴图 + 实时补充光），逐套写：能达成 REF1 的哪几条、移动端代价、实现复杂度、风险。
2. 明确本项目**不需要**什么（例如 3DGS splat 只适合实拍重建的庞镇2，我们这个风格化低模场景不需要；写清理由）。
3. 给出最终选择与理由，并把选择落实到代码与门禁断言；后续每轮迭代都按这套跑。
4. 若实测某条技术路线在手机上不达标（p95 帧/内存），要写清降级档位与降级后能保住哪些视觉特征。

## 必须重复做的事（不许一轮就交）

至少 **4 轮**自审循环，每轮都要：

1. 构建 → 用 `scripts/shoot-ocean-star.mjs` 在**同一个机位**（与 REF1 近似取景：左岩壁占左 1/3、中央橙珊瑚居中偏右、右侧台地与洞口入画）截 1280×720。
2. 生成并排对照图：`docs/reference/oceanstar/shots/round-<n>-cmp.png`（左 REF1 / 右 本轮截图，等宽）。
3. 按下面清单逐项写「差在哪」→ 改 → 再截，直到该项自己判定通过。
4. 把每轮的差异与改动写进 `docs/OCEAN-STAR.md` 的「迭代记录」表（轮次 / 发现的问题 / 改了什么 / 修正后数值）。

## 逐项清单（每项都要真的改到位）

**光照**
- 主光方向与色温要像 REF1：暖白日光从左上前方来，岩壁受光面偏青白、背光面偏蓝紫，地面有柔和的暖色反光。
- 必须有接触阴影/环境遮蔽（岩块、珊瑚脚下的暗影），不能像现在这样物体“浮”在沙上。
- 天空与远景要有大气层次（雾/渐变），近中远景三段分开，不能一张平涂。

**材质**
- 岩石：大块面 + 圆润倒角 + 表面细粒噪点，受光面亮青、背光面深蓝紫；禁止塑料反光。
- 珊瑚：柔和的哑光粉/橙，边缘有轻微亮度提升（边缘光），不要荧光纯红。
- 沙地：暖黄，带轻微颗粒纹理 + 焦散光斑（REF3 的关键细节），不能是纯色平面。
- 水面/水下区：菲涅尔 + 光束；若场景含浅水，参考 REF3 的波纹与焦散。

**配色与画风（用户要求向《原神》那类二次元卡通渲染看齐，见 `docs/OCEAN-STAR-REFERENCE.md` §5）**
- 版式/地标仍照 REF1 取形取位；光影与材质表现改走卡通 ramp：2–3 阶明暗、冷紫阴影、柔和高光、清楚边缘光。
- 色板在 REF1 基础上“鲜而不艳”：青蓝岩体、珊瑚粉、橙褐、暖黄沙地、远景紫蓝；禁止荧光纯色与纯平涂。
- **饱和度整体下调**：现在过亮过艳；目标是与 REF1 的像素分布接近（见下方机器断言）。

**版式与纵深**
- 远景要有多层紫色岩峰剪影（REF2），带雾化衰减，不是一块楔形色板。
- 右侧台地要有层理与阶梯感，洞口要给暖光/水晶光，不能是黑洞。
- 前景晶簇、立石要按 REF1 的位置和大小摆，不许漂浮、不许比主角珊瑚还抢眼。

## 机器验收（每轮都要跑，最终必须全绿）

1. 现有门禁：`npx tsc --noEmit`、`node --test src/game/`、`npm run build`、`node e2e/smoke.mjs`、`node scripts/measure-look.mjs`（横+竖）。
2. 8 个锚点唯一实例：`pitted-cliff` `emblem-slab` `orange-coral` `sandstone-terrace` `cave-opening` `blob-coral` `starfish` `ridge-backdrop`。
3. 新增长期断言（写进测试）：
   - draw calls ≤ 320，三角面 ≤ 700k，`public/models/oceanstar/` ≤ 14 MB。
   - 场景光照开启阴影/AO（断言 `renderer.shadowMap.enabled === true` 或等价 AO 参数）；
   - 沙地材质存在焦散层（断言材质里有 caustic 贴图/着色器 uniform）；
   - 取色断言：截图中位数饱和度 ≤ REF1 中位数饱和度 × 1.25；
   - 截图与 REF1 的 5 区（左岩壁/中珊瑚/右台地/前景沙地/远景天空）平均色相偏差 ≤ 25°。
4. 全部跑完把真实数值写进 `docs/OCEAN-STAR.md` 迭代记录表。

## 交付

- 至少 4 张 `round-<n>-cmp.png` 对照图 + 每轮差异/改动记录。
- `docs/OCEAN-STAR.md` 里一节「与 REF1 的差异清单（最终版）」，逐项写「已修 / 仍差多少」。
- 在该分支 commit（`feat(ocean-star): iterate look toward REF1 — lighting, materials, palette`），不 merge、不 push。

## 分工（用户 2026-12-06 明确）

- **视觉审核、画质迭代、所有迭代文档都由你（neon）完成**：自己截图、自己与 REF1/REF2/REF3/REF4 并排比对、
  自己写 `round-<n>-cmp.png` 与 `docs/OCEAN-STAR.md` 迭代记录、自己给结论。
- Hermes 不替你看图下审美结论、不代写文档；它只负责派单、跑机器门禁（tsc/test/build/e2e/measure-look/HTTP/体积断言）、搬运产物与部署。
- 所以：**不要把“看起来怎样”的判断留给汇报对象**，每一轮都要有你的截图 + 你的差异清单 + 你的修改理由。
