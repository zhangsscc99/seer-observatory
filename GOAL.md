# GOAL — 海洋星地表（ocean-star）可玩 3D 场景

## 0. 用户原话（必须逐条满足）

> 「帮我找到 seer observatory 项目 在里面做一个新场景 模仿这几张图片 基础资产可以用腾讯api生成（先用seedream生成单张图片我审核）场景设计开发用neon看图做。做的是赛尔号海洋星 模仿洛克王国3d场景 风格化的3a大作」
>
> 「对这张图遵从度最高」→ 指 `docs/reference/oceanstar/ref4-coast-MAIN.jpg`
>
> 「不是让你重新生成图片了已经。我发的几张图就是标准参考图」

裁定：**不再生成概念图**。用户给的 4 张图就是标准参考，直接看图建模。
`ref4-coast-MAIN.jpg` 是**遵从度最高**的那张：最终 3D 场景里必须能一眼认出它的版式
（左：气孔青蓝岩壁 + 带青色叶纹的路标石；中：沙路上单株橙褐珊瑚 + 两侧深紫岩脊；
右：层叠砂岩台地 + 洞口；前景：绿斑团块珊瑚、粉白蘑菇、橙色海星、灰岩块；
远景：紫色山脊 + 蓝天白云）。ref1/2/3 是同一颗星球的水下形态，用作材质/配色/氛围的同源参考。

目标风格：**赛尔号海洋星 · 模仿洛克王国 3D 场景 · 风格化 3A 大作**——
卡通渲染色块、干净轮廓、饱和而不脏的珊瑚色，不是写实。

## 1. 交付

- 新增场景 ID `ocean-star`，入口：`?scene=ocean-star` + 星图面板「海洋星 · 珊瑚浅滩（着陆探索）」。
- `src/game/ocean-star.ts`：只放布局/坐标/可走性数据，**禁止 import three**（AGENTS.md 硬约束）。
- `src/render/ocean-star.ts` + `src/render/assets/ocean-star/`：几何、材质、着色器。
- 资产**全部程序化**（Three.js 几何 + Canvas 纹理，零外部 glb/贴图）——本轮不调腾讯 API。
- 文档 `docs/OCEAN-STAR.md`：锚点表（name / 坐标 / 尺寸）、模块化资产清单、可走性数据、与 ref4 的逐项对应。
- `docs/PLANETS.md` 增加 `ocean-star` 行。
- 在 `ocean-star` 分支提交（commit message 用 conventional prefix `feat(ocean-star): …`），不自行合并 main。

## 2. 参考图（唯一标准，用户 2026-12-06 再次裁定）

**只有这 4 张是参考图，权重固定，冲突时以 REF1 为准。细则见 `docs/OCEAN-STAR-REFERENCE.md`：**

- `docs/reference/oceanstar/REF1-coast-highest-weight.jpg` ← **权重最高（50%）**：地表浅滩版式、8 个地标、配色、光照
- `docs/reference/oceanstar/REF2-underwater-panorama.jpg` ← 25%：大场景纵深、远景层次、沙路
- `docs/reference/oceanstar/REF3-underwater-path.jpg` ← 15%：地面材质/焦散、沙路两侧过渡带
- `docs/reference/oceanstar/REF4-underwater-arch.jpg` ← 10%：拱门地标与符文发光、前景小件

旧文件名 `ref1-underwater-deep.jpg` 等仅为同内容的早期别名，若与本段排序冲突以本段为准。

美术决策（造型、比例、配色、光、镜头、手感数值、性能预算分配）**全部由执行器自主决定并写理由**，
但必须满足下面的机器验收断言。

## 3. 机器验收（全绿才算完成，缺一不算）

1. `npx tsc --noEmit`
2. `bash scripts/build-tests.sh`（若改了 `src/game/*.test.ts`）+ `node --test src/game/`
3. `npm run build`
4. `node scripts/measure-look.mjs`（无头 SwiftShader 的 fps 不作参考，只看截图与未报错）
5. `node e2e/smoke.mjs` 通过，且 e2e 里至少一条走 `?scene=ocean-star`：场景能进、有可走地面、无 JS 报错
6. 新增 `src/game/ocean-star.test.ts`，断言至少包含：
   - 出生点在地面且可达：从出生点 flood fill ≥ 场景内可走单元总数的 90%
   - 无 `y < -0.30` 的掉落点；台级高差 ≤0.45m（不做攀爬系统）
   - 主通道净宽 ≥2.0m；三块区域（左岩壁区 / 中央沙路 / 右台地区）互通
   - 锚点数与名字存在：`pitted-cliff`、`emblem-slab`、`orange-coral`、`sandstone-terrace`、`cave-opening`、`blob-coral`、`starfish`、`ridge-backdrop` 各恰好 1 个实例
   - 无空气墙收边（边界由地形/岩壁收口）
7. 性能（写进 test 或 measure-look 输出并留证）：draw calls ≤320、三角面 ≤420k、移动端 DPR ≤2、无滚动条
8. 移动端：竖屏可玩、按钮热区 ≥48px、不出现横向滚动

## 4. 自检与汇报

- 自己截图（`?scene=ocean-star` 横屏 + 竖屏各一）并**自己看图给结论**：ref4 里 8 个锚点逐个点名「在/不在、位置对不对」，
  以及比 ref4 差在哪。截图存 `docs/reference/oceanstar/shots/`。
- 汇报格式：改了什么文件 / 锚点对照表 / 门禁逐条结果（贴真实命令输出摘要）/ 已知不足。
