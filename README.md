# Portfolio Manager

A web app for your ETFs, the BT Index Romania ROTX fund and Romanian state bonds: what it's worth, how it is spread, what it earned, what is due next, and how you are doing against your savings plan. It replaces the calculations in **Portfolio Manager.xlsx** and keeps its rules, and it is built on the same stack and look as Household Finance.

It runs as an installable web app (PWA) on Windows, macOS, iPhone and iPad. There is no server. Data lives on each device and syncs through one encrypted file in your own OneDrive, as in Household Finance.

## Try it locally

```bash
npm install
npm run dev        # http://localhost:5173
```

On the first screen choose **Import Portfolio Manager.xlsx**. EUR/RON rates update from the ECB straight away. For automatic ETF and ROTX prices, set up the free price helper (SETUP.md, about 5 minutes).

```bash
npm test           # unit tests; the workbook test runs when Portfolio Manager.xlsx is next to the app
npm run build      # production build in dist/
```

## What's in it

| Page | What it shows | From the workbook |
|---|---|---|
| Overview | Value, money put in, gain, time-weighted and money-weighted return, cash and reserves; value vs money-put-in chart; allocation; what's coming up; key periods; data warnings (stale prices, old FX, matured bonds, negative cash). | Portfolio Overview, Report |
| Holdings | Units, price and its source and age, value, weight, average cost, unrealised gain, income, total return per instrument. Detail per instrument: price chart with your buys marked, average cost vs price, bond terms and accrued coupon, its transactions. | Portfolio Overview, Valuations |
| Transactions | The ledger with the workbook's types (Savings, Buy, Sell, Coupon, FX, Set aside, Release reserve, Redemption, Opening holding…). Filters, Excel export. The editor shows the price per unit implied by what you typed and warns when it is far from the market. | Transactions |
| Performance | Month to date, previous month, YTD, previous year, last 12 months, since start, and any custom period: opening, money added, closing, gain, TWR, MWR. Gain per month or year. Year by year. Profit per instrument per year. | Report, Yearly Overview, Fund Overview |
| Allocation | By asset class, instrument or currency. Target mix with a drift band, and a "split new money" calculator that tops up underweight classes without selling. | – (new) |
| Income & events | Coupons, maturities and savings targets for the next 12 months with one-click "Record"; income by year; savings plan target vs actual per month. | Setup savings plan, Instruments bond terms |
| Price history | One or more funds on one chart, as price or as % change from the start of the period, with ▲ buys and ▼ sells marked; the stored prices per fund as a table (source, daily change, your trades), CSV download. | Prices |
| Prices & FX | Source, latest value and age per instrument; refresh; type a price; paste a history (Romanian formats work); import a file per fund, with help on where to get it; import one file with several funds (fund, date, price). | Prices, FX |
| Instruments | Listings and bond lots, asset class, price source, bond terms. | Instruments |
| Settings | One page per topic: starting point, savings plan, import help (the steps and link per fund, with a general template), OneDrive sync (check interval, who has access, backups, Excel report), backup and export, price helper, menu setup. | Setup |

Every figure can be shown in **EUR or RON** (switch at the top right of the page).

## Checked against the workbook

`tests/workbook.test.ts` imports Portfolio Manager.xlsx and checks the app reproduces it: value on 3 Dec 2026 (EUR 76,966.87 / RON 411,233.96), cash and reserves, ROTX units, accrued coupons on both bonds, gain since start (14,064.16), YTD (5,063.25), previous year (8,867.58), November (−1,828.36), and the gold ETF's yearly profit in Fund Overview.

## Project layout

```
src/
  lib/
    types.ts             data model
    db.ts                IndexedDB (Dexie), backups
    sync/                Microsoft sign-in & Graph, encryption, three-way merge, OneDrive sync
    calc/engine.ts       positions, valuation, FX, bond accrual, periods, TWR, XIRR, cost basis
    calc/analytics.ts    allocation, rebalancing split, events, savings plan, income, data health
    import/workbook.ts   reads Portfolio Manager.xlsx
    prices/              parsers (ECB, Yahoo, ZF.ro, pasted tables) and refresh
    excel.ts             Excel exports (structured Tables)
  pages/                 one file per screen
  components/            UI kit, charts, transaction editor
tools/price-helper/      Cloudflare Worker that fetches public quote pages for the app
tests/                   engine, parser, workbook and sync tests
```

See **DESIGN.md** for the rules, the price sources and the ROTX approach, and **SETUP.md** for the price helper and hosting.
