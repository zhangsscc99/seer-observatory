# STATE · 当前状态（唯一真实源）

> 只记录事实：上线了什么、哪条车道在跑、门禁结果、还欠什么。需求看 `DIRECTIVES.md`，美术基准看 `OCEAN-STAR-REFERENCE.md`。

## 线上

- 入口：`https://openfolio.uk/seer/`（pm2 `seer-observatory`，`127.0.0.1:3029`，base `/seer/`）
- 线上 commit：`26172da`（`main`，merge 自 `ocean-star` 的 `a286df4`）
- 形态：只有一个场景 `ocean-star`，主角 `seer-express.glb`，20 件 Tripo 资产，独立 UI
- 部署校验：`/seer/` HTTP 200；`/seer/models/oceanstar/*.glb` 200；`server/dist/models/oceanstar` 21 个文件

## 门禁（服务器侧复验，2026-12-06）

- `npx tsc --noEmit` 通过
- `node --test src/game/` 18/18 通过
- `npm run build` 通过（`dist/assets/index-*.js` 757 kB，gzip 202 kB）
- `src/` 内已无 `space / cabin / dock / ocean-deep` 残留引用
- Mac 侧 e2e：直进 2.6s、`heroSource=express`、20/20 glb、8 锚点各 1、可走 213㎡（99.6%）、calls=32、tris=224k、竖屏无滚动/DPR≤2/按钮≥48px、回退可跑

## 进行中的车道

| 车道 | 机器 | 模型 | 干什么 | 状态 |
| --- | --- | --- | --- | --- |
| `lane-iterate2` | Mac `~/wb-oceanstar` | agy `gemini-4-neon-high` | 删占位 + 技术自评 + ≥4 轮对照 REF1 迭代 | 运行中（已产出 `OCEAN-STAR-TECH.md`、`postprocess.ts`） |

## 下一步（按 DIRECTIVES 排）

0. UI 改白色半透明玻璃拟态（DIRECTIVES C5）：全部按钮/文字/面板统一 token，加载界面一并改

1. 本轮迭代完成后：拉回服务器合并部署，跑全部机器门禁
2. 派 `GOAL-QUALITY.md`：CC0 素材 + 地形/材质开源参考 + 重出 6 件高面数 hero 资产（≈180 积分，单批 ≤10 无需另问）
3. 密度 150+ / 相机对齐 REF1 / 第三方许可证登记

## 参考图集

- REF1（最高权重，版式与地标）/ REF2 全景 / REF3 沙路 / REF4 拱门 / **REF5、REF6（2026-12-06 追加，3D 体积感与材质分层校准）**
- 在跑车道 `lane-iterate4` 是从 REF5/REF6 加入之前的 commit 起的，本轮不带这两张；下一轮起必须引用。

## 已知缺口

- 资产面数低（1.4k–7.8k，单张烘焙贴图），近看是低模
- `renderer.shadowMap` 未开启（无实时阴影/接触阴影）
- 密度仅 ~20 件；相机 FOV 未对齐 REF1
- 画质迭代只跑过 0 轮（本轮是第一轮）
