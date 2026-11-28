import { createHash } from 'node:crypto';

// Valuations are conditional on a launch. The sealed input has no launch odds.
export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

const EXCLUDED = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const PRODUCT_NAME = /\b(?:wrapped|staked|staking)\b|^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b|\s(?:v\d+(?:\.\d+)?|\d+\.\d+)$/i;
const USD_LIMIT = 100_000_000_000_000;
const textOrder = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const tokenRecorded = (row: Protocol) => Boolean(row.gecko_id || row.symbol || (row.mcap_usd ?? 0) > 0);
const derivative = (row: Protocol) => EXCLUDED.has(row.category ?? '') || PRODUCT_NAME.test(row.name);

function family(category: string | null) {
  const type = category ?? '';
  if (/lend|cdp|credit/i.test(type)) return 'Credit';
  if (/dex|liquidity|derivatives|trading|options|market/i.test(type)) return 'Markets';
  if (/curator|yield|allocat|farm|vault/i.test(type)) return 'Vaults';
  if (/rwa|commodity|asset|stablecoin/i.test(type)) return 'Asset products';
  if (/chain|oracle|infra|privacy|index/i.test(type)) return 'Infrastructure';
  return 'Other';
}

export function parseSnapshot(text: string): Snapshot {
  const input = JSON.parse(text) as Snapshot;
  if (!input || !Number.isFinite(Date.parse(input.as_of)) || typeof input.source !== 'string' ||
      !Number.isFinite(input.floor_usd) || !Array.isArray(input.protocols) || !Array.isArray(input.watchlist)) {
    throw new Error('Invalid protocol snapshot');
  }
  const slugs = new Set<string>();
  for (const row of input.protocols) {
    if (!row.slug || !row.name || slugs.has(row.slug) || !Array.isArray(row.chains) ||
        !Number.isFinite(row.tvl_usd) || row.tvl_usd <= 0) throw new Error('Invalid or repeated protocol in input');
    slugs.add(row.slug);
  }
  if (input.watchlist.some((slug) => !slugs.has(slug))) throw new Error('Watchlist contains an unknown protocol');
  return input;
}

function quantile(sorted: number[], p: number) {
  const index = (sorted.length - 1) * p;
  const lo = Math.floor(index);
  return sorted[lo] + (sorted[Math.ceil(index)] - sorted[lo]) * (index - lo);
}

function nearest(rows: Protocol[], tvl: number, maximum: number) {
  return [...rows].sort((a, b) =>
    Math.abs(Math.log(a.tvl_usd / tvl)) - Math.abs(Math.log(b.tvl_usd / tvl)) || textOrder(a.slug, b.slug)).slice(0, maximum);
}

function observedLogs(rows: Protocol[]) {
  return rows.map((p) => Math.log(clamp(p.mcap_usd! / p.tvl_usd, .015, 4))).sort((a, b) => a - b);
}

function estimate(protocol: Protocol, universe: Protocol[], asOf: number) {
  const broad = nearest(universe, protocol.tvl_usd, 18);
  const same = universe.filter((item) => item.category === protocol.category && Boolean(protocol.category));
  const related = universe.filter((item) => family(item.category) === family(protocol.category));
  const cohort = same.length >= 3 ? same : related.length >= 3 ? related : broad;
  const group = same.length >= 3 ? (protocol.category ?? 'Category') : related.length >= 3 ? family(protocol.category) : 'Cross-category';
  const matches = nearest(cohort, protocol.tvl_usd, 10);
  const prices = observedLogs(matches);
  const broadPrices = observedLogs(broad);
  const blend = matches.length / (matches.length + 5);
  const multiple = Math.exp(blend * quantile(prices, .5) + (1 - blend) * quantile(broadPrices, .5));
  const observed = protocol.listed_at ? Date.parse(protocol.listed_at) : NaN;
  const age = Number.isFinite(observed) ? Math.max(0, Math.floor((asOf - observed) / 86_400_000)) : null;
  const maturity = .70 + .30 * clamp(Math.log1p((age ?? 180) / 30) / Math.log1p(730 / 30), 0, 1);
  const growth = 1 + .5 * clamp((protocol.change_7d ?? 0) / 100, -.4, .4);
  const central = Math.round(clamp(protocol.tvl_usd * multiple * growth * maturity, 1, USD_LIMIT));
  const dispersion = (quantile(prices, .75) - quantile(prices, .25)) / 2;
  const width = clamp(.19 + dispersion + (age === null ? .16 : 0) + (group === 'Cross-category' ? .16 : 0), .24, 1.15);
  const evidence = age === null || protocol.change_7d === null || group === 'Cross-category' ? 'Limited' : same.length >= 6 ? 'Stronger' : 'Moderate';

  return {
    age_days: age,
    multiple, maturity, growth, group, evidence,
    implied_value_usd: central,
    width,
    peers: matches.slice(0, 5).map((item) => ({
      name: item.name, slug: item.slug, multiple: item.mcap_usd! / item.tvl_usd, market_cap: item.mcap_usd,
    })),
  };
}

const TARGET_COVERAGE = .8;
const foldNumber = (row: Protocol) => {
  const token = (row.gecko_id ?? row.symbol ?? row.slug).toLowerCase();
  const hash = createHash('sha256').update(token).digest('hex');
  return Number(BigInt('0x' + hash) % 5n);
};

function validation(pool: Protocol[], asOf: number) {
  const groups = Array.from({ length: 5 }, (_, id) => pool.filter((row) => foldNumber(row) === id))
    .filter((group) => group.length);
  if (pool.length < 20 || groups.length < 3) {
    return { scale: 1, sample: 0, target: TARGET_COVERAGE, old_coverage: null, calibrated_coverage: null, median_factor: null };
  }

  function heldOut(parts: Protocol[][]) {
    return parts.map((test, index) => {
      const training = parts.flatMap((part, partIndex) => partIndex === index ? [] : part);
      return test.map((row) => {
        const { implied_value_usd, width } = estimate(row, training, asOf);
        const error = Math.abs(Math.log(row.mcap_usd! / implied_value_usd));
        return { error, width, normalized: error / width };
      });
    });
  }

  function scaleFor(scores: ReturnType<typeof heldOut>[number]) {
    const errors = scores.map((row) => row.normalized).sort((a, b) => a - b);
    const index = Math.min(errors.length, Math.ceil((errors.length + 1) * TARGET_COVERAGE)) - 1;
    return Math.max(1, errors[index]);
  }

  const predictions = heldOut(groups);
  let before = 0;
  let after = 0;
  for (const [index, fold] of predictions.entries()) {
    const trainingFolds = groups.filter((_, i) => i !== index);
    const scale = scaleFor(heldOut(trainingFolds).flat());
    before += fold.filter((row) => row.normalized <= 1).length;
    after += fold.filter((row) => row.normalized <= scale).length;
  }
  const scores = predictions.flat();
  return {
    scale: scaleFor(scores),
    sample: scores.length,
    target: TARGET_COVERAGE,
    old_coverage: before / scores.length,
    calibrated_coverage: after / scores.length,
    median_factor: Math.exp(quantile(scores.map((row) => row.error).sort((a, b) => a - b), .5)),
  };
}

const vaultSources = new Map([
  ['steakhouse-financial', 'Inspect the Steakhouse Prime USDC vault on Base. Compare available withdrawals, allocation caps and pending changes with Steakhouse’s Vault Setup and Controls documentation.'],
  ['gauntlet', 'Open Gauntlet’s curator page in Morpho. Select a vault on a chain shown in the snapshot and compare withdrawable liquidity with the largest collateral allocation.'],
  ['sentora-curator', 'Open Sentora’s curator page in Morpho. Inspect the underlying allocations of a listed vault and compare its instant liquidity with the total vault deposits.'],
]);

function plan(protocol: Protocol) {
  const chain = protocol.chains[0] ?? 'a chain listed in the official docs';
  const group = family(protocol.category);
  const name = protocol.name;
  const example = vaultSources.get(protocol.slug);
  const action = example ?? (group === 'Credit'
    ? `On ${chain}, open ${name}'s lending market in read-only mode. Compare supply caps and available withdrawals before simulating a small supply; skip borrowing or leverage.`
    : group === 'Markets'
      ? `On ${chain}, compare two published markets on ${name} and simulate a small order or position. Inspect fees, price impact and closing costs before proceeding.`
      : group === 'Vaults'
        ? `On ${chain}, inspect ${name}'s vault holdings, allocation rules and redemption terms. Preview a minimal deposit and withdrawal only on a documented test environment.`
        : group === 'Asset products'
          ? `Review ${name}'s listed assets on ${chain}. Check redemption restrictions, issuer backing and eligibility before simulating any deposit. Skip restricted products.`
          : `On ${chain}, open ${name}'s documented app and look for a public demo or testnet. Simulate its core action and confirm the effect in the official explorer.`);
  return [
    { phase: 'Verify eligibility', cost: '$0 to read', time: '5–8 min', text: `Follow the official docs from the DefiLlama listing for ${name}. Record the program’s dates, accepted chain and exact credited action. Treat an awards program as unconfirmed until the protocol documents it.` },
    { phase: 'Choose a market', cost: '$0 for research', time: '8–15 min', text: action },
    { phase: 'Price the full round trip', cost: '$0 for an unsigned quote', time: '5–10 min', text: `Use a documented preview or test environment for ${name} on ${chain}. Record entry and exit fees, gas estimates and any delay or withdrawal cap. Compare both legs on the same network.` },
    { phase: 'Check eligibility evidence', cost: '$0 to verify', time: '5 min, then review weekly', text: 'Save the official eligibility page and, if one exists, the test receipt. Compare the credited action and date to the published rules before tracking it as eligible.' },
  ];
}

export function buildRadar(snapshot: Snapshot) {
  const watchlist = new Set(snapshot.watchlist);
  const trading = snapshot.protocols.filter(tokenRecorded);
  const pricing = trading.filter((row) => (row.mcap_usd ?? 0) >= 100_000 && !derivative(row));
  if (!pricing.length) throw new Error('The snapshot has no priced comparables');
  const asOf = Date.parse(snapshot.as_of);
  const valuationCheck = validation(pricing, asOf);
  const raw = snapshot.protocols
    .filter((row) => watchlist.has(row.slug) || (!tokenRecorded(row) && !derivative(row)))
    .map((row) => {
      const steps = plan(row);
      const { width, ...valuation } = estimate(row, pricing, asOf);
      const spread = Math.exp(width * valuationCheck.scale);
      return {
        ...row, ...valuation, watchlist: watchlist.has(row.slug), steps,
        low_usd: Math.max(1, Math.round(valuation.implied_value_usd / spread)),
        high_usd: Math.min(USD_LIMIT, Math.round(valuation.implied_value_usd * spread)),
        farm_steps: steps.map((step) => `${step.phase} — ${step.text} Cost: ${step.cost}. Time: ${step.time}.`),
      };
    })
    .sort((a, b) => b.implied_value_usd - a.implied_value_usd || textOrder(a.slug, b.slug));
  const board = raw.map((row, i) => ({ rank: i + 1, ...row }));
  const live = [...trading].sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || textOrder(a.slug, b.slug))
    .map(({ slug, name, category, chains, tvl_usd, mcap_usd, change_7d, symbol }) =>
      ({ slug, name, category, chains, tvl_usd, mcap_usd, change_7d, symbol }));
  const rows = board.map(({ farm_steps: _printedSteps, ...row }) => row);
  return {
    board,
    radar: {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
      protocols_total: snapshot.protocols.length, watchlist_size: watchlist.size,
      board_size: board.length, early_size: board.length - watchlist.size, live_size: live.length,
      valuation_check: valuationCheck, rows, live,
    },
  };
}

export function boardIssue(board: ReturnType<typeof buildRadar>['board'], snapshot: Snapshot) {
  const candidates = new Set(snapshot.protocols.map((row) => row.slug));
  const actual = new Set(board.map((row) => row.slug));
  if (board.length < 100 || board.length > 4000 || actual.size !== board.length) return 'Incorrect row count or duplicate protocol';
  if (snapshot.watchlist.some((slug) => !actual.has(slug))) return 'Incomplete watchlist';
  if (board.every((row) => row.implied_value_usd === board[0].implied_value_usd)) return 'All valuations are equal';
  for (const [i, row] of board.entries()) {
    if (!candidates.has(row.slug) || row.rank !== i + 1 || !Number.isSafeInteger(row.implied_value_usd) ||
        row.implied_value_usd < 1 || row.implied_value_usd > USD_LIMIT ||
        (i && row.implied_value_usd > board[i - 1].implied_value_usd)) return 'Invalid rank or valuation';
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12 ||
        row.farm_steps.some((text) => text.trim().length < 20 || text.trim().length > 600)) return 'Invalid farm plan';
  }
  return null;
}

export function dataScript(radar: ReturnType<typeof buildRadar>['radar']) {
  return 'window.RADAR = ' + JSON.stringify(radar).replaceAll('<', '\\u003c') + ';\n';
}
