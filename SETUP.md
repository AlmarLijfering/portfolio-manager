# Setting up prices, sync and hosting

## OneDrive sync (about 10 minutes, once)

Sync keeps the portfolio identical on your devices through one encrypted file in your own OneDrive, like Household Finance.

**1. Microsoft app registration.** Reuse the Household Finance one:
1. <https://entra.microsoft.com> → **App registrations** → *Household Finance* → **Authentication**.
2. Under *Single-page application*, add the Portfolio Manager address as an extra redirect URI, exactly as the app shows it under Settings → OneDrive sync (e.g. `https://almarlijfering.github.io/portfolio-manager/` and, for local use, `http://localhost:5173/`). Save.
3. Copy the **Application (client) ID** from the Overview page.

(Or create a new registration the same way as in Household Finance's SETUP.md: personal accounts only, SPA redirect URI, delegated `User.Read` and `Files.ReadWrite.All`, no secret.)

**2. First device** (the one with your data):
1. Settings → OneDrive sync: paste the client ID, **Save**, **Sign in with Microsoft**.
2. **Turn on sync (first device)**, choose a passphrase (12+ characters).
3. Write down the **recovery code** it shows. It is the only way in if you forget the passphrase.

This creates `OneDrive/Portfolio Manager/Data/portfolio.json` (encrypted), `Data/keyring.json`, and a daily encrypted backup in `Backups/`.

**3. Every other device:** open the app → **Connect to OneDrive** → client ID, sign in → **Connect this device** → passphrase. That device's own data is replaced by the OneDrive copy.

After that, sync runs when the app opens, when it comes back to the front, when you get back online, and a few seconds after each change. If the same record (say one transaction) was changed on two devices before they synced, this device's version is kept and Settings lists what was affected. Edits to different records always both survive.

**If sync says the browser may not read files back:** personal OneDrive serves file contents from a separate server that browsers may not read. The price helper below also relays that (encrypted) download, so set it up and sync works. It is the same fix as Household Finance's download helper.


## Price helper (automatic ETF and ROTX prices, and OneDrive downloads)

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
