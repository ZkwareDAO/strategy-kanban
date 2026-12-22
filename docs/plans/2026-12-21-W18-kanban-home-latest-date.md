# W18 kanban 首页最新日期与空态卡 实现 plan（2026-12-21）

- 需求编号：kanban-home-latest-date-zkfin ｜ W：W18 ｜ 开发小组：开发-大南山 ｜ 验收人：主人
- 需求规格：`D:\workspace\work\qpw_zkware\zkprojects\zktrader1.0\kanban\kanban-home-latest-date-zkfin-需求规格.md`
- 验收单 v1：`...\kanban\验收单\kanban-home-latest-date-zkfin.md`
- 项目档案/产品 AGENTS/原话：`...\kanban\项目档案.md`、`AGENTS.md`、`chat\kanban-home-latest-date-zkfin.md`
- 仓库/worktree：`D:\orcaworkspaces\trading-review-frontend\w18-home-latest`（分支 `feat/w18-home-latest-date`，基线 `feat/w10-kanban-v1@e3e1d5b`；`public/{frontend-data,kline-data,zkfin-data}` 已建 junction 指向 `D:\wsl_cache\workspace\trading-review-data\`，gitignore 内）
- 真实数据现状（2026-12-21 实测，规格 v2 口径）：策略 catalog 最新 `20261214`（.11 自 12-15 无产出）；zkfin 目录 20261214~20261221 存在，但各目录 `daily-asset-report.md` 内数据日期：`20261214→2026-12-14`、`20261217→2026-12-17`、`20261218→2026-12-17`（滞后一日）、`20261219/20261220/20261221→2026-12-18`（同一份 12-18 资产数据）；→ **zkfin 资产数据最新日 = 2026-12-18**（不是目录名 20261221），最新可用日 = max(20261214, 20261218) = **2026-12-18**。`datasource.config.json`：`zkfinSource=legacy-markdown`、`zkfinBaseUrl=/zkfin-data`。

## 调研结论（CRG 定位：feat/w18-home-latest-date 已 build，187 files/1725 nodes）

- **首页视图**：`src/views/DailyDashboard.vue`——`onMounted` 在 legacy 下跳过 `getLatestHomeDay()` 且 `latestAvailable=''`；「最新数据」按钮 `v-if="zkfinSource !== 'legacy-markdown'"` 被隐藏；默认日期 `preferredCompactDate(route.query.date, appStore.date, zkfinLatest='', today)`；`allEmpty` 判四卡全无；`showLatestHint` 依赖 `latestAvailable`。
- **卡片组件**：`src/components/dashboard/CardShell.vue` 根节点 `v-if="card.status !== 'ready' || card.hasData"` → ready 且无数据时整卡消失；子卡 `StrategyCard.vue`、`ReplayCard.vue`/`DiscoveryCard.vue`（经 `RunCard.vue`）、`ZkfinCard.vue` 均套 CardShell。
- **首页数据服务**：`src/services/dailyDashboard.ts`——`loadHomeDashboard/loadHomeCard/loadStrategyCard/loadReplayCard/loadDiscoveryCard/loadZkfinCard`（legacy 走 `deps.getZkfinAsset(day)` → `zkfinRepository.getAssetReport(day)`）、`getLatestHomeDay`（目前仅合并 strategy catalog 与 normalized zkfin catalog，legacy 忽略）、`probeHomeCatalogs`（legacy 用 `getSelectedDayProbe`）。
- **zkfin legacy 仓储**：`src/data/repository/zkfinRepository.ts`——`readLegacyAssetReport(day)` 读 `portfolios/YYYYMM/YYYYMMDD/daily-asset-report.md`（`legacyDayFile`，404 返回 null 不缓存、有 in-flight 去重 `legacyAssetPromises`、正缓存 `legacyAssetCache`）；`getCatalog()` legacy 返回 `[]`；`getSelectedDayProbe(day)` 仅探所选日；`getAssetReport/getAssetRange/resolveLegacyDataDate/getSummary/getAnalysis/getRisks/getPortfolios/getDebts`。
- **日期工具**：`src/utils/compactDate.ts`（`preferredCompactDate/shiftCompactDate/isAfterToday/toCompactDate`）；`src/services/catalog.ts`（`getLatestCatalogDay`）。
- **日期选择/策略看板**：`src/components/common/DateStepper.vue`（`el-date-picker` 无 `disabled-date`，仅「后一日」按今天禁用）；`src/views/StrategyOverview.vue`（默认日期 `getLatestCatalogDay()`；`handleDateChange` → `strategyStore.fetchRuntimes(date)` + `loadPerformance(date)`）；`StrategyList.vue` 用 DateStepper；`DailyReplayOverview.vue`、`PerformanceOverview.vue`（默认区间 catalog 最新往前 7 天；区间统计按 `catalog.filter(hasLive)` 取天）、`TokenDetailV2.vue` 默认日期用 catalog。
- **测试基线**：`src/services/dailyDashboard.test.ts`、`catalog.test.ts`、`utils/compactDate.test.ts`、`components/dashboard/CardShell.test.ts`、`components/dashboard/ZkfinCard.test.ts`、`views/ZkfinDashboard*.test.ts`、`data/repository/zkfinRepository.test.ts`、`zkfinLegacyRepository.test.ts`、`components/strategy/StrategyList.test.ts` 等 53 个 test 文件；`npm run test:run`、`npm run type-check`、`npm run build`。
- **复用/扩展/新建**：
  - 复用：`CardShell` 体系、`dailyDashboard` 依赖注入模式（测试注入 mock deps）、`zkfinRepository` 的 legacy 读取与 in-flight 去重、`compactDate` 工具、`scripts/dev-data-server.mjs`/vite 数据映射思路。
  - 扩展：`CardShell` 增加空数据占位渲染；`DailyDashboard.vue` 恢复 legacy 最新日与按钮、默认日期逻辑；`dailyDashboard.ts` 的 `getLatestHomeDay` 支持 legacy zkfin 有界向前探测；`zkfinRepository` 增加 legacy 最新可用日探测（有界回探 `portfolios/YYYYMM/YYYYMMDD/daily-asset-report.md`，404 跳过）；`DateStepper` 仅限制未来日期（不锁 catalog）。
  - 新建：纯函数辅助（如 `resolveHomeDefaultDate`、legacy 最新日探测边界常量）与对应单测。

## 约束核对表

| 约束 | 取值 | 来源 |
| --- | --- | --- |
| 基线/分支 | 从 `feat/w10-kanban-v1@e3e1d5b` 新建 `feat/w18-home-latest-date`（新 worktree `w18-home-latest`）；不合 main、不 push main；功能分支可 push（禁 force） | 派单/规格 |
| 最新可用日 | `max(策略 catalog 最新可用日, zkfin 资产数据日)`，均 ≤ 今天；现为 max(20261214, 20261218) = **20261218** | 规格 v2/验收 v2 #3 |
| zkfin 数据日口径 | 以 `portfolios/YYYYMM/YYYYMMDD/daily-asset-report.md` 内数据日期（`Date`/「数据日期」）为准，**不得按目录名**；仅当报告数据日期 == 所选日期才算该日 zkfin 有当日数据；目录存在但报告日期不符（20261219~21 均为 12-18）→ 当日无数据/空态/提示最近数据日 12-18 | 规格 v2/验收 v2 #2 |
| zkfin legacy 最新日 | 无索引，有界向前探测报告文件（从今天起向前最多 31 天），取报告内数据日期（现为 2026-12-18）；404 跳过、不无限扫描；网络/5xx 不误判为命中 | 规格 v2/派单 |
| 首页当日卡片 | zkfin 该日有数据 → 正常 D 卡；A/B/C 无数据 → 显示「当日无数据」占位卡（不整卡消失）；四类全无 → 保留整页空态；`?date=20261221` 不得把 12-18 资产当 12-21 展示 | 规格 v2/验收 v2 #1/#2 |
| 首页默认日期（无 query） | 优先今天（当天有任一数据：zkfin 当日数据或 strategy catalog）；否则最新可用日（现 20261218）；再否则今天（展示空态/提示） | 规格 v2/验收 v2 #3 |
| 「最新数据」按钮 | legacy-markdown 下恢复显示，点击切到最新可用日；无最新可用日时禁用 | 规格/验收 #2 |
| 策略看板/区间统计日期 | 可手选任意日期 ≤ 今天（不锁 catalog 最新日；仅未来日期不可选/提示）；无数据给空态/提示不报错；原区间统计功能与口径（catalog hasLive 等）回归不变 | 规格/验收 #3 |
| 数据只读 | 纯前端静态读取；不改数据源/数据格式/区间统计口径；不读 key；不部署、不合流 | 规格/红线 |
| 工程 | commit 带 `[W18]`；plan 落 repo `docs/plans/` 并镜像 zkprojects `pr3f/r2c/2026-12-21/`；证据 `.work/w18/`（不提交）；`.code-review-graph/` 不提交；不直接改 wb/版本需求 | 派单/规格 |

## 实现任务（TDD：先红后绿）

### Task 0 基线确认与 CRG
- `git status` 干净、HEAD=e3e1d5b 分支 `feat/w18-home-latest-date`；跑一遍 `npm run test:run` 记录基线（如既有失败记录原始输出，不顺手修范围外问题，报组长）。
- CRG：已在本 worktree build；改完代码跑 `code-review-graph update`；`.code-review-graph/` 不提交。

### Task 1 服务层：zkfin 数据日期口径、legacy 最新可用日与首页默认日期（先写单测）
1. `src/data/repository/zkfinRepository.ts` 新增 legacy 数据日期解析（**规格 v2 核心**）：
   - **最新资产数据日**（如 `getLatestAvailableDataDay(today, maxLookbackDays)`）：从 `today`（YYYYMMDD，UTC 今天）起逐日向前最多 `MAX_LEGACY_LOOKBACK_DAYS`（31 天，常量导出）天，读 `portfolios/YYYYMM/YYYYMMDD/daily-asset-report.md` 并解析表内数据日期（现有 `readLegacyAssetReport`/`parseLegacyAssetReport` 已有，但注意其按目录缓存）；命中报告的 `date` 即 zkfin 资产数据日（实测 dir 20261221 报告日期=2026-12-18 → 返回 `20261218`）；404 跳过；5xx/网络错误不作为命中（跳过该日继续/记录，不无限扫描）；全部未命中返回 `''`。
   - **按数据日期取资产**（如 `getAssetForDataDate(day)`）：所选日 D 的 zkfin 当日数据 = 某目录的 `daily-asset-report.md` 报告数据日期 == D 的资产行。因目录是同步日、数据日期可滞后（实测 dir 20261218 报告为 12-17，dir 20261219/20/21 报告为 12-18）：先看 dir D，再向后有界探测 dir D+1..D+LOOKAHEAD（建议 7 天，不超过今天+1 或到 404 停）；命中 `asset.date === iso(D)` 返回该 asset（保留 `sourceDay` 为承载目录），否则返回 `null`。`D=20261221`：dir 21 报告日期 12-18 ≠ 21、无更晚目录 → `null`（不得把 12-18 资产当 12-21）。`D=20261218`：dir 18 报告 12-17，dir 19 报告 12-18 → 返回 12-18 资产。
   - 保持现有 `getAssetReport/getAssetRange/resolveLegacyDataDate/getSelectedDayProbe` 行为不变（ZkfinDashboard 回归），新方法独立供首页用；不请求汇总 CSV/目录索引。
   - 单测（`zkfinRepository.test.ts` 或新测试）：最新数据日：dir today 报告 12-18 → `20261218`；今天目录缺失/404 回退；超过上界返回空且请求次数有界；5xx 不误判为命中。按数据日取资产：D=20261218 经 dir+1 命中 12-18；D=20261221 返回 null；D=20261214 dir 当日命中；报告缺失/404 不报错。
2. `src/services/dailyDashboard.ts`：
   - `loadZkfinCard` legacy 分支改用按数据日期取资产（`getAssetForDataDate(day)`，deps 注入新可选 dep，默认调 repository）：asset 为 null（报告日期≠所选日）→ `ready(null, false)`（首页显示占位/空态）；命中则 D 卡显示该日资产（`row.date` 为所选日 ISO）。
   - `getLatestHomeDay`：策略 catalog 最新（≤ 今天）与 zkfin 最新数据日（normalized: `getZkfinCatalog()`；legacy: `getLatestAvailableDataDay(today)`）取 max；两者都无返回 `''`；deps 注入可测，既有测试不破。
   - 抽取纯函数（如 `resolveHomeDefaultDate({ queryDate, todayHasData, latestAvailable, today })`）：有 query 用 query；无 query 时今天有数据→今天；否则 latestAvailable→latestAvailable；否则 today。
   - 单测覆盖：legacy 下 max(20261214, 20261218)=20261218；`loadZkfinCard('20261221')` 无数据（不展示 12-18）；`loadZkfinCard('20261218')` 有 12-18 数据；今天有数据优先今天；今天无数据用最新可用日；全无回退今天；normalized 行为不回退。

### Task 2 首页 UI：占位卡 + 最新数据按钮 + 默认日期
1. `CardShell.vue`：新增可选 prop（如 `emptyText?: string` / `showEmpty?: boolean`）；`ready && !hasData` 且允许占位时渲染卡片（保留标题、链接位）并在内容区显示「当日无数据」占位（样式与 `.card-state` 一致，最小高度保持）；`loading`/`error` 行为不变；未传 prop 时保持旧行为（不破坏其他页面/既有测试）。单测更新/新增 `CardShell.test.ts`。
2. `DailyDashboard.vue`：
   - `onMounted`：始终调用 `getLatestHomeDay()` 设 `latestAvailable`（legacy 也设）；默认日期用 Task 1 纯函数（无 query 时优先今天有数据，否则最新可用日，否则今天）；更新 query 与 appStore；`autoRefresh` 的 legacy baseline 逻辑保留。
   - 「最新数据」按钮：去掉 legacy 隐藏条件，`latestAvailable` 为空时禁用；点击 `goLatest()` 切到最新可用日并加载（20261221 展示 zkfin 数据）。
   - 占位卡：非 `allEmpty` 时，A/B/C 无数据卡传 `emptyText="当日无数据"` 显示占位；`allEmpty` 为 true 时保留整页空态（`.whole-empty`），不显示占位卡（或按测试固定为与整页空态一致，不重复堆叠）；`showLatestHint` 在 legacy 下也能工作（有 latestAvailable 且当前空时提示最近有数据日期）。
   - 组件/逻辑单测（可测抽出的逻辑 + `@vue/test-utils` 挂载 DailyDashboard 并 mock 路由/仓库，参考 `ZkfinDashboard.test.ts` 模式）：`?date=20261218` 渲染 D 卡（12-18 资产）+ 3 张「当日无数据」占位；`?date=20261221` 四类全无渲染整页空态（不展示 12-18 资产）+ 最近有数据日期 2026-12-18 提示；legacy 显示「最新数据」按钮且点击切到 20261218。
3. `ZkfinDashboard.vue` 回归：不改其行为（首页改动仅影响 DailyDashboard/CardShell；若 CardShell 默认行为保持，ZkfinDashboard 测试应全绿）。

### Task 3 策略看板/区间统计日期
1. `DateStepper.vue`：可手选任意日期（不按 catalog 限死）；仅未来日期不可选（`el-date-picker` 加 `disabled-date` 仅禁用 > 今天，`step` 后一日已按 `isAfterToday` 禁用）；`onPick` 对非法/未来值防御。
2. `StrategyOverview.vue` / `StrategyList.vue` / `DailyReplayOverview.vue` / `PerformanceOverview.vue` / `TokenDetailV2.vue`：核对无 catalog 上限锁定；手选 `20261221`（策略无数据）时显示空态/提示、不抛错、不卡死；`PerformanceOverview` 区间统计按 catalog `hasLive` 过滤口径不变；`TokenDetailV2` 默认日期保持 catalog 最新（有数据）即可，不要求改默认。
3. 单测：`compactDate.test.ts`/`StrategyList.test.ts` 或新增测试覆盖：日期 20261221 可传入并触发查询；无数据返回空态不报错；12-14 区间口径测试保持通过。

### Task 4 构建与真实数据验证（证据 `.work/w18/`）
1. `npm run test:run`（全绿，贴原始输出/exit code；新增测试先红后绿记录）、`npm run type-check`、`npm run build`（全过；如 build 因 public 真实数据拷贝慢/大，记录耗时，不提交 dist）。
2. 本地静态服务挂真实数据：`dist` + 数据映射（可用 `scripts/dev-data-server.mjs` 或自写 `.work/w18/serve.mjs` 把 `/frontend-data`、`/kline-data`、`/zkfin-data` 映射到 `D:\wsl_cache\workspace\trading-review-data\*`，避免把真实数据复制进 dist/提交）。
3. 浏览器核验（Chrome DevTools MCP 或 headless Chrome，记录 console/网络；按规格/验收单 v2）：
   - `/?date=20261218`：D·当日 zkfin 卡显示 12-18 资产真实数据（总资产约 1,245,841、净资产约 825,832 等非空），A/B/C 三卡显示「当日无数据」占位不消失；
   - `/?date=20261221`：不得把 12-18 资产当 12-21 展示——视为当日无数据 → 四类全无整页空态 + 最近有数据日期 2026-12-18 提示（D 卡不显示 12-18 数值）；
   - `/`（无 query）：默认日期 = 20261218（今天 20261221 无当日数据，最新可用日 = max(20261214, 20261218)）；显示「最新数据」按钮；从其他日期点「最新数据」切到 20261218 并展示 zkfin；
   - `/?date=20261214`：四卡正常回归（策略 A/B/C 有数据 + zkfin 12-14 资产）；
   - `/strategy?date=20261221` 与手选 20261221：空态/提示、不报错；`/strategy?date=20261214` 与 `/strategy?tab=performance&...` 12-14 区间统计回归正常；
   - console 0 error；桌面与 375px 无横向溢出；截图 `home-20261218.png`、`home-20261221-empty.png`、`home-20261214.png`、`strategy-20261221.png`、`strategy-performance-20261214.png`、375 截图等。
4. 证据落 `.work/w18/`（原始输出、curl/console 记录、截图、git show --stat）；commit 带 `[W18]`（如 `feat: W18 首页最新可用日与空态占位卡 [W18]`，可拆小 commit 均带 `[W18]`）；功能分支可 push（先 fetch、落后先 rebase、禁 force）；不合 main、不 push main、不部署；plan 回写 dev完成与交付点并镜像 zkprojects（协调者做）。

## 缺口/冲突
- **已按组长 2026-12-21 规格/验收单 v2 修订**：zkfin 数据日以 `daily-asset-report.md` 内数据日期为准（非目录名）；最新可用日 = max(20261214, 20261218) = 2026-12-18；`?date=20261221` 不展示 12-18 资产。
- **数据实测补充**（供复核）：dir 20261218 的 `daily-asset-report.md` 数据日期为 2026-12-17（滞后一日），12-18 资产在 dir 20261219/20/21 报告中；因此按数据日期解析 D 时需有界向后探测目录（D..D+7），`?date=20261218` 才可取到 12-18 资产，满足验收 v2 #1；`?date=20261221` 无任何目录报告日期=12-21 → 无当日数据，满足 #2。
- 数据现状（策略 12-15~12-21 无产出、zkfin 目录 19~21 与报告日期不一致）是数据源问题，不在 W18 修复范围。
- legacy 探测上界（回探 31 天、向后 7 天）与 5xx 处理为 plan 取值，如组长/主人另有口径列清单停下。

## W18 dev完成与交付点（2026-12-22 回写）

- 状态：**dev完成**，待 开发-test 独立复核 → 主人验收。
- 分支/commit：`feat/w18-home-latest-date` @ `cc84ac6` `feat: W18 首页最新可用日与空态占位卡 [W18]`（16 files changed，746 insertions(+), 45 deletions(-)：`zkfinRepository.ts` +69、`dailyDashboard.ts`、`DailyDashboard.vue`、`CardShell.vue`、`DateStepper.vue` 及四卡与单测 `zkfinDataDate.test.ts`/`dailyDashboard.test.ts`/`DailyDashboard.test.ts`/`CardShell.test.ts`/`DateStepper.test.ts`/`StrategyList.test.ts`）；已 push `origin/feat/w18-home-latest-date`（与本地 0/0 同步，禁 force）；未合 main、未 push main、未部署。
- 验证证据（`.work/w18/`）：
  - `npm run test:run`：58 test files / 516 tests 全过 exit 0（`test-run.log`；`red-task1/2/3.log` 记录先红、`green-task1/2/3.log` 先红后绿）；
  - `npm run type-check` exit 0（`type-check.log`）；`npm run build` exit 0（约 1m11s，`build.log`，仅 chunk 体积提示）；
  - 真实数据静态服务（`.work/w18/serve.mjs` + `verify.mjs`，headless Chrome）：`?date=20261218` → D 卡 1,245,841.01 / 825,832.23 / 420,008.79 等 + A/B/C 三卡「当日无数据」占位（cardCount 4、emptyCardCount 3、wholeEmpty false）；`?date=20261221` → 整页空态 + 最近有数据日期 2026-12-18，无 12-18 数值（`home-20261221-empty.png`）；无 query 默认 20261218 且「最新数据」按钮切日（`home-default-20261218.png`、`home-click-latest.png`）；`?date=20261214` 回归（`home-20261214.png`，A/B/D 正常、C 卡占位见偏差）；`/strategy?date=20261221` 与手选 20261221 空态（`strategy-20261221.png`、`strategy-manual-20261221.png`）；12-14 区间统计回归（`strategy-performance-20261214.png`）；TokenDetailV2 20261221 空态（`token-detail-v2-20261221.png`）；console error 0 / exception 0（网络 404 均为缺失日/探针缺文件预期请求）；1440 与 375px 无横向溢出（`browser-verify.json`、`browser-summary.jsonl`、`home-20261218-375.png`、`strategy-20261214-375.png`）；截图含 `zkfin-20261218.png`。
- 偏差与说明：真实源 20261214 的 C 卡无 discovery 数据（`discovery/runs.csv` 最新 20260820、当日 `backtest_runs.csv` 无 discovery 行），按规格显示「当日无数据」占位（原 W10 为整卡消失），A/B/D 卡数据正常——属数据源现状，验收单 #5「20261214 四卡正常」请组长/主人按此口径核验；`dailyDashboard.test.ts` 一处旧 fixture 日期改为 12-18 以匹配规格 v2；CRG 已 update（不提交 `.code-review-graph/`）。
- 回执：已回执组长（`msg_60d7bab88fac`），待组长发起 开发-test 独立复核。

## W18-R1 返工（2026-12-22，独立复核未通过：0 Critical / 1 Major / 2 Minor）

> 复核结论：`zkprojects/zktrader1.0/pr3f/r2c/2026-12-22/W18-kanban-home-复核结论-2026-12-22.md`（38685a9）。验收单 #1–#4 与工程门禁均通过；仅 M1/m1 需修，在现有分支 `feat/w18-home-latest-date` 继续提交，不新开 W 号。

### 返工范围（只做这些）
1. **Major M1**：375px 首页在策略有数据日（`?date=20261214`）横向溢出 38px（innerWidth 375 / scrollWidth 413）——`StrategyCard.vue` 的 `.mini-row` grid 固定最小宽 `120+130+92+20=362px` > 375 视口卡片内容区约 266px，PnL 列被裁出屏。修：窄屏响应式（如 `@media (max-width: 640px)` 改两列/换行/`minmax(0,1fr) auto`，让名称/笔数·胜率/盈亏完整可见，不截断数值），复核 20261214 首页 375px 所有卡片无溢出（`scrollWidth==375`、无元素 right>innerWidth）。
2. **Minor m1**：375px 首页「最新数据」按钮文字竖排折行；`.date-tools`/`.latest-btn` 加 `white-space: nowrap`，`.page-heading`/`.date-tools` 窄屏允许换行/收紧日期选择器，按钮保持一行、不溢出。
3. **证据**：补 375px @ `?date=20261214` headless Chrome 截图与 `scrollWidth==375` 证据（`.work/w18-r1/`，含溢出元素扫描结果）；m1 修复后 375 首页「最新数据」按钮单行截图。
4. **回归重测**：`npm run test:run`、`npm run type-check`、`npm run build` 全过；20261218、20261221、20261214（1440 与 375）、策略看板 20261221 空态、区间统计 12-14 回归、console 0 error 全部重测（证据 `.work/w18-r1/`）。
5. **提交**：commit 带 `[W18]`（如 `fix: W18-R1 375 首页策略卡溢出与最新数据按钮折行 [W18]`）；push `origin/feat/w18-home-latest-date`（先 fetch、落后 rebase、禁 force、不合 main）；plan 回写 W18-R1 并镜像 zkprojects（协调者做）；不改 wb/版本需求；完成后回执组长，随后转 开发-test 增量复核。

### 不在 R1 范围（记录，不阻塞）
- m2：`npm run build` 会把 `public/` 三个数据 junction 拷贝进 `dist`（约 1.7G、耗时约 71s），`dist` 在 `.gitignore` 未入库未部署；组长 R1 未列入，保留为已知事项，不在本次改动。

### W18-R1 dev完成与交付点（2026-12-22）

- 状态：**W18-R1 dev完成**，待 开发-test 增量复核。
- 分支/commit：`feat/w18-home-latest-date` @ `c3f8ebb` `fix: W18-R1 375 首页策略卡溢出与最新数据按钮折行 [W18]`（2 files changed，+40：`StrategyCard.vue` +27、`DailyDashboard.vue` +13，均 scoped CSS）；已 push `origin/feat/w18-home-latest-date`（与远端同步，禁 force；未合 main、未 push main、未部署）。
- 修复：`StrategyCard .mini-row` 在 `≤640px` 改为左列（名称/笔数·胜率可换行）+ 右列盈亏 `nowrap` 完整显示；`.latest-btn` 加 `white-space: nowrap; flex: none`，`.date-tools` 窄屏允许换行并把日期选择器收紧到 150px。
- 证据（`.work/w18-r1/`）：`before-home-20261214-375.png` 复现 innerWidth 375 / scrollWidth 413、溢出 `strong.negative` right=413、按钮 4 行宽 41.3；`before/after-verify.json`、`before.log`/`after.log`/`dev.log`；修复后 `home-20261214-375` scrollWidth=375 且无 `right>innerWidth` 元素、按钮 lines=1 宽 81.3 高 32、dateTools right=351，A 卡 `new_dolphin / -2.9907` 与 C 卡占位均在；20261218/20261221/20261214 的 1440 与 375、策略看板 20261221 空态、区间统计 12-14 回归全部复测，JS console error 0 / exception 0（网络 404 仍为缺失日/探针既有请求）；截图 `home-20261214-375.png`、`home-20261214-1440.png`、`home-20261218-*.png`、`home-20261221-*.png`、`strategy-*.png`、`strategy-performance-20261214-1440.png`。
- 门禁：`npm run test:run` 58 文件/516 用例 exit 0（`test-run.log`）、`npm run type-check` exit 0（`type-check.log`）、`npm run build` exit 0（约 1m9s，`build.log`）；未改 docs/plans/wb、未处理 m2；无阻塞。
- 回执：已回执组长（`msg_7ce7042ed057`），待转 开发-test 增量复核。

## W18-R2（2026-12-22 主人口径变更：无数据卡整卡隐藏）

> 规格 v2 已于 2026-12-22 更新为 R2 口径（文件中「目标 1」）、验收单 v3 冻结：无数据卡不再显示「当日无数据」占位灰框，改为**整卡隐藏**并让剩余卡自适应；其余口径（数据日期、默认日期/最新数据按钮、手选日期、区间统计回归）不变。原分支 `feat/w18-home-latest-date` 追加 commit，不新开分支/W 号。

### Task 1 组件与首页渲染（先改测试预期，再实现）
1. `CardShell.vue`：恢复「ready 且无数据 → 整卡不渲染」的原始行为（去掉 W18 的占位渲染与 `emptyText`/`showEmpty` 相关逻辑及传参）；loading/error 行为不变。
2. `DailyDashboard.vue`：A/B/C/D 仅渲染「非 ready 或无数据」的卡——即 `ready && hasData` 才渲染；ready 且无数据（含 D 卡 zkfin 当日无数据）整卡隐藏；移除四张卡的占位传参。
3. 自适应布局（不留空洞）：
   - 可见卡数 = 1 → 单列铺满（`grid-template-columns: 1fr` 或 `grid-column: span 2`），D 卡占满行、不留半边空白；
   - 可见卡数 = 2 → 两列各一；
   - 可见卡数 = 3（如 20261214 A/B/D）→ 两列网格 + 最后一张跨两列（或等价无空洞排布），不留空灰位；
   - 可见卡数 = 0（四类全无）→ 保留整页空态提示（「该日暂无数据」等一行/块，不白屏不报错），卡片区不渲染。
   - 计算可用 `visibleCardCount`（`cards` 中 ready&&hasData 的数目）；样式类如 `card-grid--one` / `card-grid--odd`（≤1050px 单列断点仍保持 1 列）。
4. `showLatestHint` 保留：全无数据且 `latestAvailable !== selectedDate` 时提示最近有数据日期并可点击切日（R1 既有行为保留）。

### Task 2 测试与回归
- 更新/新增单测：`CardShell.test.ts` 恢复「ready 无数据不渲染」断言；`DailyDashboard.test.ts` 改为 `?date=20261218` 仅 D 卡可见、A/B/C 不在 DOM；`?date=20261221` 整页空态且无卡片；`?date=20261214` A/B/D 可见、C 不在 DOM；可见卡数 1/3 时的布局类断言。
- 不改数据日期/默认日期/最新数据/DateStepper/策略看板逻辑；516 用例不回归（更新后的用例数允许变化，须全绿）。

### Task 3 验证与证据（`.work/w18-r2/`）
1. `npm run test:run`、`npm run type-check`、`npm run build` 全过（原始输出/exit code）。
2. 真实数据 headless Chrome（1440 与 375）：
   - `?date=20261218`：**仅 D 卡可见**（1,245,841.01 / 825,832.23 / 420,008.79），A/B/C 不在 DOM/不可见、无空灰框残影；单卡铺满/无空洞；截图 1440 + 375 各一张；
   - `?date=20261214`：A/B/D 正常、C 整卡隐藏；三卡排布无空洞；375 无横向溢出（`scrollWidth==375`、无 `right>innerWidth`）；
   - `?date=20261221`：整页空态提示、无卡片、不报错；
   - 无 query 默认 20261218 与「最新数据」按钮切日；策略看板 20261221 空态；区间统计 12-14 回归；console 0 error / exception 0（404 为缺失日/探针既有请求）；
   - 证据：单卡/三卡组合截图（`home-20261218-*.png`、`home-20261214-*.png`）、空态截图（`home-20261221-*.png`）、布局测量（grid 列数/卡片数/空洞扫描），原始 log。
3. commit 带 `[W18]`（如 `fix: W18-R2 无数据卡整卡隐藏与自适应排布 [W18]`）；push `origin/feat/w18-home-latest-date`（先 fetch、落后 rebase、禁 force、不合 main、不 push main）；不改 docs/plans（协调者回写）、不改 wb/版本需求；完成后回执组长，转 开发-test 增量复核。
- 不变项：数据日期口径（报告内 Date + D..D+7）、默认日期/最新数据按钮、策略看板手选日期、R1 的 375 mini-row 与 latest-btn 修复。

### W18-R2 dev完成与交付点（2026-12-22）

- 状态：**W18-R2 dev完成**，待 开发-test 增量复核（验收单 v3 #1/#5 R2 口径）。
- 分支/commit：`feat/w18-home-latest-date` @ `91117d9` `fix: W18-R2 无数据卡整卡隐藏与自适应排布 [W18]`（9 files changed，+92/−73：`CardShell.vue`、`DailyDashboard.vue`、四子卡/RunCard、`CardShell.test.ts`、`DailyDashboard.test.ts`）；已 push `origin/feat/w18-home-latest-date`（未合 main、未 push main、未部署）。
- 实现：移除 CardShell/子卡 `emptyText` 占位逻辑，恢复 `ready && !hasData` 整卡不渲染；DailyDashboard 按可见卡数套 `card-grid--one`（单卡铺满）/`card-grid--odd`（3 卡末卡跨两列）；0 卡不渲染卡片区、保留整页空态与最近有数据日期提示；数据日期/默认日期/最新数据/手选日期/R1 375 修复均不变。
- 证据（`.work/w18-r2/`）：先红 6 个 DailyDashboard 用例（`red-tests.log`）→ 后绿 12/12（`green-tests.log`）；`npm run test:run` 58 文件/516 用例 exit 0（`test-run.log`）、`type-check` exit 0、`build` exit 0（约 1m14s，`build.log`）；headless Chrome（`after-verify.json`、`verify.log`、`measure.mjs`）：`?date=20261218` 仅 D 卡（1,245,841.01 / 825,832.23 / 420,008.79）A/B/C 不在 DOM、1440/375 单列铺满无占位灰框（`home-20261218-1440/375.png`）；`?date=20261214` A/B/D 可见、C 隐藏，1440 两列 A/B + D 跨列 1392px 无空洞，375 `sw=375` 无 `right>innerWidth`（`home-20261214-1440/375.png`）；`?date=20261221` 整页空态无卡片区（`home-20261221-1440/375.png`）；无 query 默认 20261218 与「最新数据」切日（`home-default-*.png`、`home-click-latest-1440.png`）；策略看板 20261221 空态、区间统计 12-14 回归（2 条策略）；jsErr 0 / exception 0（404 为缺失日/探针既有请求）。
- 回执：已回执组长（`msg_96f113e9da80`），待转 开发-test 增量复核。

### W18-R2 追加（2026-12-22 主人口径：去掉卡片标题 A/B/C/D 序号）

- 卡片标题改纯标题：`策略每日收益` / `每日回放` / `单日策略发现` / `当日 zkfin`（去掉 `A · `/`B · `/`C · `/`D · ` 前缀）。
- 同源扫一遍看板内引用这些卡片的文案、alt/aria-label/title、空态或提示文字中的 A/B/C/D 序号一并去掉；`查看每日收益 →`/`查看每日回放 →`/`查看策略发现 →`/`查看 zkfin 看板 →` 只保留功能名。
- 同步改受影响测试快照/断言；`npm run test:run`、`type-check`、`build` 全过、console 0 error；headless 复核 `?date=20261215` 仅「当日 zkfin」卡标题不带 D、`?date=20261214` 三卡标题不带字母。
- 只改标题与文案，不动数据日期/布局口径、不动其他文件；commit 带 `[W18]`，同分支追加 push（禁 force、不合 main）；回执组长，开发-test 以最终 commit 为复核对象。

#### W18-R2 追加 dev完成与交付点（2026-12-22）

- 分支/commit：`feat/w18-home-latest-date` @ `73f1e6d` `fix: W18-R2 去除卡片标题字母序号 [W18]`（5 files changed，+45/−15：`StrategyCard.vue`、`RunCard.vue`、`ZkfinCard.vue` 三行标题文案 + `CardShell.test.ts`、`DailyDashboard.test.ts`）；已 push origin 同名分支（未合 main、未 push main、未部署）。
- 文案：标题改 `策略每日收益` / `每日回放` / `单日策略发现` / `当日 zkfin`；同源扫描卡片 aria-label/title/空态与四个「查看…→」链接无 A/B/C/D 残留；链接保持「查看每日收益 →」「查看每日回放 →」「查看策略发现 →」「查看 zkfin 看板 →」。
- 验证（`.work/w18-r2-add/`）：先红 3 个标题断言→后绿 13/13（`red-tests.log`/`green-tests.log`）；`npm run test:run` 58 文件/517 用例 exit 0（`test-run.log`）、`type-check` exit 0、`build` exit 0（约 1m6s）；headless Chrome（`verify.json`/`verify.log`）：`?date=20261215` 仅「当日 zkfin」卡（1,225,716.83 / 820,704.54 / 405,012.28）无 D、无 `[A-D] ·` 前缀、1440/375 单列、375 sw=375；`?date=20261214` 三卡标题为「策略每日收益」「每日回放」「当日 zkfin」、链接无字母、1440 两列+末卡跨列、375 sw=375；`?date=20261218` 回归仅「当日 zkfin」；jsErr 0 / exception 0（404 为缺失日/探针既有请求）；截图 `home-20261215-{1440,375}.png`、`home-20261214-{1440,375}.png`、`home-20261218-1440.png`。
- 回执：已回执组长（`msg_98b28c42eedf`）；最终复核对象 `73f1e6d`。
