# W36 kanban zkfin 换行修复 实现 plan（2026-12-24）

- 需求编号：kanban-zkfin-format-linebreak ｜ W：W36 ｜ 开发：开发-大南山 ｜ 验收人：主人
- 规格：`D:\workspace\work\qpw_zkware\zkprojects\zktrader1.0\kanban\kanban-zkfin-format-linebreak-需求规格.md`
- 验收单 v1：`...\kanban\验收单\kanban-zkfin-format-linebreak.md`
- worktree：`D:\orcaworkspaces\trading-review-frontend\w36-zkfin-linebreak`（分支 `fix/w36-zkfin-linebreak`，基线 `feat/w18-home-latest-date@bcea86c`＝@73f1e6d+W18 docs commit）
- 数据：`D:\wsl_cache\workspace\trading-review-data\{frontend-data,kline-data,zkfin-data}`；zkfin 最新 20261218，`daily_report/risk_warnings_part2_2026_12_18.md` 的「主要资产风险提示」「top5资产变动风险提示」两条含 `</br>` 字面量。

## 调研结论（CRG：本 worktree 已 build，190 files / 1777 nodes）

- 数据链：legacy 报告 markdown → `src/data/adapters/markdownTable.ts` → `src/data/adapters/zkfinLegacy.ts:168 parseLegacyRiskRows` 把「风险内容」原文写入 `ZkfinRiskWarning.content`/`rawMarkdown`（保留 `<br>`/`</br>`）；`src/data/adapters/zkfin.ts:219 parseRiskWarningRows`（normalized）同理。`zkfinRepository.ts` 按日取 `daily_report/risk_warnings[_part2]_YYYY_MM_DD.md`。
- 渲染出口（自由文本可能带标签）：
  - `src/components/zkfin/AnalysisRiskPortfolio.vue:242` `{{ risk.content || risk.id }}`（风险 summary，截图两块明细）；`:244` `{{ risk.rawMarkdown }}`（.risk-raw pre-wrap）。
  - 同文件 `:137` `analysis.summary.text`；`:169-171` `rawText(analysis.chaser,'drawdown_note')`；`:199` `point.text || point.content`。
  - `src/components/dashboard/ZkfinCard.vue`（首页当日卡）只渲染数值/组合名/风险条数，无 `<br>` 自由文本；`ZkfinDashboard.vue`、`AssetOverview.vue` 同样无；实现时若发现其他展示自由文本处复用同组件。
- 可复用/新建：`src/utils/display.ts` 只有 symbol/策略名格式化；`src/components/common/` 仅 DateStepper。新建：
  1. `src/utils/lineBreak.ts`：`splitLineBreakLines(text: unknown): string[]` —— `<br>`/`<br/>`/`<br />`/`</br>`（大小写不敏感）及 `\r\n`/`\n`/`\r` 统一作换行；split 后逐行 trim、去空行；纯文本原样。
  2. `src/components/common/LineBreakText.vue`：prop `text?: string | null`；模板逐行 `{{ line }}`，行间插模板自有 `<br>`；禁 `v-html`，Vue 插值自动转义（先转义再分行）。
- 最小文件集：新建 `src/utils/lineBreak.ts`、`src/utils/lineBreak.test.ts`、`src/components/common/LineBreakText.vue`、`src/components/common/LineBreakText.test.ts`；改 `AnalysisRiskPortfolio.vue`（5 处自由文本改用 LineBreakText）与 `AnalysisRiskPortfolio.test.ts`；回写本 plan。其余不动。

## 约束核对表（验收单 v1 #1–#4）

| # | 约束 | 落实 |
|---|---|---|
| 1 | 逐行、无字面标签 | 所有 `<br>` 变体与 `\n` 经 LineBreakText 分行；单测+真实数据 DOM/截图 |
| 2 | 安全/口径 | 无 v-html，插值转义；不改 adapter/repository/数据源 |
| 3 | 回归 | 全量 test/type-check/build 过；首页、策略看板、区间统计正常，console 0 error |
| 4 | 红线 | 仅 `fix/w36-zkfin-linebreak` push（禁 force）；不合 main、不部署、不读 key、不动未跟踪资料；不提交 `.code-review-graph/`、`dist/`、`.work/`、`node_modules/` |

## 执行步骤（worker）

1. 读规格+验收单+本 plan；`git status` 确认分支；改后 `code-review-graph update`（仅失败才 grep 并记报错原文）。
2. TDD 先红后绿（日志留 `.work/w36/red*.log`、`green*.log`）：新测覆盖 `<br>`/`<br/>`/`<br />`/`</br>`/大小写/连续标签/`\n`/`\r\n`/首尾空白/空值；多条明细逐行；XSS（`<img onerror>`、`<script>` 仅显示为文本、不生成元素）；组件与风险区集成断言无 `&lt;br`/`<br` 字面、有 `<br>` 分行。
3. 5 处自由文本接入 `LineBreakText`；确认首页卡等无遗漏。
4. 验证（worktree 内 Windows node）：`npm run test:run`、`npm run type-check`、`npm run build`（public 不放数据 junction，dist 不含数据目录）；用本地静态服务把 `/frontend-data`、`/kline-data`、`/zkfin-data` 映射到 `D:/wsl_cache/workspace/trading-review-data/*`，headless Chrome 验证 `?date=20261218&tab=analysis`（风险两块逐行、无 `<br`/`</br>` 字面）、首页、策略看板、区间统计（console 0 error），存截图与 DOM 文本到 `.work/w36/`。
5. 提交：`test: 补 W36 换行用例 [W36]`（先红）、`fix: zkfin 明细按换行渲染 [W36]`，回写本 plan「dev完成与交付点」（分支/commit、`git show --stat`、exit code、日志路径）提交 `docs: W36 回写 dev完成 [W36]`；fetch 后 push 分支（非 force）。
6. 打包交付：确认 `dist/index.html` 在根且无 `frontend-data/kline-data/zkfin-data`、`.env`；`tar -czf .work/w36/dist-w36-<sha7>.tar.gz -C dist .` 并生成同名 `.sha256` 与一行清单（repo、branch、commit、build time）；记录路径/大小/sha256。勿自行部署或推 .10；回执协调者。

## 验收/证据

单测先红后绿日志、全量 test/type-check/build exit code、`git show --stat`、DOM 文本（分行后的风险条目）、截图路径、console 0 error 日志、tar.gz 路径/大小/sha256。协调者核验后归档 r2c（≤4KB）。

## dev完成与交付点（2026-12-24）

- 分支：`fix/w36-zkfin-linebreak`（基于 `75b3043`；不 force、不合 main）。
- commit：
  - `19602b4` `test: 补 W36 换行用例 [W36]`（先红，`.work/w36/red-unit.log`）
  - `a8d1fdc` `fix: zkfin 明细按换行渲染 [W36]`（后绿，`.work/w36/green-unit.log`）
  - `docs: W36 回写 dev完成 [W36]`（本回写）
- `git show --stat` 摘要：`19602b4` 3 files +142；`a8d1fdc` 3 files +50/-5（完整见 `.work/w36/git-show-stat.txt`）。
- 实现：`src/utils/lineBreak.ts` `splitLineBreakLines`（`<br>`/`<br/>`/`<br />`/`</br>` 大小写不敏感 + `\r\n`/`\n`/`\r` 拆行、逐行 trim、去空行）；`src/components/common/LineBreakText.vue` 逐行插值 + 模板自有 `<br>`，无 `v-html`；`AnalysisRiskPortfolio.vue` 5 处自由文本接入（137/169-171/199/242/244）。
- 验证 exit code：`npm run test:run`=0（60 files / 529 tests，`.work/w36/test-run.log`）；`npm run type-check`=0（`.work/w36/type-check.log`）；`npm run build`=0（`.work/w36/build.log`；`dist/index.html` 在根，dist 无 `frontend-data/kline-data/zkfin-data`、无 `.env`）。
- CRG：`code-review-graph update`=0（7 files / 38 nodes / 791 edges，`.work/w36/crg-update.log`）。
- headless Chrome 验证（`.work/w36/verify-run.log`、`verify-*.log`、`dom-*.txt`、`*.png`）：23/23 断言 PASS；zkfin `20261218&tab=analysis` 风险区 11 条：主要资产风险提示 8 行/7 个 `<br>`、top5 资产变动 5 行/4 个 `<br>`、portfolio 净值 12 行/11 个 `<br>`；DOM 无 `<br`/`</br>` 字面与 `&lt;br`，无 img/script 元素；展开 rawMarkdown 同样逐行；首页/策略看板/区间统计正常；JS console error/异常 0、5xx 0、网络失败 0。浏览器 Log 资源 404 共 49 条（缺失的历史/可选数据探测：`/zkfin-data/portfolios/202512/*` 31、`/zkfin-data/debts/*` 2、`/frontend-data/*` 16），属既有探测行为，非本次改动。
- 产物：`dist` 打包记录见 `.work/w36/package.txt`（`dist-w36-<sha7>.tar.gz`、同名 `.sha256`、一行清单；repo=ZkwareDAO/strategy-kanban、branch、commit、build time）。
