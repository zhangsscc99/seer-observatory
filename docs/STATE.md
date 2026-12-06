# STATE · 当前状态（唯一真实源）

> 只记录事实：上线了什么、哪条车道在跑、门禁结果、还欠什么。需求看 `DIRECTIVES.md`，美术基准看 `OCEAN-STAR-REFERENCE.md`。

## 线上

- 入口：`https://openfolio.uk/seer/`（pm2 `seer-observatory`，`127.0.0.1:3029`，base `/seer/`）
- 线上 commit：`e6a851d`（含海底版 `21f1577` + 玻璃 UI `b6ac6fe`）（`main`，merge 自 `ocean-star` 的 `a286df4`）
- 形态：只有一个场景 `ocean-star`，主角 `seer-express.glb`，20 件 Tripo 资产，独立 UI
- 部署校验：`/seer/` HTTP 200；`/seer/models/oceanstar/*.glb` 200；`server/dist/models/oceanstar` 21 个文件

## 门禁（Mac 侧 Round 4 复验，2026-12-07）

- `npx tsc --noEmit` 通过
- `bash scripts/build-tests.sh && node --test src/game/` 20/20 通过
- `npm run build` 通过（`dist/assets/index-*.js` 945 kB，gzip 283 kB）
- `node e2e/smoke.mjs` **SMOKE OK**（首帧即 `heroSource=express` + `20/20 glbs` + `0` primitive 占位 + 加载页隐藏 + 断网重试恢复 + 8 锚点各 1 + 可走 213㎡ 99.6% + `calls=74 / tris=481k` + 软阴影/61 AO + 焦散 + 水面穹顶/7光柱/50气泡/16鱼群/140微粒 + 后处理三档切换 + 竖屏零滚动/DPR≤2/按钮≥48px）
- `node scripts/measure-look.mjs` **LOOK OK**（横屏 `mean=132.39`, `p95=218.60`, `darkFrac=0.00`；REF5/REF6 水下取色门禁：`medSat ratio=1.217 <= 1.250`，5 区色相偏差 `6.7° / 12.6° / 8.2° / 16.8° / 10.0°`，均值 `10.8°` 全绿）
- `src/` 内无 `space / cabin / dock / ocean-deep` 及占位逻辑残留

## 进行中的车道

| 车道 | 机器 | 模型 | 干什么 | 状态 |
| --- | --- | --- | --- | --- |
| `lane-iterate2` | Mac `~/wb-oceanstar` | agy `gemini-4-neon-high` | 删占位 + 技术自评 + 海底重构（§7）+ Round 1–4 对照 REF5/REF6 迭代 + `OCEAN-STAR-LOOK-PROMPTS.md` | **已完成**（待合并部署；6 项门禁 100% 全绿） |

## 下一步（按 DIRECTIVES 排）

0. UI 改白色半透明玻璃拟态（DIRECTIVES C5）：全部按钮/文字/面板统一 token，加载界面一并改

1. 本轮迭代完成后：拉回服务器合并部署，跑全部机器门禁
2. 派 `GOAL-QUALITY.md`：CC0 素材 + 地形/材质开源参考 + 重出 6 件高面数 hero 资产（≈180 积分，单批 ≤10 无需另问）
3. 密度 150+ / 相机对齐 REF1 / 第三方许可证登记

## 参考图集

- REF1（最高权重，版式与地标）/ REF2 全景 / REF3 沙路 / REF4 拱门 / **REF5、REF6（2026-12-06 追加，3D 体积感与材质分层校准）**
- 在跑车道 `lane-iterate4` 是从 REF5/REF6 加入之前的 commit 起的，本轮不带这两张；下一轮起必须引用。

## 迭代实测（neon 自审，Round 4）

- `meanLuma 128.9`（REF5 129.7 / REF6 132.6）；`medSat ratio 1.217 ≤ 1.25`
- 5 区色相偏差：左岩 6.7° / 中珊瑚 12.6° / 右台地 8.2° / 前景湿沙 16.8° / 上方水面 10.0°（平均 10.8°，阈值 25°）
- `calls=74 / tris=481,300 / 接触 AO 61`；21 资产全就绪才 reveal，零占位
- 6 门禁全绿：tsc / 20 单测 / build / smoke / measure-look（横竖屏）

## 已知缺口

- 单件 Tripo 资产仍为第二阶段单图低中模（1.4k–7.8k，含 `rock-pitted-a` 烘焙石碑残影），近看轮廓上限留待第五阶段 `GOAL-QUALITY.md` 重出 6 件 hero 高面数资产解决
- UI 白色半透明玻璃拟态统一（DIRECTIVES C5）待下一单收口
- 移动端真机 p95 帧时需上线后实机补测（Headless SwiftShader 不可冒充真机帧率）
