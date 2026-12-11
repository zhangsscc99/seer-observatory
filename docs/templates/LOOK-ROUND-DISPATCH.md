# 海洋星 · 6 阶画质迭代标准派单模板（仓库内强制流程）

> **制度约束**：除 20 件 Tripo 资产外，海洋星场景的任何渲染、材质、光照、雾、水体、阴影、远景、动画与密度改动，
> **必须**按本模板声明所属阶梯（`L1`–`L6`）、记录改动前实测数值（`BEFORE`）、同步跑完 6 项门禁并产出 `REF5 | REF6 | ROUND <N>` 三栏并排对照图，
> 最后通过 `node scripts/check-look-workflow.mjs` 仓库 CI 断言方可提交。严禁“随手改一版、肉眼觉得行就收”。

---

## 1. 派单元数据（必填）

- **轮次编号**：`Round <N>`
- **目标阶梯（单轮仅限 1–2 阶，禁止跳阶）**：`[ ] L1 世界观与穹顶` / `[ ] L2 版式与体块` / `[ ] L3 光照雾化与接触阴影` / `[ ] L4 材质分层与深度焦散` / `[ ] L5 后处理与分级` / `[ ] L6 水下生命力、主角动作与终审`
- **前置阶梯核验**：确认上一阶梯已全部 PASS（附上一轮 `round-<N-1>-cmp.png` 路径与 commit）
- **参考标准**：
  - 版式与 8 地标：`docs/OCEAN-STAR-REFERENCE.md` §1–§2 + `REF1-coast-highest-weight.jpg`
  - 海底世界观与 3D 体积分层：`docs/OCEAN-STAR-REFERENCE.md` §5 & §7 + `REF5-underwater-3d-lite.jpg` / `REF6-underwater-3d-clear.jpg`
  - 对应提示词模板：`docs/OCEAN-STAR-LOOK-PROMPTS.md` §2（`T1`–`T6`）

---

## 2. BEFORE 基线数值（开工前实测填入）

| 指标 | BEFORE 实测值 | 目标门禁 |
| --- | --- | --- |
| `calls`（1280×720 / 844×390） | `<填入>` | `<= 400` |
| `tris`（1280×720 / 844×390） | `<填入>` | `<= 1.5M` |
| `ao`（接触阴影总数：radial + linear） | `<填入>` | `>= 120`（含 linear 接缝 + hero） |
| `meanLuma`（1280×720 / 844×390） | `<填入>` | `110..215`（贴近 REF5 `129.7` / REF6 `132.6`） |
| `medSat` / `satRatio`（vs REF6 `0.439`） | `<填入>` | `<= 1.250` |
| 5 区色相偏差（左岩/中珊瑚/右台地/湿沙/水面） | `<填入>` | 全区 `<= 25°` |
| `public/models/` 总包体 | `<填入>` | `<= 40 MB` |

---

## 3. 本轮差异点与改动落点

1. **视觉差异（逐区对照 `round-<N-1>-cmp.png`）**：
   - `<差异 1>`
   - `<差异 2>`
2. **代码落点**（`src/game/**` 严禁 `import three`）：
   - `<文件列表>`
3. **第三方/改编来源**：若新增 CC0/MIT 或改编自有 `web3A` 源码，必须同步登记 `THIRD_PARTY_NOTICES.md`。

---

## 4. 硬约束（违者直接打回）

- **海底世界观 (§7)**：零天空/云/太阳/地平线；保持水面穹顶（Snell 窗 + 多频波纹 + TIR）与青蓝水体纵深。
- **零占位 (§0)**：严禁任何 primitive 占位模型或半成品提前露出；21 件核心资产加载完一次性 reveal。
- **预算红线**：`tris <= 1.5M`、`calls <= 400`、`public/models <= 40MB`、DPR `<= 2`。
- **同步执行**：所有构建、测试、截图与门禁必须前台同步完成，禁止丢后台退出。

---

## 5. 强制验收命令（一键同步执行）

```bash
node scripts/look-round.mjs --round <N> --ladder <L1..L6> --title "<本轮摘要>"
```

以下 8 条命令的退出码均须为 `0`。

1. `npx tsc --noEmit`
2. `bash scripts/build-tests.sh && node --test src/game/`
3. `npm run build`
4. `ROUND=<N> node scripts/shoot-ocean-star.mjs`
5. `node e2e/smoke.mjs`
6. `node scripts/measure-look.mjs`
7. `node scripts/measure-regions.mjs`
8. `node scripts/check-look-workflow.mjs`

---

## 6. AFTER 收口检查表

- [ ] 用图像工具目视对比 `docs/reference/oceanstar/shots/round-<N>-cmp.png`（REF5 | REF6 | ROUND `<N>`）与横/竖屏实玩图
- [ ] 将本轮 BEFORE → AFTER 数值（calls / tris / 饱和度 / 5 区色相 / AO 数）与视觉结论写入 `docs/OCEAN-STAR.md`
- [ ] 核对 `docs/reference/oceanstar/shots/round-<N>-metrics.json` 已落盘
- [ ] 如涉及第三方或 `web3A` 改编代码，已登记 `THIRD_PARTY_NOTICES.md`
- [ ] `node scripts/check-look-workflow.mjs` 输出 `WORKFLOW CHECK OK`
