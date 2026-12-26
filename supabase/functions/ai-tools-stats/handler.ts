// ai-tools-stats handler (Dec 26 2026), shared by the ai-tools-stats edge function (REST) and the MCP tool ai_tools_stats.
//   getStats(): the build's snapshot (https://ynteractive.com/tools/ai-tools-stats.json: directory + submissions + listing
//     time, written by scripts/build-content.mjs) with the submission block replaced by a live call to
//     public.ai_tools_submission_stats() (supabase/ai-tools-stats.sql). Aggregates only: no emails, names or rows.
//   subscribe(): the page's "Get the monthly AI tools report" form. Adds the address to Maker Notes (newsletter_subscribers)
//     with source 'tool:ai-tools-stats' and the consent line. Never re-adds an unsubscribed address.
//     Limits: 5 per IP per hour (per instance), 60 new addresses per hour in all. Honeypot field: company (must be empty).
import { db } from "../_shared/ops/core.ts";
import { STATS_CONSENT, STATS_JSON_PATH, STATS_PATH, STATS_SOURCE } from "../_shared/ai-tools-stats.mjs";

const SITE = "https://ynteractive.com";
const SNAPSHOT_URL = SITE + STATS_JSON_PATH;
const EMAIL_RE = /^[^@\s<>"]+@[^@\s<>"]+\.[a-z]{2,}$/i;

let snap: { at: number; body: Record<string, unknown> | null } | null = null;
let live: { at: number; body: Record<string, unknown> | null } | null = null;

async function snapshot(): Promise<Record<string, unknown> | null> {
  if (snap && Date.now() - snap.at < 15 * 60000) return snap.body;
  let body: Record<string, unknown> | null = null;
  try {
    const r = await fetch(SNAPSHOT_URL, { signal: AbortSignal.timeout(15000), headers: { "User-Agent": "stepthrough-ai-tools-stats" } });
    if (r.ok) body = await r.json();
  } catch (e) { console.error("ai-tools-stats snapshot", (e as Error).message); }
  snap = { at: Date.now(), body: body ?? snap?.body ?? null };
  return snap.body;
}

async function liveSubmissions(): Promise<Record<string, unknown> | null> {
  if (live && Date.now() - live.at < 5 * 60000) return live.body;
  const { data, error } = await db().rpc("ai_tools_submission_stats");
  if (error) { console.error("ai-tools-stats rpc", error.message); return live?.body ?? null; }
  live = { at: Date.now(), body: data as Record<string, unknown> };
  return live.body;
}

/** The public aggregates. part: "all" (default), "directory" or "submissions". */
export async function getStats(part = "all"): Promise<[number, Record<string, unknown>]> {
  const [s, sub] = await Promise.all([snapshot(), liveSubmissions()]);
  if (!s && !sub) return [503, { ok: false, error: "Stats are not available right now. Please retry." }];
  const body: Record<string, unknown> = {
    ok: true,
    name: s?.name ?? "Stepthrough AI Tools Directory Stats",
    page: SITE + STATS_PATH,
    data_as_of: s?.data_as_of ?? null,
    submissions_as_of: (sub as { generated_at?: string } | null)?.generated_at ?? null,
    cite: s?.cite ?? null,
    license: s?.license ?? null,
    directory: s?.directory ?? null,
    submissions: sub ?? s?.submissions ?? null,
    listing_time: s?.listing_time ?? null,
    methods: s?.methods ?? null,
  };
  if (part === "directory") { delete body.submissions; delete body.listing_time; }
  else if (part === "submissions") delete body.directory;
  return [200, body];
}

const hits = new Map<string, number[]>();
async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

/** Maker Notes opt-in from the page form. Returns [status, body]. */
export async function subscribe(p: Record<string, unknown>, ctx: { ip: string; via: string; src: string | null }): Promise<[number, Record<string, unknown>]> {
  if (String(p.company ?? "").trim()) return [200, { ok: true, message: "Thanks! You are on the list." }]; // honeypot
  const email = String(p.email ?? "").trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return [400, { ok: false, error: "Enter a valid email address." }];
  if (ctx.ip) {
    const k = await sha("ats:" + ctx.ip);
    const now = Date.now();
    const list = (hits.get(k) ?? []).filter((t) => now - t < 3600_000);
    if (list.length >= 5) return [429, { ok: false, error: "Too many tries. Please wait a bit and retry." }];
    list.push(now); hits.set(k, list);
  }
  const { data: row } = await db().from("newsletter_subscribers").select("id,status,consented_at").ilike("email", email.replace(/[\\%_]/g, "\\$&")).maybeSingle();
  const note = STATS_CONSENT + ` (${STATS_SOURCE} ${ctx.via}${ctx.src ? " " + ctx.src : ""})`;
  if (!row) {
    const { count } = await db().from("newsletter_subscribers").select("id", { count: "exact", head: true }).eq("source", STATS_SOURCE).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if ((count ?? 0) >= 60) return [429, { ok: false, error: "Lots of sign-ups right now. Please retry in an hour." }];
    const { error } = await db().from("newsletter_subscribers").insert({ email, source: STATS_SOURCE, status: "subscribed", consent_note: note, consented_at: new Date().toISOString() });
    if (error) { console.error("ai-tools-stats subscribe", error.message); return [500, { ok: false, error: "Something went wrong. Please retry." }]; }
    return [200, { ok: true, message: "Thanks! You are on the list for the monthly AI tools report (it comes with Maker Notes, our free weekly tips)." }];
  }
  if (row.status !== "subscribed") return [200, { ok: true, message: "This address unsubscribed from our emails earlier, so we did not add it again. Write to rbreen@ynteractive.com to rejoin." }];
  if (!row.consented_at) await db().from("newsletter_subscribers").update({ consented_at: new Date().toISOString(), consent_note: note }).eq("id", row.id);
  return [200, { ok: true, message: "You are already on the list. The monthly AI tools report will come to this address." }];
}
