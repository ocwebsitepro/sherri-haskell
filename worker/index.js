// Sherri Haskell (sherrihaskell.com) – Cloudflare Worker sherrihaskell-com
// Serves the built site from static assets and runs the site's form endpoints, which used to be Netlify Functions.
// The original function code is reused as-is: Netlify-style handlers get a Netlify "event", Express handlers get a small req/res shim.
// Secrets (Cloudflare dashboard → Workers → sherrihaskell-com → Settings → Variables and Secrets): the same names as on Netlify
// (RESEND_API_KEY, plus any optional sender/recipient overrides). They are copied into process.env for the old code.

const DOMAIN = "sherrihaskell.com";
const REDIRECTS = {};
const ROUTES = {
  "/.netlify/functions/contact": (req, env) => lambda(() => import("../netlify/functions/contact.mjs"), req, env),
};
const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

export default {
  async fetch(request, env) {
    const res = await handle(request, env);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    const path = new URL(request.url).pathname;
    if (res.status === 200 && /^\/(assets|media|images)\//.test(path) && /\.[a-z0-9]+$/i.test(path)) {
      out.headers.set("cache-control", "public, max-age=31536000, immutable");
    }
    return out;
  },
};

async function handle(request, env) {
  const url = new URL(request.url);
  // One address: https://sherrihaskell.com (www and http redirect here). workers.dev previews are left alone.
  if (url.hostname === `www.${DOMAIN}` || (url.protocol === "http:" && url.hostname.endsWith(DOMAIN))) {
    url.hostname = DOMAIN;
    url.protocol = "https:";
    return Response.redirect(url.toString(), 301);
  }
  const to = REDIRECTS[url.pathname] || REDIRECTS[url.pathname.replace(/\/$/, "")];
  if (to) return Response.redirect(new URL(to, url).toString(), 301);
  const route = ROUTES[url.pathname];
  if (route) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    try {
      return await route(request, env);
    } catch (err) {
      console.error(url.pathname, err);
      return json({ success: false, error: "Something went wrong. Please try again or call us." }, 500);
    }
  }
  if (url.pathname === "/api/ping") return json({ message: "pong" });
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/.netlify/")) return json({ error: "Not found" }, 404);
  return env.ASSETS.fetch(request);
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "Content-Type",
  "access-control-allow-methods": "POST, OPTIONS",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

// The old code reads its settings from process.env.
function loadEnv(env) {
  for (const [k, v] of Object.entries(env)) if (typeof v === "string") process.env[k] = v;
}

// Run a Netlify (AWS Lambda-style) function handler.
async function lambda(load, request, env) {
  loadEnv(env);
  const url = new URL(request.url);
  const body = request.method === "GET" || request.method === "HEAD" ? null : await request.text();
  const event = {
    httpMethod: request.method,
    path: url.pathname,
    headers: Object.fromEntries(request.headers),
    queryStringParameters: Object.fromEntries(url.searchParams),
    body,
    isBase64Encoded: false,
  };
  const { handler } = await load();
  const r = (await handler(event, {})) || {};
  return new Response(r.body ?? "", { status: r.statusCode || 200, headers: r.headers || {} });
}

// Run an Express route handler with just what these handlers use: req.body / headers, res.status().json().
async function expressRoute(load, request, env) {
  loadEnv(env);
  const type = request.headers.get("content-type") || "";
  let body = {};
  if (type.includes("application/json")) body = await request.json().catch(() => ({}));
  else if (type.includes("form")) body = Object.fromEntries(await request.formData());
  const req = { body, method: request.method, headers: Object.fromEntries(request.headers), ip: request.headers.get("cf-connecting-ip") };
  let status = 200, out = "", headers = {};
  const res = {
    headersSent: false,
    status(code) { status = code; return res; },
    set(k, v) { headers[k] = v; return res; },
    setHeader(k, v) { headers[k] = v; },
    json(obj) { headers["content-type"] = "application/json; charset=utf-8"; out = JSON.stringify(obj); res.headersSent = true; return res; },
    send(s) { out = typeof s === "string" ? s : JSON.stringify(s); res.headersSent = true; return res; },
    end(s) { out = s ?? out; res.headersSent = true; },
  };
  const handler = await load();
  await handler(req, res, (err) => { if (err) throw err; });
  return new Response(out, { status, headers });
}
