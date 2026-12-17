# Setting up prices, sync and hosting

## OneDrive sync (about 10 minutes, once)

Sync keeps the portfolio identical on your devices through one encrypted file in your own OneDrive, like Household Finance.

**1. Microsoft app registration.** Reuse the Household Finance one:
1. <https://entra.microsoft.com> → **App registrations** → *Household Finance* → **Authentication**.
2. Under *Single-page application*, add the Portfolio Manager address as an extra redirect URI, exactly as the app shows it under Settings → OneDrive sync (`https://portfolio.lijfering.eu/` and, for local use, `http://localhost:5173/`). Save.
3. Copy the **Application (client) ID** from the Overview page.

(Or create a new registration the same way as in Household Finance's SETUP.md: personal accounts only, SPA redirect URI, delegated `User.Read` and `Files.ReadWrite.All`, no secret.)

**2. First device** (the one with your data):
1. Settings → OneDrive sync: paste the client ID, **Save**, **Sign in with Microsoft**.
2. **Turn on sync (first device)**, choose a passphrase (12+ characters).
3. Write down the **recovery code** it shows. It is the only way in if you forget the passphrase.

This creates `OneDrive/Portfolio Manager/Data/portfolio.json` (encrypted), `Data/keyring.json`, and a daily encrypted backup in `Backups/`. It also saves `Reports/Portfolio Report.xlsx` after changes. That report is a normal, readable Excel file; turn it off under Settings → OneDrive sync if you do not want it there.

**3. Someone else's Microsoft account (e.g. your partner), as in Household Finance:** share the *Portfolio Manager* folder with them in OneDrive (or use Settings → OneDrive sync → *Who has access → Invite with edit access*). On their device: open the app → Settings → OneDrive sync → paste the client ID → sign in with **their own** account → **Open a shared portfolio** → *Find folders shared with me* (or paste the sharing link) → **Use this folder** → the portfolio passphrase. Sharing a parent folder that contains *Portfolio Manager* works too.

**4. Every other device of yours:** open the app → **Connect to OneDrive** → client ID, sign in → **Connect this device** → passphrase. That device's own data is replaced by the OneDrive copy.

After that, sync runs when the app opens, when it comes back to the front, when you get back online, and a few seconds after each change. If the same record (say one transaction) was changed on two devices before they synced, this device's version is kept and Settings lists what was affected. Edits to different records always both survive.

**If sync says the browser may not read files back:** personal OneDrive serves file contents from a separate server that browsers may not read. The price helper below also relays that (encrypted) download, so set it up and sync works. It is the same fix as Household Finance's download helper.


## Price helper (automatic ETF and ROTX prices, and OneDrive downloads)

Yahoo Finance (ETF closes) and ZF.ro (the BT Index Romania ROTX NAV) do not allow a web app in your browser to read them. The price helper is a tiny Cloudflare Worker that fetches those public pages for the app. It is free (100,000 requests a day; the app uses a handful), it only accepts requests from the app's own addresses, it only goes to a fixed list of quote sites, and it sends nothing about you. All reading of the pages happens in the app, so if a site changes its layout only the app needs an update, not the worker.

It is the same idea as the Household Finance download helper; if you already have a Cloudflare account, use it.

1. Sign in at <https://dash.cloudflare.com> (or create a free account).
2. **Compute (Workers) → Workers & Pages → Create → Create Worker**, start from "Hello World", name it `portfolio-prices`, **Deploy**.
3. **Edit code**, replace everything with `tools/price-helper/worker.js` from this folder, **Deploy**.
   - `ALLOWED_ORIGINS` at the top already lists `https://portfolio.lijfering.eu` and `localhost`. If the app ever moves to another address, add it there and deploy again.
4. Copy the worker address, e.g. `https://portfolio-prices.your-name.workers.dev`. Opening it shows "Portfolio Manager price helper is running."
5. In the app: **Settings → Price helper**, paste the address, **Save**, **Test**. Do this on each device.
6. **Prices & FX → Refresh now.** ETFs fill in from Yahoo since the last workbook date; ROTX gets today's published NAV.

After that, prices refresh when you open the app (at most every 4 hours) and with the Refresh buttons.

## Without the helper

Everything still works:
- EUR/RON comes from the ECB directly.
- Every fund has its own **Import file** button on Prices & FX, with the steps and the link for that fund. Change those texts under Settings → Import help.
- Several funds at once: **Import several funds** takes one file with the columns Fund, Date and Price. The window has a template to download.
- Or use Paste history or Type a price.
- Your ROTX buys also give the NAV of their day automatically.

## Hosting at portfolio.lijfering.eu

The app is published with GitHub Pages from <https://github.com/AlmarLijfering/portfolio-manager> at **https://portfolio.lijfering.eu**.

1. In the repository: **Settings → Pages → Source: GitHub Actions**, and **Custom domain: `portfolio.lijfering.eu`**, then tick **Enforce HTTPS** once the certificate is issued.
2. At your DNS provider for `lijfering.eu`: a `CNAME` record `portfolio` → `almarlijfering.github.io`.
3. Push to `main`. `.github/workflows/pages.yml` tests, builds (served from the domain root, `BASE_PATH: /`) and publishes it. `public/CNAME` holds the domain as well. `.gitignore` keeps `.xlsx` files and backups out, so no portfolio data is committed.
4. Open the site, import the workbook (or connect to OneDrive), set the helper address.

Each address (localhost, the custom domain) is a separate browser storage area. With OneDrive sync on, every one of them gets the same data; without it, move data with **Settings → Backup & export**.

Two things outside this folder must know the address:
- **Microsoft app registration:** SPA redirect URI `https://portfolio.lijfering.eu/` (see OneDrive sync above).
- **Price helper:** `https://portfolio.lijfering.eu` in `ALLOWED_ORIGINS` (already in `worker.js`; paste it into the Cloudflare worker again and deploy).
