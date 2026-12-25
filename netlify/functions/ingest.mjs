import { getStore } from "@netlify/blobs";

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const key = req.headers.get("x-trackstats-key") || "";
  if (!process.env.TRACKSTATS_KEY || key !== process.env.TRACKSTATS_KEY) {
    return json({ error: "Unauthorized" }, 401);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const uid = String(body.user_id || body.username || "").trim();
  if (!uid) {
    return json({ error: "Missing user_id or username" }, 400);
  }

  const store = getStore("ps99-trackstats");
  const record = {
    ...body,
    user_id: uid,
    server_ts: Math.floor(Date.now() / 1000),
  };

  await store.setJSON(uid, record);
  return json({ ok: true, id: uid, server_ts: record.server_ts }, 200);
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

export const config = { path: "/api/ingest" };
