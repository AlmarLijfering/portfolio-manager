# Design notes

## Architecture

Same stack as Household Finance: React + TypeScript + Vite, installable PWA, IndexedDB through Dexie, ExcelJS for import and export, Recharts for charts, the same styles and components. All calculation is pure functions in `src/lib/calc`, recomputed from the stored inputs (instruments, transactions, prices, rates, settings), so nothing derived is ever stored or goes stale.

## Rules (kept from Portfolio Manager.xlsx)

| Rule | Where |
|---|---|
| Amounts convert with the ECB RON-per-EUR rate on or before their date, unless the row has an FX override. | `Portfolio.txRate`, `fxOn` |
| Holdings are valued with the latest close or NAV on or before the valuation date. | `priceOn` |
| Bonds: par plus coupon accrued since the last anniversary, actual/365, when accrual start, maturity and coupon are all filled; otherwise par only and coupons count when paid. | `accruedPerFace` |
| Cash is pooled per currency; Set aside / Release reserve earmark cash without changing wealth. | `positions` |
| Opening cash and Opening holdings are initial capital, counted on the tracking start. | `externalFlows` |
| Gain = closing wealth − opening wealth − net money added. Opening is the close of the day before. | `period` |
| Per instrument profit = end value − start value − (bought − sold) + income. | `instrumentPeriod` |

## Industry practice added on top

- **Two returns, because they answer different questions.** Time-weighted return (TWR) measures the investments, unaffected by when you added savings; the portfolio is revalued the day before every external flow and the sub-period returns are chained (GIPS method). Money-weighted return (XIRR) is your own experience including timing; annualised for periods of a year or more, the period return otherwise.
- **Average-cost basis** per instrument in both currencies at each trade's own rate, with unrealised gain, realised gain on sales, and income; total return = all three.
- **Allocation against targets** by asset class, a drift band (default ±5 points), and rebalancing with new money only (no sales, no tax events). The calculator is arithmetic on your own targets and is labelled as such.
- **Upcoming events**: coupon dates and maturities from bond terms, with prefilled Coupon / Redemption entries; monthly savings targets.
- **Data health first**: missing or stale prices, old FX, bond terms incomplete, matured bonds without a redemption, negative cash, reserves above cash. Incomplete valuations say so instead of showing a silently wrong total.
- **Source ranking**: one price per instrument and day; typed > pasted > workbook > automatic (Yahoo, ZF.ro) > implied from your trade.

## Prices and the ROTX problem

| What | Source | How |
|---|---|---|
| EUR/RON | ECB data API | Directly from the browser (CORS allowed), on app open and on Refresh. |
| ETFs (EGLN, IBCH, IUSE, EUDF) | Yahoo Finance chart API | Through the price helper. The listing currency returned is checked against the instrument's. |
| BT Index Romania ROTX NAV | ZF.ro fund page | Through the price helper. Each refresh adds the latest published VUAN, so history builds up daily. |
| Any instrument | Pasted table or typed value | Prices & FX. Romanian formats, extra columns and headers are handled; a sanity check flags values far from the last price (wrong column). |
| Funds | Your own trades | Amount ÷ units of a fund buy in the fund's currency is used for that day when nothing better exists, and flagged. |

BT Asset Management's site blocks automated downloads, so the app does not depend on it. ZF.ro republishes the daily VUAN of every Romanian open-ended fund on a plain page (checked live: 67.4150 lei for 2 Dec 2026). If ZF changes its layout, the parser fails loudly in the refresh log and the paste and trade-price routes still work. Other places that publish the same NAV, should ZF disappear: bursa.ro's fund quotes, AAF (the fund managers' association), and BT's own page in your browser for pasting. The helper's allowlist already includes bursa.ro and BT so a parser can be added without redeploying it.

Note that the ROTX *index* (Wiener Börse / BVB) is not used as a price: the fund is valued at its own NAV, which is what you can redeem at.

## Storage and backups

Data lives in IndexedDB in the browser. Backups are one JSON file (`portfolio-backup-YYYY-MM-DD.json`), restorable on any device. Re-importing the workbook replaces setup, instruments and imported transactions, keeps transactions added in the app, and merges prices (yours win).

## Open choices

- **Sync between devices.** Household Finance syncs an encrypted file through OneDrive. The same module could be added here; for now it is backup and restore, which suits one person on one or two devices.
- **The workbook as source of truth, or the app.** The app can take over entirely (enter new trades in the app), or you keep entering in the workbook and re-import. Both work; mixing them can duplicate a trade entered in both places.
