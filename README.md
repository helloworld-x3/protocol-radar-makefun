# Protocol Radar

Explore hypothetical market caps for protocols that record no token in make.fun’s sealed DefiLlama snapshot of 14 November 2026. The ranked board, full official watchlist, and observed comparables are searchable, filterable, and available as CSV. The detail views break down the valuation inputs, comparable protocols and research steps.

The model blends the market cap to TVL multiples of size-matched peers and adjusts for reported seven-day TVL change and time tracked. The range reflects peer dispersion and missing observations. It is conditional on a token launch. The snapshot is the contest input and is read at runtime.

## Build and view

Run `node main.ts --input path/to/snapshot.json --output path/to/build` with Node.js 22.18+. Without flags, the program reads `/input/snapshot.json` and writes to `/output` in the contest container. The build includes the ranked JSON, dossier and screenshots. Open `dashboard/index.html` inside the build directory for the offline dashboard.
