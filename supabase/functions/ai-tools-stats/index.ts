// ai-tools-stats (Dec 26 2026): free JSON API behind ynteractive.com/tools/ai-tools-stats. No key, no account, CORS open.
//   GET  /functions/v1/ai-tools-stats                 -> all aggregates (directory + submissions + listing time + methods)
//   GET  /functions/v1/ai-tools-stats?part=directory  -> directory only;  ?part=submissions -> submissions only
//   POST /functions/v1/ai-tools-stats  JSON { email, company (honeypot), src? } -> Maker Notes opt-in for the monthly report
// Aggregates only (no emails, names or per-submitter rows). Logic: handler.ts (shared with the MCP tool ai_tools_stats).
// Deploy: supabase functions deploy ai-tools-stats --project-ref jlofvdsritonrhigsqjf --use-api --no-verify-jwt
// SQL: supabase/ai-tools-stats.sql (public.ai_tools_submission_stats). No extra secrets.
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { getStats, subscribe } from "./handler.ts";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, apikey, authorization, x-client-info",
};
const json = (body: unknown, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body, null, 1), { status, headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": cache } });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  try {
    if (req.method === "GET") {
      const part = url.searchParams.get("part") ?? "all";
      if (!["all", "directory", "submissions"].includes(part)) return json({ ok: false, error: "part must be all, directory or submissions" }, 400);
      const [status, body] = await getStats(part);
      return json(body, status, status === 200 ? "public, max-age=300" : "no-store");
    }
    if (req.method === "POST") {
      let p: Record<string, unknown> = {};
      try { p = await req.json(); } catch { return json({ ok: false, error: "Send JSON." }, 400); }
      const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
      const via = String(p.via ?? "") === "page" ? "page" : "api";
      const [status, body] = await subscribe(p, { ip, via, src: String(p.src ?? "").slice(0, 60) || null });
      return json(body, status);
    }
    return json({ ok: false, error: "GET or POST" }, 405);
  } catch (e) {
    console.error("ai-tools-stats", (e as Error).message);
    return json({ ok: false, error: "Something went wrong. Please retry." }, 500);
  }
});
