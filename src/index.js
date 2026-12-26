export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, x-trackstats-key",
    };

    // Xử lý preflight CORS
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const expectedKey = env.TRACKSTATS_KEY || "";

    // Hàm kiểm tra key (nhận qua header x-trackstats-key hoặc query ?key=...)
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

    // 1. POST /api/ingest — Nhận dữ liệu từ Roblox Lua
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

        // Lưu mỗi acc 1 key riêng để không bị ghi đè khi gửi đồng thời
        await env.STATS_KV.put(`acc:${uid}`, JSON.stringify(record));

        return jsonRes({ ok: true, id: uid, server_ts: serverTs });
      } catch (err) {
        return jsonRes({ ok: false, error: String(err) }, 400);
      }
    }

    // 2. GET /api/stats — Trả toàn bộ danh sách acc cho web dashboard
    if (url.pathname === "/api/stats" && request.method === "GET") {
      if (!isAuthorized()) {
        return jsonRes({ ok: false, error: "Unauthorized" }, 401);
      }
      try {
        const list = await env.STATS_KV.list({ prefix: "acc:" });
        const accounts = {};

        await Promise.all(
          list.keys.map(async (k) => {
            const val = await env.STATS_KV.get(k.name, "json");
            if (val) {
              const id = k.name.slice(4); // bỏ tiền tố "acc:"
              accounts[id] = val;
            }
          })
        );

        return jsonRes({
          ok: true,
          accounts,
          ts: Math.floor(Date.now() / 1000),
        });
      } catch (err) {
        return jsonRes({ ok: false, error: String(err) }, 500);
      }
    }

    // 3. DELETE /api/stats — Xóa 1 acc (?id=...) hoặc xóa toàn bộ nếu không truyền id
    if (url.pathname === "/api/stats" && request.method === "DELETE") {
      if (!isAuthorized()) {
        return jsonRes({ ok: false, error: "Unauthorized" }, 401);
      }
      const targetId = url.searchParams.get("id");
      if (targetId) {
        await env.STATS_KV.delete(`acc:${targetId}`);
        return jsonRes({ ok: true, deleted: targetId });
      }
      const list = await env.STATS_KV.list({ prefix: "acc:" });
      await Promise.all(list.keys.map((k) => env.STATS_KV.delete(k.name)));
      return jsonRes({ ok: true, deleted_all: list.keys.length });
    }

    // Các route còn lại: trả file tĩnh từ thư mục public/ (nếu có cấu hình ASSETS)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("PS99 TrackStats Worker is running.", {
      status: 200,
      headers: corsHeaders,
    });
  },
};
