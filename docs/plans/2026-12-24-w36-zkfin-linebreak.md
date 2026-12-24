# W36 kanban zkfin 换行修复 实现 plan（2026-12-24，含返工修订）

- 需求编号：kanban-zkfin-format-linebreak ｜ W：W36 ｜ 开发：开发-大南山 ｜ 验收人：主人
- 规格：`D:\workspace\work\qpw_zkware\zkprojects\zktrader1.0\kanban\kanban-zkfin-format-linebreak-需求规格.md`；验收单 v1：`...\kanban\验收单\kanban-zkfin-format-linebreak.md`
- worktree：`D:\orcaworkspaces\trading-review-frontend\w36-zkfin-linebreak`（`fix/w36-zkfin-linebreak`，基线 `feat/w18-home-latest-date@bcea86c`＝@73f1e6d+W18 docs）
- 数据：`D:\wsl_cache\workspace\trading-review-data\{frontend-data,kline-data,zkfin-data}`；20261218 `risk_warnings_part2_2026_12_18.md` 的「主要资产风险提示」「top5资产变动风险提示」含 `</br>`；现网 8082 另有 20261219 数据（`risk_warnings[_part2]_2026_12_19.md`）。

## 调研结论（CRG：worktree 已 build，190 files/1777 nodes）
- 数据链：legacy markdown → `markdownTable.ts` → `zkfinLegacy.ts:168 parseLegacyRiskRows` 把「风险内容」同时写入 `content`/`rawMarkdown`（保留 `<br>`/`</br>`）；`zkfin.ts:219 parseRiskWarningRows` 分别取 `content`/`raw_markdown`（可不同）。`zkfinRepository.ts` 按日取 `daily_report/risk_warnings[_part2]_YYYY_MM_DD.md`。
- 渲染出口：`AnalysisRiskPortfolio.vue:137` `analysis.summary.text`；`:169-171` `drawdown_note`；`:199` `point.text||point.content`；`:242` `risk.content||risk.id`（summary）；`:244` `risk.rawMarkdown`（.risk-raw）。`ZkfinCard.vue`/`ZkfinDashboard.vue`/`AssetOverview.vue` 无 `<br>` 自由文本；他处发现复用同组件。
- 新建：`src/utils/lineBreak.ts` `splitLineBreakLines(text)`（`<br>`/`<br/>`/`<br />`/`</br>` 大小写不敏感 + `\r\n`/`\n`/`\r` 拆行、trim、去空行）；`src/components/common/LineBreakText.vue`（prop `text`，逐行 `{{ line }}` + 模板自有 `<br>`，禁 `v-html`，Vue 插值转义）。
- 最小文件集：`src/utils/lineBreak.ts`、`src/utils/lineBreak.test.ts`、`src/components/common/LineBreakText.vue`、`src/components/common/LineBreakText.test.ts`、`src/components/zkfin/AnalysisRiskPortfolio.vue`、`src/components/zkfin/AnalysisRiskPortfolio.test.ts`、本 plan。其余不动。

## 约束核对表（验收单 v1 #1–#4）
| # | 约束 | 落实 |
|---|---|---|
| 1 | 逐行、无字面标签 | `<br>` 变体与 `\n` 经 LineBreakText 分行；单测+真实 DOM/截图 |
| 2 | 安全/口径 | 无 v-html、插值转义；不改 adapter/repository/数据源 |
| 3 | 回归 | test/type-check/build 全过；首页/策略看板/区间统计正常；console 0 error |
| 4 | 红线 | 仅 `fix/w36-zkfin-linebreak` push（禁 force）；不合 main、不部署（投件由运维）、不读 key、不动未跟踪资料；不提交 `.code-review-graph/`、`dist/`、`.work/`、`node_modules/` |

## dev完成与交付点（2026-12-24）
- 分支 `fix/w36-zkfin-linebreak`；提交 `75b3043` plan、`19602b4` test 先红、`a8d1fdc` fix、`56c4f31` docs 回写；`git show --stat`：test 3 files +142，fix 3 files +50/-5（`src/utils/lineBreak.ts`、`src/components/common/LineBreakText.vue`、`AnalysisRiskPortfolio.vue` 5 处接入）。
- 验证 exit 0：`npm run test:run`（60 files/529 tests）、`npm run type-check`、`npm run build`；CRG update=0；headless Chrome 23/23 PASS（20261218 主要资产 8 行/7br、top5 5 行/4br、portfolio 12 行/11br，无 `<br` 字面、无 img/script；首页/策略看板/区间统计正常；console error 0，既有 404 49 条）。
- 产物：`dist-w36-56c4f31.tar.gz`（2223322 B，sha256 a7040654…e8f7b，56 entries，根含 index.html，无数据目录/.env）；已送 `.12`→`.10` 并上线 8082；11:55 现网复测 23/23 PASS（index sha256 af97dcc5…）。日志/截图/DOM 在 `.work/w36/`、`.work/w36/verify-8082/`。

## 修订（2026-12-24 返工：风险提示每条重复显示两遍）
- 缺陷：运维-看板现网复测 8082 发现每条风险内容显示两遍、第二块后带「来源: part2」，影响全部风险条目；数据端无重复（`risk_warnings_part2_2026_12_19.md` 主要资产仅 1 行）。根因：legacy `parseLegacyRiskRows` 把同一字符串同时写入 `content`/`rawMarkdown`；W36 把 `.risk-raw` 也改用 `LineBreakText` 后，展开区 `risk.rawMarkdown` 与 summary 的 `risk.content` 双输出变成可见重复。
- 修复（渲染层最小改动）：`AnalysisRiskPortfolio.vue:244` `.risk-raw` 仅在 `risk.rawMarkdown && risk.rawMarkdown !== risk.content` 时渲染（相同则跳过第二段）；保留 summary 的 `LineBreakText` 换行渲染，不改 legacy adapter/model（normalized 源 content≠rawMarkdown 仍显示两段）；不改 20261218 换行效果，不改其他页面。
- TDD：先在 `AnalysisRiskPortfolio.test.ts` 补红测——(a) `content === rawMarkdown`（legacy 形态，含 `<br>`）时 `.risk-raw` 不渲染且该条文本只出现 1 次、summary 仍按行并有 `<br>`；(b) `rawMarkdown !== content` 时两段仍各自渲染；(c) 模拟 20261219 风险条目（主要资产 1 条 + top5 1 条）每条仅一处、无字面 br。再改 `AnalysisRiskPortfolio.vue` 条件转绿。
- 验证（返工）：`npm run test:run`、`type-check`、`build` 全过（日志 `.work/w36-r2/`）；重建 dist 后起本地静态服务（映射三数据目录并补 20261219 数据）headless Chrome 复测：`20261219&tab=analysis` 每条风险仅显示一处且换行正常、DOM 无 `<br`/`</br>`/`&lt;br` 字面；`20261218&tab=analysis` 换行不回退；首页/策略看板/区间统计正常；JS console error/异常 0、网络失败 0、5xx 0；存截图/DOM `.work/w36-r2/`。
- 交付：同分支追加 commit 并 push（禁 force）；重建 dist 按同格式打 `dist-w36-<sha7>.tar.gz` + 同名 `.sha256` + 一行 manifest（repo/branch/commit/build_time，根含 index.html，无数据目录/.env），投 `cicd-12-e3:/home/zkware/inbox/kanban/`（可直连时同投 `.10:/home/zkware/inbox/kanban/`）；投后回执运维组长（`--on cicd-12-e3`）与开发组长；证据更新 `W36-zkfin换行-修复证据-2026-12-24.md`。

## 返工完成与交付点（2026-12-24）
- 分支 `fix/w36-zkfin-linebreak`；返工提交 `79ca690` test 先红（`AnalysisRiskPortfolio.test.ts` +67，含 legacy 同字段去重、normalized 两段、20261219 两条目模拟）、`77d290f` fix（`AnalysisRiskPortfolio.vue` `.risk-raw` 条件加 `rawMarkdown !== content`）；未改 adapter/model/数据。
- 验证 exit 0：`npm run test:run`（60 files/532 tests）、`npm run type-check`、`npm run build`（dist 根 index.html，无数据目录/.env）；CRG update=0（Incremental: 3 files updated）。红测 `red-unit.log` EXIT=1（2 failed：legacy 重复、20261219 重复），绿测 `green-unit.log` EXIT=0（9 passed）。
- 本地 headless Chrome 复测 34/34 PASS（`verify-run.log`、`verify-summary.log`、`dom-20261219.txt`、`dom-20261218.txt`、`20261219-*.png`、`20261218-*.png`）：20261219（10 条）展开前后 `.risk-raw`=0、每条文本仅一处（btc今日余额=1、usde今日变动=1）、主要资产 8 行/7br、top5 5 行/4br、DOM 无 `<br`/`</br`/`&lt;br`、风险区无 img/script；20261218 不回退（11 条，主要资产 8 行/7br、top5 5 行/4br、portfolio 12 行/11br、`.risk-raw`=0、无重复）；首页/策略看板/区间统计正常；JS console error 0、网络失败 0、5xx 0（既有 404 共 81 条）。
- 证据目录：`.work/w36-r2/`（`red-unit.log`、`green-unit.log`、`test-run.log`、`type-check.log`、`build.log`、`crg-update.log`、`git-show-stat.txt`、`verify-*.log`、`dom-*.txt`、`*.png`、`package.txt`）。
