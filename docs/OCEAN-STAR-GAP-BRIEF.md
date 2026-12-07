# OCEAN-STAR GAP BRIEF — 非 Tripo 部分全部按「提示词方法论」重做（交给 neon 自主设计与思考）

> 用户裁定（2026-12-06）：
> 「我认为这个场景里 除了Tripo生成的资产之外都该这么做 目前怎么做的 差什么」
> 「这些你告诉neon 让neon丰富设计和思考 弥补差异点 而且针对我们项目来优化场景画质」
>
> 结论：**除 20 件 Tripo 资产外，场景里的每一样东西（地形、材质、光照、雾、水、粒子、远景、相机、后处理、UI、密度散布、门禁）
> 都必须按 `docs/OCEAN-STAR-LOOK-PROMPTS.md` 的 6 阶阶梯来设计与验证**，不许"先随手写一版、看起来还行就收"。

## 0. 你要做的事（neon）

1. 先读：`docs/00-INDEX.md` → `docs/DIRECTIVES.md` → `docs/OCEAN-STAR-REFERENCE.md`（§5 原神风 / §7 海底）→
   `docs/OCEAN-STAR-LOOK-PROMPTS.md` → 本文。
2. **自己判断优先级并写理由**（写进 `docs/OCEAN-STAR.md` 的「画质路线」一节）：哪几项对本项目 ROI 最高、为什么、代价多少。
3. 按优先级实现，**每一项都要有机器判据 + 截图证据**，不许只改代码不验证。
4. 视觉判断、迭代文档都由你自己完成（Hermes 只看机器门禁）。

## 1. 现状（代码实测，2026-12-06）

| 模块 | 现在怎么做的 | 关键文件 / 实测 |
| --- | --- | --- |
| 地形 | `PlaneGeometry(58,52,64,58)` 程序化高度 + **仅顶点色 3 色插值** | `src/render/ocean-star.ts:150`；约 7.7k 顶点，无贴图/法线/LOD |
| 地面材质 | 单材质 + 顶点色（沙/苔/岩缘） | `materials.ground`；无 PBR 分层、无 macro variation |
| 光照 | 半球光 + 主光(castShadow) + 青色散射补光 | `ocean-star.ts:474-498`；PCF 阴影，low 档关闭 |
| 雾 | shader 内三层青蓝 + `FogExp2` | 无高度雾（底床更浓） |
| 水体 | `waterSurfaceDome` 自定义 shader + 双层 Voronoi 焦散 + 湿沙高光 | 无反射/折射/Snell 窗 |
| 氛围 | 140 粒微粒、5 柱气泡、2 群鱼影 | `InstancedMesh`/`Points` |
| 远景 | `buildRidgeBackdrop()` 单组折面紫色山脊 | 无多层距离分层 |
| 后处理 | EffectComposer：描边 + Bloom + SMAA + ACES，三档降级 | `src/render/postprocess.ts` |
| UI | 8 个组件，白色玻璃拟态 + 加载屏 + 错误层 | `src/ui/ocean-star/` |
| 密度 | 20 件 glb + 少量程序化草石 | 运行 `calls=74 / tris=481k / ao=61` |
| 门禁 | 20 单测 + 1 e2e + measure-look（饱和度/5区色相） | — |

## 2. 已确认的 9 个差异点（你要逐条给方案 + 落地 + 判据）

1. **地形材质停在顶点色**：要改 PBR 多层（沙地/湿沙/砂岩/岩石）按高度+坡度混合，带法线、detail normal、macro variation、地形分块 LOD。
2. **密度不足**（74 calls / 20 件）：同屏元素提到 150+（草簇/碎石/小珊瑚/贝壳/海草），散布规则写进 `src/game/ocean-star.ts` 布局数据并可断言。
3. **贴图管线缺失**：接入 CC0 PBR（Poly Haven/ambientCG）+ KTX2 压缩。
4. **水的物理感**：反射/折射、Snell 窗、多频波纹、焦散随水深变化。
5. **雾的层次**：加高度雾（底床更浓/上方更清），可参考 `docs/reference/port-source/web3A/fogRig.ts`（可改编）。
6. **接触阴影**：角色与道具脚下软接触阴影，可参考 `contactShadow.ts`。
7. **角色动画**：目前只有程序化摆动，评估能否给主角加最小可用动作（idle/walk），并说明代价。
8. **远景层次**：3–4 层不同距离剪影 + 逐层雾化，参考 `distantMountains.ts`。
9. **方法论落地**：把 LOOK-PROMPTS 的 6 阶 + 每轮对照流程做成仓库内的强制流程（派单模板/脚本/CI 断言），不靠人记。

## 3. 硬约束

- 画质优先（用户原话「面数高没关系 优先画质」）：总三角面 ≤1.5M、draw calls ≤400、`public/models` ≤40MB、首屏可 4–6s 但要有进度条。
- 海底世界观（§7）：无天空/云/太阳/地平线；青蓝基调；暖色只作地标点缀。
- 版式与 8 地标按 REF1；体积感/材质分层按 REF5/REF6。
- 零占位：任何资产/几何未就绪都不允许露出半成品；加载界面承担等待。
- 门禁每轮真跑：`npx tsc --noEmit`、`bash scripts/build-tests.sh`、`node --test src/game/`、`npm run build`、`node e2e/smoke.mjs`、`node scripts/measure-look.mjs`。
- 第三方与改编来源登记 `THIRD_PARTY_NOTICES.md`（CC0/MIT/自有项目 web3A）。

## 4. 交付

- `docs/OCEAN-STAR.md` 新增「画质路线（优先级 + 理由 + 判据）」与逐项完成记录（含截图对照）。
- 每完成一项给 1 张对照截图 + 1 组前后数值（calls/tris/饱和度/色相/AO 数）。
- 在分支上 commit，不 merge、不 push。
