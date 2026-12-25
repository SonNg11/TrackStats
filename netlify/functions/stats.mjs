import { getStore } from "@netlify/blobs";

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (req.method !== "GET") {
    return json({ error: "Method not allowed" }, 405);
  }

  const url = new URL(req.url);
  const key = req.headers.get("x-trackstats-key") || url.searchParams.get("key") || "";
  if (!process.env.TRACKSTATS_KEY || key !== process.env.TRACKSTATS_KEY) {
    return json({ error: "Unauthorized" }, 401);
  }

  const store = getStore("ps99-trackstats");
  const { blobs } = await store.list();

  const accounts = {};
  for (const b of blobs) {
    const data = await store.get(b.key, { type: "json" });
    if (data) accounts[b.key] = data;
  }

  return json({ ok: true, accounts, ts: Math.floor(Date.now() / 1000) }, 200);
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, x-trackstats-key",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}

export const config = { path: "/api/stats" };
