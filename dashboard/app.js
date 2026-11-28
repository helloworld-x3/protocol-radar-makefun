'use strict';

const data = window.RADAR;
const root = document.querySelector('#content');
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const PAGE_SIZE = 12;
const filters = Object.fromEntries(['board', 'watch', 'live'].map((id) =>
  [id, { search: '', chain: '', category: '', order: 'value', page: 0 }]));
let lastList = 'board';

const html = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const abbreviated = (value) => {
  if (value === null || value === undefined) return '—';
  if (value >= 1e9) return '$' + decimal.format(value / 1e9) + 'b';
  if (value >= 1e6) return '$' + decimal.format(value / 1e6) + 'm';
  return currency.format(value);
};
const change = (value) => value === null ? '—' : (value > 0 ? '+' : '') + decimal.format(value) + '%';
const ageLabel = (days) => days === null ? 'Unknown' : days >= 365 ? decimal.format(days / 365) + ' years' : days + ' days';
const icon = (name) => name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
const rowHref = (row, live) => '#' + (live ? 'market/' : 'protocol/') + encodeURIComponent(row.slug);

function routes() {
  const [name, key] = location.hash.slice(1).split('/');
  let slug = '';
  try { slug = decodeURIComponent(key || ''); } catch { /* An invalid bookmark has no matching protocol. */ }
  const view = ['board', 'watch', 'live', 'method', 'protocol', 'market'].includes(name) ? name : 'board';
  return [view, slug];
}

function hero(view) {
  const messages = {
    board: ['Token launch radar', 'Compare hypothetical market caps for protocols that record no token. Open any row to review its peers and research steps.'],
    watch: ['Watchlist', 'The full make.fun watchlist, ranked by the same model as the wider board. The sealed TVL floor is ' + currency.format(data.floor_usd) + '.'],
    live: ['Live token markets', 'Protocols whose snapshot records a token. Market caps are reported observations from the sealed snapshot.'],
    method: ['Methodology', 'Each detail page shows the inputs, comparable protocols and the calibrated valuation range.'],
  };
  const [title, summary] = messages[view];
  return `<section class="hero"><h1>${title}</h1><p>${summary}</p></section>`;
}

function readout() {
  return `<div class="readout" aria-label="Snapshot totals">
    <div class="readout-item"><strong>${data.board_size}</strong><span>Ranked protocols</span></div>
    <div class="readout-item"><strong>${data.watchlist_size}</strong><span>Watchlist covered</span></div>
    <div class="readout-item"><strong>${data.live_size}</strong><span>Recorded token markets</span></div>
    <div class="readout-item"><strong>${data.protocols_total}</strong><span>Protocols screened</span></div>
  </div>`;
}

function options(values, current, all) {
  return `<option value="">${all}</option>` + values.map((value) =>
    `<option value="${html(value)}" ${value === current ? 'selected' : ''}>${html(value)}</option>`).join('');
}

function values(view) {
  if (view === 'live') return data.live;
  return view === 'watch' ? data.rows.filter((row) => row.watchlist) : data.rows;
}

function download(rows, live) {
  const cols = live ? ['name', 'slug', 'category', 'chains', 'tvl_usd', 'mcap_usd', 'change_7d'] :
    ['rank', 'name', 'slug', 'category', 'chains', 'tvl_usd', 'change_7d', 'implied_value_usd', 'low_usd', 'high_usd', 'evidence'];
  const quote = (value) => '"' + String(value ?? '').replaceAll('"', '""') + '"';
  const csv = [cols, ...rows.map((row) => cols.map((name) => Array.isArray(row[name]) ? row[name].join('; ') : row[name]))]
    .map((r) => r.map(quote).join(',')).join('\n') + '\n';
  const object = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = object;
  anchor.download = (live ? 'observed-token-markets' : 'protocol-launch-radar') + '.csv';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(object), 1000);
}

function renderBoard(view) {
  lastList = view;
  const live = view === 'live';
  const rows = values(view);
  const current = filters[view];
  const distinct = (items) => [...new Set(items)].sort();
  root.innerHTML = `${hero(view)}${readout()}
    <section class="board" aria-label="Protocol results">
      <div class="filters">
        <label>Search protocols<input id="search" type="search" placeholder="Name, chain or slug" value="${html(current.search)}"></label>
        <label>Chain<select id="chain">${options(distinct(rows.flatMap((row) => row.chains)), current.chain, 'All chains')}</select></label>
        <label>Category<select id="category">${options(distinct(rows.map((row) => row.category ?? 'Unclassified')), current.category, 'All categories')}</select></label>
        <label>Order<select id="sort"><option value="value">${live ? 'Market cap' : 'Implied value'}</option><option value="tvl">TVL</option><option value="change">7-day TVL change</option><option value="name">Name</option></select></label>
        <button class="minor" id="reset">Reset filters</button>
      </div>
      <div class="board-line"><span class="result-label" id="count" aria-live="polite"></span><button class="minor" id="export">Download CSV</button></div>
      <div class="table-scroll"><table><thead><tr><th scope="col">${live ? 'No.' : 'Rank'}</th><th scope="col">Protocol</th><th scope="col" class="num optional">TVL</th><th scope="col" class="num optional">7d TVL</th><th scope="col" class="num">${live ? 'Market cap' : 'Implied value'}</th><th scope="col" class="optional">${live ? 'Ticker' : 'Peer support'}</th></tr></thead><tbody></tbody></table></div>
      <div class="pagination"><span id="span"></span><div><button id="previous" class="minor">Previous</button><button id="following" class="minor">Next</button></div></div>
    </section>`;
  const fields = {
    search: root.querySelector('#search'), chain: root.querySelector('#chain'),
    category: root.querySelector('#category'), order: root.querySelector('#sort'),
  };
  fields.order.value = current.order;
  const tbody = root.querySelector('tbody');
  const count = root.querySelector('#count');
  const span = root.querySelector('#span');
  const previous = root.querySelector('#previous');
  const following = root.querySelector('#following');
  const exportButton = root.querySelector('#export');
  let shown = [];

  function update() {
    const term = current.search.trim().toLowerCase();
    const amount = live ? 'mcap_usd' : 'implied_value_usd';
    shown = rows.filter((row) => (!current.chain || row.chains.includes(current.chain)) &&
      (!current.category || (row.category ?? 'Unclassified') === current.category) &&
      (row.name + ' ' + row.slug + ' ' + row.chains.join(' ')).toLowerCase().includes(term));
    if (current.order === 'name') shown.sort((a, b) => a.name.localeCompare(b.name));
    else {
      const key = { value: amount, tvl: 'tvl_usd', change: 'change_7d' }[current.order];
      shown.sort((a, b) => (b[key] ?? -Infinity) - (a[key] ?? -Infinity) || a.slug.localeCompare(b.slug));
    }
    current.page = Math.min(current.page, Math.max(0, Math.ceil(shown.length / PAGE_SIZE) - 1));
    const start = current.page * PAGE_SIZE;
    const page = shown.slice(start, start + PAGE_SIZE);
    count.textContent = shown.length + ' of ' + rows.length + ' protocols';
    span.textContent = shown.length ? 'Showing ' + (start + 1) + '–' + (start + page.length) + ' of ' + shown.length : 'No rows to show';
    tbody.innerHTML = page.length ? page.map((row, i) => `<tr>
      <td class="mono">${live ? start + i + 1 : row.rank}</td>
      <td><a class="entry" href="${rowHref(row,live)}"><span class="avatar" aria-hidden="true">${html(icon(row.name))}</span><span><strong>${html(row.name)}</strong>
        <small>${html(row.category ?? 'Unclassified')} · ${html(row.chains[0] ?? 'Chain unreported')}${row.chains.length > 1 ? ' +' + (row.chains.length - 1) : ''}${row.watchlist ? ' · Watchlist' : ''}</small></span></a></td>
      <td class="num optional">${abbreviated(row.tvl_usd)}</td>
      <td class="num optional ${row.change_7d > 0 ? 'up' : row.change_7d < 0 ? 'down' : ''}">${change(row.change_7d)}</td>
      <td class="num value">${abbreviated(row[amount])}${live ? '' :
        `<small class="row-interval" aria-label="Valuation range">${abbreviated(row.low_usd)}–${abbreviated(row.high_usd)}</small>`}</td>
      <td class="optional">${live ? html(row.symbol ?? '—') : `<span class="tag" data-level="${row.evidence}">${row.evidence}</span>`}</td></tr>`).join('') :
      '<tr><td colspan="6">No protocols match these filters. Reset the filters to see the full list.</td></tr>';
    previous.disabled = current.page === 0;
    following.disabled = start + page.length >= shown.length;
    exportButton.disabled = !shown.length;
  }

  for (const [key, field] of Object.entries(fields)) field.addEventListener(key === 'search' ? 'input' : 'change', () => {
    current[key] = field.value;
    current.page = 0;
    update();
  });
  root.querySelector('#reset').addEventListener('click', () => {
    Object.assign(current, {search:'', chain:'', category:'', order:'value', page:0});
    for (const [key, field] of Object.entries(fields)) field.value = current[key];
    update();
  });
  previous.addEventListener('click', () => { current.page--; update(); });
  following.addEventListener('click', () => { current.page++; update(); });
  exportButton.addEventListener('click', () => download(shown, live));
  update();
}

function renderDetails(slug, live) {
  const row = (live ? data.live : data.rows).find((value) => value.slug === slug);
  if (!row) {
    root.innerHTML = '<a class="back" href="#board">Back to ranked board</a><h1>Protocol unavailable</h1>';
    return;
  }
  const position = !live && row.high_usd > row.low_usd
    ? 100 * Math.log(row.implied_value_usd / row.low_usd) / Math.log(row.high_usd / row.low_usd) : 50;
  const meta = live ? 'Recorded token' : 'Rank ' + row.rank + (row.watchlist ? ' · Official watchlist' : ' · Outside watchlist');
  const { sample, calibrated_coverage: coverage } = data.valuation_check;
  const coverageNote = sample ? percent.format(coverage) + ' coverage on ' + sample + ' traded peers' : 'Valuation methodology';
  const peers = live ? '' : `<section class="block"><h2>Closest observed peers</h2>
    <p>${html(row.group)} cohort · selected by TVL proximity</p>
    <table class="small-table"><thead><tr><th scope="col">Peer</th><th scope="col" class="num">Market cap / TVL</th></tr></thead>
    <tbody>${row.peers.map((peer) => `<tr><td><a href="#market/${encodeURIComponent(peer.slug)}">${html(peer.name)}</a></td><td class="num">${decimal.format(peer.multiple)}×</td></tr>`).join('')}</tbody></table>
  </section>`;
  root.innerHTML = `<a class="back" href="#${live ? 'live' : lastList}">Back to ${live ? 'live comparables' : 'protocol list'}</a>
  <div class="detail-head"><div><p class="kicker">${meta}</p><h1>${html(row.name)}</h1><p class="meta">${html(row.category ?? 'Unclassified')} · ${html(row.chains.join(', ') || 'Chains unreported')}</p></div>
  ${live ? `<span class="tag">${html(row.symbol ?? 'Ticker unreported')}</span>` : `<span class="tag" data-level="${row.evidence}">${row.evidence} peer support</span>`}</div>
  <div class="detail-grid">
    <div class="detail-column">
      <section class="block"><h2>${live ? 'Observed market cap' : 'Implied market cap'}</h2>
        <strong class="big-value">${abbreviated(live ? row.mcap_usd : row.implied_value_usd)}</strong>
        ${live ? '<p>Market cap from the sealed snapshot. This protocol sits outside the launch estimates.</p>' : `<div class="band" aria-hidden="true" style="--marker:${position}%"><span></span></div>
          <div class="value-range"><span>Low ${abbreviated(row.low_usd)}</span><span>High ${abbreviated(row.high_usd)}</span></div>
          <p>Range shown on a log scale. <a href="#method">${coverageNote}</a>.</p>`}
        <dl class="factors">
          <div><dt>Total value locked</dt><dd>${currency.format(row.tvl_usd)}</dd></div>
          <div><dt>7-day TVL change</dt><dd>${change(row.change_7d)}</dd></div>
          ${live ? '' : `<div><dt>Time tracked</dt><dd>${ageLabel(row.age_days)}</dd></div>
            <div><dt>Blended market cap / TVL</dt><dd>${decimal.format(row.multiple)}×</dd></div>
            <div><dt>Growth × maturity adjustments</dt><dd>${row.growth.toFixed(2)} × ${row.maturity.toFixed(2)}</dd></div>`}
        </dl></section>
      ${peers}
    </div>
    <div class="detail-column">
      ${live ? `<section class="block"><h2>Snapshot record</h2><p>Search for the slug <strong>${html(row.slug)}</strong> in DefiLlama. The displayed value comes from the sealed record dated ${html(data.as_of)}.</p></section>` :
        `<section class="block"><h2>Research and rehearsal plan</h2><ol class="steps">${row.steps.map((step) => `<li><strong>${html(step.phase)}</strong><p>${html(step.text)}</p><small>${html(step.cost)} · ${html(step.time)}</small></li>`).join('')}</ol></section>`}
    </div>
  </div>`;
}

function renderMethod() {
  const metrics = data.valuation_check;
  const validation = metrics.sample ? `<dl class="validation-metrics">
    <div><dt>Uncalibrated range</dt><dd>${percent.format(metrics.old_coverage)}</dd></div>
    <div><dt>Calibrated range</dt><dd>${percent.format(metrics.calibrated_coverage)}</dd></div>
    <div><dt>Median error factor</dt><dd>${decimal.format(metrics.median_factor)}×</dd></div>
  </dl><p>Coverage is the share of ${metrics.sample} priced protocols whose observed market cap was in the range. The test holds out token identities in five groups. Each range is calibrated on the other groups to target ${percent.format(metrics.target)} coverage.</p>
  <p>This measures current market caps of traded peers. The snapshot has no outcomes for future token launches.</p>` :
    '<p>The snapshot has too few matched observations to calculate held-out coverage.</p>';
  root.innerHTML = `${hero('method')}<section class="method-grid">
    <article class="block validation-panel"><h2>Held-out valuation check</h2>${validation}</article>
    <article class="block"><h2>Who makes the board</h2><p>All ${data.watchlist_size} official watchlist protocols are included. Additional rows record no symbol, CoinGecko ID or market cap. Product and version names and bridge, liquid-staking and exchange categories are screened out.</p><p>Outside the official watchlist the snapshot does not expose parent-protocol IDs, so product lineage needs a separate check.</p></article>
    <article class="block"><h2>How the estimate works</h2><p><code>TVL × blended peer multiple × growth × maturity</code></p><ul><li>Use same-category traded protocols when at least three qualify, then a related group or a cross-category set.</li><li>Choose peers closest in TVL. Blend their median log multiples with a wider size-matched median. Clip individual observed multiples to 0.015×–4× to limit outlier influence.</li><li>Cap seven-day TVL movement at ±40% before applying half of it. Maturity ranges from 0.70 to 1.00 across the first 730 tracked days.</li></ul></article>
    <article class="block"><h2>How to read the range</h2><p>Peer dispersion, missing dates and a broad comparison group widen the range. The peer support label summarizes the completeness of the dates, growth observations and comparable cohort.</p></article>
    <article class="block"><h2>Source and timing</h2><p>${html(data.source)}</p><p>TVL is value locked in protocol markets. Reported market caps and estimates use US dollars. Research plans show check and preview times; transaction fees depend on a current wallet quote.</p></article>
  </section>`;
}

function render() {
  const [view, slug] = routes();
  const active = view === 'protocol' ? lastList : view === 'market' ? 'live' : view;
  document.querySelectorAll('[data-view]').forEach((link) => {
    if (link.dataset.view === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (view === 'protocol' || view === 'market') renderDetails(slug, view === 'market');
  else if (view === 'method') renderMethod();
  else renderBoard(view);
}

if (!data) root.innerHTML = '<h1>Snapshot unavailable</h1><p>Open the dashboard from the generated output directory.</p>';
else {
  document.querySelector('#as-of').textContent = 'SNAPSHOT ' + data.as_of;
  window.addEventListener('hashchange', () => {
    if (location.hash === '#content') return;
    render();
    window.scrollTo(0, 0);
  });
  render();
}
