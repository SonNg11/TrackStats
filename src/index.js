export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, x-trackstats-key",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const expectedKey = env.TRACKSTATS_KEY || "";

    const isAuthorized = () => {
      if (!expectedKey) return false;
      const headerKey = request.headers.get("x-trackstats-key");
      const queryKey = url.searchParams.get("key");
      return headerKey === expectedKey || queryKey === expectedKey;
    };

    const jsonRes = (obj, status = 200) =>
      new Response(JSON.stringify(obj), {
        status,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          ...corsHeaders,
        },
      });

    // 1. POST /api/ingest — Ghi/cập nhật từng acc vào D1 (100k lượt ghi/ngày)
    if (url.pathname === "/api/ingest" && request.method === "POST") {
      if (!isAuthorized()) {
        return jsonRes({ ok: false, error: "Unauthorized" }, 401);
      }
      try {
        const body = await request.json();
        const uid = String(body.user_id || body.username || "").trim();
        if (!uid) {
          return jsonRes({ ok: false, error: "Missing user_id" }, 400);
        }

        const serverTs = Math.floor(Date.now() / 1000);
        const record = {
          ...body,
          user_id: uid,
          server_ts: serverTs,
        };

        await env.STATS_DB.prepare(
          `INSERT INTO accounts (user_id, data, server_ts)
           VALUES (?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             data = excluded.data,
             server_ts = excluded.server_ts`
        )
          .bind(uid, JSON.stringify(record), serverTs)
          .run();

        return jsonRes({ ok: true, id: uid, server_ts: serverTs });
      } catch (err) {
        return jsonRes({ ok: false, error: String(err) }, 400);
      }
    }

    // 2. GET /api/stats — Đọc toàn bộ danh sách acc từ D1
    if (url.pathname === "/api/stats" && request.method === "GET") {
      if (!isAuthorized()) {
        return jsonRes({ ok: false, error: "Unauthorized" }, 401);
      }
      try {
        const { results } = await env.STATS_DB.prepare(
          "SELECT user_id, data FROM accounts"
        ).all();

        const accounts = {};
        for (const row of results || []) {
          try {
            accounts[row.user_id] = JSON.parse(row.data);
          } catch {
            // Bỏ qua dòng lỗi JSON nếu có
          }
        }

        return jsonRes({
          ok: true,
          accounts,
          ts: Math.floor(Date.now() / 1000),
        });
      } catch (err) {
        return jsonRes({ ok: false, error: String(err) }, 500);
      }
    }

    // 3. DELETE /api/stats — Xóa 1 acc (?id=...) hoặc xóa toàn bộ
    if (url.pathname === "/api/stats" && request.method === "DELETE") {
      if (!isAuthorized()) {
        return jsonRes({ ok: false, error: "Unauthorized" }, 401);
      }
      const targetId = url.searchParams.get("id");
      if (targetId) {
        await env.STATS_DB.prepare("DELETE FROM accounts WHERE user_id = ?")
          .bind(targetId)
          .run();
        return jsonRes({ ok: true, deleted: targetId });
      }
      await env.STATS_DB.prepare("DELETE FROM accounts").run();
      return jsonRes({ ok: true, deleted_all: true });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("PS99 TrackStats Worker (D1) is running.", {
      status: 200,
      headers: corsHeaders,
    });
  },
};
