/**
 * ORDER FLOW PRO v2.1 — Secure Backend Proxy (Cloudflare Worker)
 * Keeps Telegram Bot Token & Twelve Data API Key server-side (never exposed in browser).
 *
 * Environment Secrets to configure in Cloudflare Dashboard (Settings -> Variables & Secrets):
 * - TG_BOT_TOKEN: Your Telegram Bot token
 * - TD_API_KEY: Your Twelve Data API key
 * - ALLOWED_ORIGIN: Your frontend origin (e.g. https://yourdomain.com), or "*" for testing
 */

export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN || '*';
    const corsHeaders = {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);

    // 1. Proxy Twelve Data REST API (/td/time_series or /td/price)
    if (url.pathname === '/td/time_series' || url.pathname === '/td/price') {
      if (!env.TD_API_KEY) {
        return json({ error: 'TD_API_KEY not configured' }, 500, corsHeaders);
      }
      const upstream = new URL('https://api.twelvedata.com' + url.pathname.replace(/^\/td/, ''));
      for (const [k, v] of url.searchParams.entries()) {
        if (k.toLowerCase() !== 'apikey') upstream.searchParams.set(k, v);
      }
      upstream.searchParams.set('apikey', env.TD_API_KEY);

      const res = await fetch(upstream.toString());
      const body = await res.text();
      return new Response(body, {
        status: res.status,
        headers: {
          ...corsHeaders,
          'Content-Type': res.headers.get('Content-Type') || 'application/json',
          'Cache-Control': 'public, max-age=5',
        },
      });
    }

    // 2. Proxy Telegram Bot API (/tg/sendMessage or /tg/sendPhoto)
    if ((url.pathname === '/tg/sendMessage' || url.pathname === '/tg/sendPhoto') && request.method === 'POST') {
      if (!env.TG_BOT_TOKEN) {
        return json({ error: 'TG_BOT_TOKEN not configured' }, 500, corsHeaders);
      }
      const method = url.pathname.split('/').pop();
      const tgUrl = `https://api.telegram.org/bot${encodeURIComponent(env.TG_BOT_TOKEN)}/${method}`;
      const contentType = request.headers.get('Content-Type') || 'application/json';

      const res = await fetch(tgUrl, {
        method: 'POST',
        headers: contentType.includes('multipart/form-data') ? { 'Content-Type': contentType } : { 'Content-Type': 'application/json' },
        body: request.body,
      });
      const body = await res.text();
      return new Response(body, {
        status: res.status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return json({ ok: true, service: 'order-flow-pro-proxy', version: '2.1' }, 200, corsHeaders);
  },
};

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}
