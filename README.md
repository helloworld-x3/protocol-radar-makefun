# Protocol Radar

[![make.fun token radar bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/helloworld-x3/protocol-radar-makefun/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![Reward](https://make.fun/badge/token-radar-01/helloworld-x3/protocol-radar-makefun/reward.svg)](https://make.fun/bounty/token-radar-01)

Explore hypothetical market caps for protocols that record no token in make.fun’s sealed DefiLlama snapshot of 14 November 2026. The ranked board, full official watchlist, and observed comparables are searchable, filterable, and available as CSV. The detail views break down the valuation inputs, comparable protocols and research steps.

The model blends the market cap to TVL multiples of size-matched peers and adjusts for reported seven-day TVL change and time tracked. It estimates market cap conditional on a launch. Five held-out groups by token identity measure how often the ranges contain the recorded market caps of traded comparables. The other four groups calibrate the range in each test. On this snapshot, coverage increased from 38 to 73 of 90 observations, and the median point error factor was 3.79×. Those observations measure current traded markets and do not validate how a new token will trade.

Research plans include documented vault examples for [Steakhouse](https://www.steakhouse.financial/docs/risk-management/monitoring/vault-setup-and-controls), [Gauntlet](https://app.morpho.org/curator/gauntlet) and [Sentora](https://app.morpho.org/curator/sentora).

## Build and view

Run `node main.ts --input path/to/snapshot.json --output path/to/build` with Node.js 22.18+. Without flags, the program reads `/input/snapshot.json` and writes to `/output` in the contest container. The build includes the ranked JSON, dossier and screenshots. Open `dashboard/index.html` inside the build directory for the offline dashboard.
