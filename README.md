# Long-Tail Radar

**Discover Solana's next tokens — and check them before you swap.**

Long-Tail Radar is a web app that scans Solana's trending and brand-new pools with live CoinGecko onchain data, then gives every token a plain-language safety read: how old the pool is, how deep the liquidity is, and whether buyers or sellers are winning today.

Built for the Superteam Earn **"Long Tail: Consumer Apps with CoinGecko Data"** hackathon track (Dec 2026). One project, one track — this app enters only the Consumer Apps track.

![Trending view](screenshots/desktop-trending.png)
![Token safety check](screenshots/desktop-detail.png)

## What it does

- **🔥 Trending** — the hottest Solana pools right now, with price, 24h change, liquidity, 24h volume, market cap and transaction counts.
- **🆕 New pools** — pools created minutes ago, so you can see what's launching before the crowd.
- **📈 Top volume 24h** — the same trending set ranked by 24h trading volume.
- **🔍 Search** — paste any Solana token address for a full safety check, or search by name / symbol.
- **⭐ Watchlist** — star any token to track it. Stored only in your browser (localStorage), no account needed.
- **Safety read on every token** — a verdict (HEATING UP / FRESH & THIN / COOLING OFF / ESTABLISHED / WATCH) computed in the browser from live data, with the exact reasons shown. The rules are listed in the app under "How the safety read works".
- **Token detail pages** — 30-day price chart (CoinGecko onchain OHLCV), top pools, recent trades, token info, links to Solscan and GeckoTerminal.
- **Filters** — minimum liquidity and sorting by 24h change, volume, liquidity or pool age.
- **Auto-refresh** — lists refresh every 60 seconds; a live indicator shows the CoinGecko API status.

## How CoinGecko API is used

All data comes from the **CoinGecko onchain API (GeckoTerminal), keyless public endpoints** — no API key is used, stored or sent anywhere in this project:

| Feature | Endpoint |
|---|---|
| Trending pools | `GET /api/v2/networks/solana/trending_pools` |
| New pools | `GET /api/v2/networks/solana/new_pools` |
| Token price / stats | `GET /api/v2/networks/solana/tokens/{address}` |
| Token info (image, links, description) | `GET /api/v2/networks/solana/tokens/{address}/info` |
| Token's top pools | `GET /api/v2/networks/solana/tokens/{address}/pools` |
| Price history chart | `GET /api/v2/networks/solana/pools/{pool}/ohlcv/day` |
| Recent trades | `GET /api/v2/networks/solana/pools/{pool}/trades` |
| Search | `GET /api/v2/search/pools?query=…&network=solana` |
| Watchlist refresh | `GET /api/v2/networks/solana/tokens/multi/{addresses}` |

Requests are throttled client-side (one call per ~2.5s, cached for 60s) to stay inside the keyless public limit of 30 calls/minute, with retries on transient failures. CoinGecko data is attributed wherever it is shown ("Data by CoinGecko", with a link to coingecko.com) and in the footer.

## How Solana is used

- **Solana onchain data is the product**: every price, pool, trade and chart is Solana-network onchain data from CoinGecko (network id `solana`).
- **Solana token addresses** are the primary way to look a token up (paste any Solana mint address into search).
- **Solana pools and DEX trades** (Raydium, Pump.fun, Orca and others, as reported by GeckoTerminal) drive the safety verdicts.
- Links out to **Solscan** and **GeckoTerminal** for every token.

## What we deliberately don't fake

- **Mint / freeze authority and top-holder concentration are not available** in the free keyless API (they need Analyst-plan security endpoints). The app says so in plain language instead of inventing values.
- A green verdict is **not** a buy signal — the app says that on every detail page.

## Setup & run

No build step, no dependencies, no keys.

```bash
# 1. Serve the folder (any static server works)
python3 -m http.server 8000
# 2. Open http://localhost:8000
```

Or just open `index.html` directly in a browser — but some browsers block `fetch()` from `file://` pages, so a local server is recommended. The same files deploy as-is to GitHub Pages (Settings → Pages → deploy from the `main` branch).

### `.env.example`

There is no secret to configure: the app uses CoinGecko's keyless public endpoints. `.env.example` documents that, plus the optional variable for a future upgrade to a keyed plan (unused by the current build).

## Screenshots

| View | File |
|---|---|
| Trending (desktop) | `screenshots/desktop-trending.png` |
| Token detail + safety read (desktop) | `screenshots/desktop-detail.png` |
| New pools (desktop) | `screenshots/desktop-new.png` |
| Trending (mobile) | `screenshots/mobile-trending.png` |

## Demo video

`docs/demo-video.mp4` (under 3 minutes) — a narrated walkthrough of the real app: trending list, new pools, a token safety check, and the mobile view. Script: `docs/DEMO_SCRIPT.md`.

## Project structure

```
index.html      page structure, hero, explainers, footer
styles.css      dark theme, responsive layout
app.js          API client (throttled + cached), verdict engine, views, chart
screenshots/    real screenshots taken with headless Chrome
docs/           demo script + demo video
.env.example    documents: no key required
```

## Built by

Veno Meilana ([@Venome](https://superteam.fun/earn/t/Venome)) — Superteam Earn, Dec 2026. Built 10–11 Dec 2026, during the hackathon window.
