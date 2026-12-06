# GOAL（第四阶段·立即执行）— 砍掉旧场景，只留海洋星：自己的 UI + 复用主人公模型

> 用户原话（2026-12-06）：
> 「而且ui能不参考别的代码的吗 那些都是垃圾 我建议你删掉那些场景」
> 「除了主人公有个模型 别删掉 复用」

## 0. 用户催办（2026-12-06）

> 「旧流程删呀」— 第二轮 e2e 还在跑 cabin/发射门/星图/太空航行的旧链路，用户要求**现在就删掉这条旧流程**。
> 所以：**先删后验**。删除工作放在最前面做，删完立刻重写 e2e 为只测海洋星，不要再让旧流程出现在任何门禁里。

## 1. 要做的（硬性）

1. **删除除海洋星以外的所有场景与玩法骨架**，包括但不限于：
   - `src/game/space.ts` + `src/render/space.ts`（太空飞行、星球/星域、星图）
   - `src/game/cabin.ts` + `src/render/cabin.ts`（瞭望舱）
   - `src/game/dock.ts`（停靠塔）
   - `src/game/scan.ts` + 建档/`archive.ts`（扫描与档案，若只为旧场景服务）
   - `src/game/ocean-deep.ts` + `src/render/ocean-deep.ts` + `src/render/assets/ocean/`（海洋星深水区）
   - `src/render/sky.ts` / `rings.ts` / `tidal.ts` / 星球相关材质
   对应的测试、e2e 步骤、四星球/星域数据、HUD 面板一并清掉；`?scene=` 与星图选择入口改成只进海洋星。
   **不要留半死代码**（不可达分支、只被删场景用的工具函数）。

2. **保留并复用主人公模型**：
   - `public/models/seer-express.glb`（Draco 压缩）与 `seer.glb` 回退、`src/render/robot.ts` 的 Rig 完全保留，
     海洋星场景里主角仍用它（第三人称跟随），动画/朝向/落地逻辑照旧可用。
   - 程序化回退（primitive）也保留，不允许因为删场景把角色加载链路弄坏。

3. **海洋星要有自己的一套 UI，不复用旧 HUD/面板代码**：
   - 新目录 `src/ui/ocean-star/`（新 HUD 组件，独立样式，不 import 旧 `src/render/hud.ts` 的布局与配色常量）。
   - 键盘提示、触摸摇杆/按钮、区域提示这些**只为海洋星设计**，风格贴合 REF1（青蓝/珊瑚粉/暖黄，圆角、轻量）；
     移动端按钮 ≥48px、竖屏不滚动、DPR ≤2。
   - 旧 `hud.ts` 里被删场景专用的面板直接移除；只保留真正被海洋星用到的最小部分（若复用一行代码都嫌脏，就重写）。

4. **入口**：`npm run build` 后直接进海洋星（带主角），不再有“先选星球/上飞船”的前置流程；
   `?scene=ocean-star` 仍可直达（用于截图与回归）。

## 2. 不能破坏的

- 仍按 `docs/OCEAN-STAR-REFERENCE.md` 与 `GOAL-ITERATE.md` 的清单保持画面（REF1 权重最高）。
- 20 件 glb 资产与压缩预算（`public/models/oceanstar/` ≤14MB）。
- 主人公模型加载链路 + 程序化回退。

## 3. 门禁（必须真跑，贴真实输出）

- `npx tsc --noEmit`
- `bash scripts/build-tests.sh`（改了 `src/game/*.test.ts` 必跑）+ `node --test src/game/`
- `npm run build`
- `node e2e/smoke.mjs`（**改成只测海洋星**：能进入、有主角、能走动、无 JS 报错；旧的 cabin/space/dock/mute 步骤删掉）
- `node scripts/measure-look.mjs` 横屏 + 竖屏（只测 ocean-star）
- 新增断言：
  - `src/` 里不再出现 `space|cabin|dock|ocean-deep|saltflat|magnetar` 的 import 或场景分支；
  - 场景内主角模型存在且 `source === 'express'`（加载失败时回退 primitive 且不报错）；
  - 新 UI 目录不 import 旧 `src/render/hud.ts`；
  - 首页冷启动到可操作 ≤ 3s（本地构建测）。

## 4. 交付

- `docs/OCEAN-STAR.md` 增一节「项目结构（砍掉旧场景后）」：保留/删除清单、入口、UI 组件表。
- 截图：横屏 + 竖屏各一（含主角与 HUD），存 `docs/reference/oceanstar/shots/`。
- 在该分支 commit（`refactor(ocean-star): drop legacy scenes, standalone UI, reuse hero model`），不 merge、不 push。
