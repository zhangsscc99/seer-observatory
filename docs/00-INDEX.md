# 00 · 项目文档唯一入口

> **这是整个项目唯一的文档入口。** 任何执行器（neon/agy）、任何定时任务、任何人，开工前都从这里开始读。
> 三条铁律：
> 1. **需求**只有一处权威：`docs/DIRECTIVES.md`（用户原话，只增不删）。
> 2. **状态**只有一处权威：`docs/STATE.md`（上线版本、进行中的车道、门禁结果）。
> 3. **美术基准**只有一处权威：`docs/OCEAN-STAR-REFERENCE.md`（4 张参考图与权重）。

## 项目是什么（当前形态）

赛尔号大世界有两个单人第三人称 3D 场景，分别是**海洋星浅水区**（`ocean-star`）和**海洋星深水区**（`deep`）。
试玩入口进入海洋星浅水区。内部验收可打开 `?scene=deep&dev=1`，或将 localStorage 的 `seer.debug.deep` 设为 `1` 后打开 `?scene=deep`。
线上：`https://openfolio.uk/seer/`（pm2 `seer-observatory` @ `127.0.0.1:3029`，base `/seer/`）。
主线：`main`；开发分支：`ocean-star`。开发/验收在 Mac，服务器只部署。

## 权威文档（按阅读顺序）

| 顺序 | 文件 | 作用 |
| --- | --- | --- |
| 1 | `docs/DIRECTIVES.md` | **用户需求唯一真实源**（原话 + 状态） |
| 2 | `docs/STATE.md` | **当前状态唯一真实源**（上线 commit、在跑车道、门禁、待办） |
| 3 | `docs/OCEAN-STAR-REFERENCE.md` | **美术基准唯一真实源**（REF1–REF4 权重、8 个地标、原神风基线） |
| 4 | `docs/OCEAN-STAR.md` | 场景地编：锚点坐标、资产清单、可走性、迭代记录 |
| 5 | `docs/OCEAN-STAR-TECH.md` | 技术选型自评与最终渲染方案（neon 写） |
| 6 | `docs/OCEAN-STAR-LOOK-PROMPTS.md` | 画质达成方法论、6 阶可复用提示词模板、机器判据、失败案例与 30 分钟上手清单（neon 写） |
| 7 | `docs/OCEAN-STAR-QUALITY-GAP.md` | 画质差距诊断与追赶顺序 |

## 任务书（执行器的作业单，随迭代更新）

| 文件 | 范围 |
| --- | --- |
| `GOAL.md` | 第一阶段：程序化骨架 + 8 锚点 + 可走性 |
| `GOAL-PHASE2.md` | 第二阶段：20 件 Tripo 资产接入与压缩 |
| `GOAL-RESTRUCTURE.md` | 第三阶段：砍旧场景、独立 UI、复用主角模型 |
| `GOAL-ITERATE.md` | 第四阶段：删占位 + 技术自评 + ≥4 轮对照 REF1 迭代 |
| `GOAL-QUALITY.md` | 第五阶段：CC0 素材、地形与材质、重出高面数资产、密度、构图 |

任务书之间冲突时：**DIRECTIVES > REFERENCE > STATE 里的最新决策 > 任务书**。

## 素材与第三方

- 参考图：`docs/reference/oceanstar/REF1..REF4-*.jpg`、资产表切图 `docs/reference/sheets/`
- 单件素材：`assets-src/sprites/oceanstar/`（81 件 + manifest + contact 图）
- 3D 原件：`assets-src/models/oceanstar/`（Tripo 原始 glb，不进构建）
- 运行时资产：`public/models/oceanstar/`（压缩后，体积预算 ≤20 MB）
- 第三方来源与许可证：`THIRD_PARTY_NOTICES.md`（CC0/MIT 必须逐条登记）

## 工程命令

```
npm run dev        # 本地开发
npx tsc --noEmit   # 类型
node --test src/game/          # 单测（改过 *.test.ts 先 bash scripts/build-tests.sh）
npm run build      # 生产构建
node e2e/smoke.mjs             # 端到端（只测海洋星）
node scripts/measure-look.mjs  # 截图 + 亮度门禁
bash scripts/ci-deploy.sh      # 部署（服务器侧）
```

## 历史文档（不再是权威，仅供追溯）

- `docs/OCEAN-DEEP.md` — 海洋星深水区的旧版 `ocean-deep` 场景记录
- `docs/PLANETS.md` — 旧多星球台账（只剩 ocean-star 行有效）
- `docs/ART-SPEC.md`、`docs/SPEC.md` — 早期美术/功能规格，已被 REFERENCE + DIRECTIVES 取代
