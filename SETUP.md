# Setting up prices and hosting

## Price helper (for automatic ETF and ROTX prices)

Yahoo Finance (ETF closes) and ZF.ro (the BT Index Romania ROTX NAV) do not allow a web app in your browser to read them. The price helper is a tiny Cloudflare Worker that fetches those public pages for the app. It is free (100,000 requests a day; the app uses a handful), it only accepts requests from the app's own addresses, it only goes to a fixed list of quote sites, and it sends nothing about you. All reading of the pages happens in the app, so if a site changes its layout only the app needs an update, not the worker.

It is the same idea as the Household Finance download helper; if you already have a Cloudflare account, use it.

1. Sign in at <https://dash.cloudflare.com> (or create a free account).
2. **Compute (Workers) → Workers & Pages → Create → Create Worker**, start from "Hello World", name it `portfolio-prices`, **Deploy**.
3. **Edit code**, replace everything with `tools/price-helper/worker.js` from this folder, **Deploy**.
   - If the app will live somewhere other than `https://almarlijfering.github.io` or `localhost`, add that address to `ALLOWED_ORIGINS` at the top.
4. Copy the worker address, e.g. `https://portfolio-prices.your-name.workers.dev`. Opening it shows "Portfolio Manager price helper is running."
5. In the app: **Settings → Price helper**, paste the address, **Save**, **Test**. Do this on each device.
6. **Prices & FX → Refresh now.** ETFs fill in from Yahoo since the last workbook date; ROTX gets today's published NAV.

After that, prices refresh when you open the app (at most every 4 hours) and with the Refresh buttons.

## Without the helper

Everything still works:
- EUR/RON comes from the ECB directly.
- ETFs: Prices & FX → Paste history, copying the table from the Yahoo history page (the link is next to each instrument), or Type a price.
- ROTX: open BT's fund page in your own browser, copy the table, Paste history. Your ROTX buys also give the NAV of their day automatically.

## Host it (optional, free)

To use it on your phone or install it, host it like Household Finance:

1. Create a GitHub repository, e.g. `portfolio-manager`, and push this folder. `.gitignore` keeps `.xlsx` files and backups out, so no portfolio data is committed.
2. The workflow in `.github/workflows/pages.yml` tests, builds and publishes it. In the repository: **Settings → Pages → Source: GitHub Actions**.
3. Push to `main`. The app appears at `https://almarlijfering.github.io/portfolio-manager/`.
4. Open it, import the workbook (or restore a backup from the local version), set the helper address.

Data stays per device and browser. Move it between devices with **Settings → Download backup / Restore backup**.
