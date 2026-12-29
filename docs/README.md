# Pref Intelligence Venue

Modular market-intelligence platform for **US preferred stocks** (including preferreds and notes issued by closed-end funds), built on the
[FinKit](https://finkit.app) data API and live stream. Every analytical engine is its own module with its own
page, so each can be developed further without touching the others.

> Analysis, evidence and mechanics only. Not investment advice.
>
> **License:** none. The code is published for viewing only; all rights reserved. No permission is granted to copy,
> modify or redistribute it.

## Live demo

**Demo:** https://pref-intelligence-venue.vercel.app. The public demo runs on **synthetic data with invented
tickers** (no FinKit key, nothing live), so it shows how the modules work, not real market levels.

| | |
|---|---|
| ![Market Overview](screenshots/overview.jpg) | ![Preferred Universe](screenshots/universe.jpg) |
| Market Overview | Preferred Universe |
| ![Yield Monitor](screenshots/yield-monitor.jpg) | ![CEF Preferreds](screenshots/cef-coverage.jpg) |
| Yield Monitor | CEF Preferreds: Asset Coverage & Call Risk |
| ![Custom Indices](screenshots/indices.jpg) | ![Relative-Value Pairs](screenshots/relative-value.jpg) |
| Custom Indices | Relative-Value Pairs |
| ![Capital Structure](screenshots/capital-structure.jpg) | ![Auctions](screenshots/auctions.jpg) |
| Capital Structure & Tail Risk | Auction & Rebalancing Discrepancy |
| ![Microstructure](screenshots/microstructure.jpg) | |
| Spread & Venue Microstructure | |

### Deploying the demo (Vercel)

Import the repository in Vercel (framework: Next.js, no settings needed). On Vercel the app **forces demo mode**:
synthetic data only, even if a `FINKIT_API_KEY` is set, so visitors can never use the owner's FinKit account.
`PIV_DEMO=1` does the same anywhere else; `PIV_ALLOW_LIVE=1` opts a private Vercel deployment back into live data.
On serverless hosting the live stream reconnects every few minutes (function time limit) and the auction tape is kept
in memory / `/tmp` only.

## Run it

```bash
npm install
cp .env.example .env.local      # then put your key in FINKIT_API_KEY (never commit it)
npm run dev                     # http://127.0.0.1:3000 (bound to localhost only)
```

* No key, or `FINKIT_MODE=mock` → every module runs on **synthetic** fixture data (invented tickers, clearly badged).
* Key present → live FinKit. Trades, quotes, auction imbalance and the stream need the **Trader** plan; on Investor those
  panels show `402 plan_required` instead of failing silently.
* `FINKIT_TICKER_LIMIT` (default 100) caps how many tickers the account watches at once (see *Ticker budget*).

`npm test` runs the quant + contract unit tests; `npm run typecheck`; `npm run build`.

## Why this stack

Next.js (App Router) + React + TypeScript + Tailwind + Recharts, with the quant engines in plain TypeScript.
One language end to end means the request schemas, enums, response types and analytics are shared by the server proxy,
the browser and the tests. The FinKit key lives only on the server (route handlers); the browser talks to `/api/*`.
The quant code is dependency-free and pure, so it can be ported to a Python/FastAPI service later without changing the UI contract.

## Top-down navigation

| Level | Module | Route |
|---|---|---|
| L0 Market & Macro | Market Overview | `/m/overview` |
| L1 Universe & Indices | Preferred Universe (full list, CEF-issued preferreds tagged) | `/m/universe` |
| | Custom Indices & Credit Tracking | `/m/indices` |
| L2 Relative Value & Issuer | Yield Monitor (current / stripped yield, auction-price yield) | `/m/yield-monitor` |
| | Yield & Relative-Value Pairs | `/m/relative-value` |
| | Common vs Preferred: Capital Structure & Tail Risk | `/m/capital-structure` |
| | CEF Preferreds: Asset Coverage & Call Risk | `/m/cef-coverage` |
| L3 Microstructure | Auction & Rebalancing Discrepancy | `/m/auctions` |
| | Spread Trading & Venue Microstructure | `/m/microstructure` |

### What each module does

* **Market Overview**: UST curve, credit spreads and breadth of the preferred market (rates from public FRED CSVs).
* **Preferred Universe**: every listed preferred, crawled from the screener and cached; filter by issuer type
  (CEF-issued vs operating company), rating, coupon structure; ★ builds the watchlist used by budget-limited modules.
* **Custom Indices**: equal / yield / market-value weighted indices of any preferred set, index yield spread to UST10Y.
* **Yield Monitor**: TradingView-style comparison of picked tickers. Current yield (annual payout / price) and
  stripped yield (annual payout / (price − dividend accrued since the last ex-date)), as yield or spread to a base
  ticker. *Auction watch* recomputes yields at the live indicative open/close auction price and at final auction prints,
  where the largest dislocations appear.
* **Relative-Value Pairs**: z-score / percentile of yield spreads, yield-to-worst, total-return comparison, float terms.
* **Capital Structure**: common vs preferred tail risk (Cornish-Fisher MVaR, drawdowns), manual pref ↔ common pairing.
* **CEF Preferreds**: preferreds and notes issued by closed-end funds, each checked against its fund's 1940 Act
  200% / 300% asset coverage, stress cushion, discount, distribution cuts and a call/redemption risk score.
* **Auctions**: open/close imbalance vs prior close and VWAP, ETF-flow-implied rebalancing demand.
* **Microstructure**: quoted spread by venue and time of day (regular hours only), spread league table.

## Layout

```
src/
  config/universe.ts          benchmark SEARCH QUERIES (resolved at runtime, never hard-coded ids), priorities, lookbacks
  lib/finkit/
    enums.ts                  every closed vocabulary: const tuple → literal union → runtime guard
    schemas.ts                strict zod request schemas per endpoint (unknown key or bad enum fails locally, before a 400)
    types.ts                  response shapes, with units written on each field
    client.ts                 HTTP adapter: POST, gzip, 401/402/503 classified & never retried, one retry on JSON 500
    errors.ts / notes.ts      error taxonomy; `notes` → structured caveats
    universe.ts               full-universe crawler (screeners cap at 50 rows with no offset → partition & split)
    budget.ts                 TickerBudget: shared lease pool with priorities and eviction
    stream.ts / hub.ts        WebSocket client (auth, ≤100/frame, 55-min reconnect + resubscribe, fatal codes) and the
                              single shared upstream connection, fanned out to the browser over SSE
    mock/                     deterministic synthetic market (factors → preferreds, commons, CEFs, ETFs)
    source.ts                 live vs mock selection
  lib/quant/                  stats, risk (Cornish-Fisher MVaR, Modified Sharpe…), pairs, coverage (1940 Act), oas,
                              indices, auctions, microstructure, tax, credit — all unit tested
  app/api/                    finkit proxy, universe, benchmarks, macro, stream (SSE), budget, status
  modules/<id>/View.tsx       one folder per module
  modules/registry.ts         the only place a module is declared
```

### Adding a module

1. `src/modules/<id>/View.tsx` (default-export client component; use `useFk`, `usePrices`, `Panel`, `DataTable`, charts).
2. One entry in `src/modules/registry.ts` (title, level, endpoints) and one line in `src/modules/views.tsx`.

It appears in the sidebar under its level, gets its own URL, and shares the data layer, universe and ticker budget.

### Adding a FinKit endpoint

Add its enum(s) to `enums.ts`, its strict schema to `endpointSchemas` in `schemas.ts`, its response type to `types.ts`
and (optionally) a mock case in `mock/source.ts`. The `/api/finkit/*` proxy picks it up automatically.

## Ticker budget (100 at a time)

The account can only watch a limited number of tickers at once. All live subscriptions go through **one** upstream
FinKit connection (`hub.ts`) and lease from one `TickerBudget`, counting each (channel, ticker) pair, which is how
FinKit counts its 100 per connection. Modules carry priorities (`STREAM_PRIORITY`): when the pool is full a
higher-priority module evicts the lowest-priority lease and the evicted module is told. The sidebar meter shows usage.

FinKit does not count preferreds and CEFs against the cap (`limits.uncapped_asset_types` in the stream's
`authenticated` frame), so the hub streams those outside the budget; the sidebar shows them as "Prefs / CEFs live".
HTTP auction-imbalance pulls are capped at the same limit per call. The **universe is never capped**: the full
preferred list is always browsable.

## Local data

`.data/auction-tape/<date>.jsonl` records live indicative auction prints while *Auction watch* is on (FinKit's HTTP
history keeps only final prints). It is git-ignored.

## Data honesty built in

* `notes` from every 200 are parsed and shown next to the panel they affect.
* Units normalised explicitly: preferred/CEF screener yields, discounts, leverage are **percents**; `/v1/stocks/stats` is
  **percents**; the stock screener is **fractions**.
* `matched_shares === 0` = unpaired auction, excluded from reversion stats and labelled.
* ETF flows: `missing: true` days are gaps, never zero; real zeros are counted separately.
* `effective_date` lag and `weight_sum_pct ≠ 100` are surfaced; `snapshot: "latest_only"` is labelled.
* `bar_ts` vs `ts` staleness on quotes is measured and shown.
* Thin samples are flagged (n < 120 thin, n < 30 insufficient); Cornish-Fisher is flagged outside its valid domain.
* Coupon structure (fixed / floating / fixed-to-float) is **inferred from names** (FinKit has no column); overrides in config.
* CEF debt vs preferred split is an **assumption** unless the NPORT-P filing supplies it; shown as such.
* Rates are not FinKit data: public FRED CSVs in live mode (`lib/server/macro-provider.ts`), synthetic in mock mode.
  There is no CDS source.

## Security

The key is read from `FINKIT_API_KEY` on the server only. It is never sent to the browser, logged, or written to disk
by the app. `.env*.local` is git-ignored. The dev server binds to 127.0.0.1 only.

## Known issues

* `npm audit` reports a PostCSS advisory bundled inside Next.js 15; the fix needs Next 16 (breaking), not yet done.
* FinKit's HTTP auction-imbalance history currently stops at 2026-10-09; the live tape fills the gap going forward.

## License

No license is granted. Copyright © 2026 the author. All rights reserved. You may view the code on GitHub;
copying, modifying or redistributing it requires the author's written permission.
