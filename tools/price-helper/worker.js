// Portfolio Manager – price helper (Cloudflare Worker, free plan).
//
// Why: quote pages and APIs (Yahoo Finance, ZF.ro, the ECB) do not let a web app in your
// browser read them directly. This worker fetches a public page for the app and hands it back.
//
// What it does and does not do:
// - Only GET requests, only from the app addresses in ALLOWED_ORIGINS.
// - Only to the public hosts in ALLOWED_HOSTS. No cookies, no sign-in, nothing about you is sent.
// - Answers are cached for 30 minutes, which keeps traffic to the sources low.
// - It stores and logs nothing else. The app does all the reading of the pages.
//
// Setup: SETUP.md, section "Price helper".

const ALLOWED_ORIGINS = ['https://almarlijfering.github.io', 'http://localhost:5173', 'http://localhost:4173'];
const ALLOWED_HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com', 'www.zf.ro', 'data-api.ecb.europa.eu', 'www.bursa.ro', 'www.btassetmanagement.ro'];

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin'
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const target = new URL(request.url).searchParams.get('url');
    if (!target) return new Response('Portfolio Manager price helper is running.', { status: 200, headers: cors });
    if (request.method !== 'GET' || !ALLOWED_ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403, headers: cors });

    let url;
    try {
      url = new URL(target);
    } catch {
      return new Response('Bad request', { status: 400, headers: cors });
    }
    if (url.protocol !== 'https:' || !ALLOWED_HOSTS.includes(url.hostname)) return new Response('Host not allowed', { status: 400, headers: cors });

    const cache = caches.default;
    const key = new Request(url.toString());
    let upstream = await cache.match(key);
    if (!upstream) {
      upstream = await fetch(url.toString(), {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PortfolioManager/1.0', Accept: 'text/html,application/json,text/csv,*/*' },
        redirect: 'follow',
        cf: { cacheTtl: 1800, cacheEverything: true }
      });
      if (upstream.ok) {
        const copy = new Response(upstream.clone().body, upstream);
        copy.headers.set('Cache-Control', 'public, max-age=1800');
        ctx.waitUntil(cache.put(key, copy));
      }
    }
    const headers = new Headers(cors);
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'text/plain');
    headers.set('Cache-Control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers });
  }
};
