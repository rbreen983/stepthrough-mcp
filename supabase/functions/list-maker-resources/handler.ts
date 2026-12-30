// list-maker-resources handler (Dec 26 2026), shared by the list-maker-resources edge function (REST, the /tools/<slug>
// pages' forms), the MCP server (supabase/functions/mcp: find_maker_resources + find_launch_directories alias) and the
// launch-week planner (supabase/functions/launch-plan: rowsOf + filterRows).
//
// Filters: audience (ai-tools|saas|mcp-servers|browser-extensions|mobile-apps|gpts-and-skills: the "get the list" for each
// maker audience, see AUDIENCES in _shared/maker-resource-types.mjs; it sets the type itself), type (default launch-directories), app_type (ai|saas|mobile|devtools|general), free_only, dofollow,
// accepts_api, region, deadline_after (YYYY-MM-DD), q (name/summary text), limit (1-25, default 10).
// Without email: returns the top matches (no sign-up). With email: also emails a short summary with a link to the FULL
// filtered list on ynteractive.com/tools/r (CSV download there; no attachment since Dec 26 2026) through Resend and adds the address to Maker Notes (newsletter_subscribers) with RESOURCES_CONSENT,
// source 'where-to-submit' for launch directories, 'tools-<type>' for the others. An unsubscribed address is never re-added.
// Limits: lists 120/IP/hour; emails 5/IP/hour, 3/email/day, 400/day in all. Honeypot field: company (must be empty).
import { db, opsLog } from "../_shared/ops/core.ts";
import { resultToken, resultUrl, sendToolMail, toolMail } from "../_shared/tool-email.ts";
import { APP_TYPE_IDS, APP_TYPES, AUDIENCE_BY_ID, AUDIENCE_IDS, AUDIENCE_SOURCE_TYPES, AUDIENCES, MIN_PUBLISH, RESOURCE_TYPES, RESOURCES_CONSENT, REPORT_EMAIL, TYPE_BY_ID, TYPE_IDS, audiencePath, audienceRows, pagePath } from "../_shared/maker-resource-types.mjs";

const SITE = "https://ynteractive.com";
const LIMIT_LIST_IP_HOUR = 120, LIMIT_EMAIL_IP_HOUR = 5, LIMIT_EMAIL_DAY = 3, LIMIT_EMAIL_ALL_DAY = 400;
const EMAIL_RE = /^[^@\s<>"]+@[^@\s<>"]+\.[a-z]{2,}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export type Row = {
  id: string; resource_type: string; slug: string; name: string; url: string; action_url: string | null; summary: string | null;
  category: string | null; app_types: string[]; cost: string; price: string | null; deadline: string | null; region: string;
  eligibility: string | null; dofollow: boolean | null; accepts_api: boolean | null; submit_method: string | null; dr: number | null;
  ours: boolean; last_verified: string; live_checked: string | null; extra: Record<string, unknown>;
};
export type Filters = { type: string; audience?: string; app_type?: string; free_only?: boolean; dofollow?: boolean; accepts_api?: boolean; region?: string; deadline_after?: string; q?: string; limit: number };
export type Ctx = { via: "page" | "api" | "mcp"; ip?: string; src?: string | null };

const truthy = (v: unknown) => v === true || v === 1 || ["1", "true", "yes", "on"].includes(String(v ?? "").toLowerCase());
const has = (v: unknown) => v !== undefined && v !== null && v !== "";

/** Validates the raw params (query string or JSON body). Returns filters or an error message. */
export function parseFilters(p: Record<string, unknown>): Filters | string {
  let audience: string | undefined;
  if (has(p.audience)) {
    audience = String(p.audience).trim().toLowerCase();
    const a = AUDIENCE_BY_ID[audience];
    if (!a) return `audience must be one of: ${AUDIENCE_IDS.join(", ")}`;
    // An audience picks its own list: the launch directories (app_type preset, or the audience's own matching rules).
    p = { ...p, type: "launch-directories", app_type: a.mode === "app_type" ? a.app_type : undefined };
  }
  const type = String(p.type ?? p.resource_type ?? "launch-directories").trim().toLowerCase();
  if (!TYPE_BY_ID[type]) return `type must be one of: ${TYPE_IDS.join(", ")}`;
  const f: Filters = { type, limit: 10 };
  if (audience) f.audience = audience;
  if (has(p.app_type)) {
    const a = String(p.app_type).trim().toLowerCase();
    if (!APP_TYPE_IDS.includes(a)) return `app_type must be one of: ${APP_TYPE_IDS.join(", ")}`;
    f.app_type = a;
  }
  if (has(p.free_only) && truthy(p.free_only)) f.free_only = true;
  if (has(p.dofollow) && truthy(p.dofollow)) f.dofollow = true;
  if (has(p.accepts_api) && truthy(p.accepts_api)) f.accepts_api = true;
  if (has(p.region)) f.region = String(p.region).trim().slice(0, 60);
  if (has(p.deadline_after)) {
    const d = String(p.deadline_after).trim();
    if (!DATE_RE.test(d)) return "deadline_after must be YYYY-MM-DD";
    f.deadline_after = d;
  }
  if (has(p.q)) f.q = String(p.q).trim().slice(0, 80);
  if (has(p.limit)) {
    const n = parseInt(String(p.limit), 10);
    if (!Number.isFinite(n) || n < 1) return "limit must be 1-25";
    f.limit = Math.min(25, n);
  }
  return f;
}

/** Ranking. fit: open places before platform-only marketplaces (they only take apps built for that platform), then free +
 * verified dofollow, then dofollow, then DR, then name; niche (vertical, design-gallery, non-English) entries after broad ones.
 * Ours get no boost (Robert's rule). */
function sortRows(rows: Row[], sort: string): Row[] {
  const free = (r: Row) => r.cost === "free" || r.cost === "freemium";
  const today = new Date().toISOString().slice(0, 10);
  const cmp: Record<string, (a: Row, b: Row) => number> = {
    fit: (a, b) => (Number(!!a.extra?.platform_only) - Number(!!b.extra?.platform_only)) || (Number(!!a.extra?.niche) - Number(!!b.extra?.niche)) || (Number(free(b) && b.dofollow === true) - Number(free(a) && a.dofollow === true)) || (Number(b.dofollow === true) - Number(a.dofollow === true)) || ((b.dr ?? -1) - (a.dr ?? -1)) || a.name.localeCompare(b.name),
    deadline: (a, b) => {
      // Deadline, else the event's start date (events, hackathons); past or missing dates go last.
      const key = (r: Row) => { const d = r.deadline || String(r.extra?.event_date ?? "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today ? d : "9999"; };
      const da = key(a), dbb = key(b);
      return da.localeCompare(dbb) || a.name.localeCompare(b.name);
    },
    name: (a, b) => a.name.localeCompare(b.name),
    // Audience lists (rows already made for that product): free + verified dofollow, then dofollow, then DR, then name.
    made: (a, b) => (Number(free(b) && b.dofollow === true) - Number(free(a) && a.dofollow === true)) || (Number(b.dofollow === true) - Number(a.dofollow === true)) || ((b.dr ?? -1) - (a.dr ?? -1)) || a.name.localeCompare(b.name),
  };
  return [...rows].sort(cmp[sort] || cmp.name);
}

let cache: { at: number; rows: Map<string, Row[]> } = { at: 0, rows: new Map() };
export async function rowsOf(type: string): Promise<Row[]> {
  if (Date.now() - cache.at > 10 * 60000) cache = { at: Date.now(), rows: new Map() };
  const hit = cache.rows.get(type);
  if (hit) return hit;
  const { data, error } = await db().from("maker_resources")
    .select("id,resource_type,slug,name,url,action_url,summary,category,app_types,cost,price,deadline,region,eligibility,dofollow,accepts_api,submit_method,dr,ours,last_verified,live_checked,extra")
    .eq("resource_type", type).eq("active", true).limit(5000);
  if (error) throw new Error("db: " + error.message);
  cache.rows.set(type, (data || []) as Row[]);
  return (data || []) as Row[];
}

export function filterRows(all: Row[], f: Filters, sortOverride?: string): Row[] {
  const q = f.q?.toLowerCase();
  const out = all.filter((r) => {
    if (f.app_type && f.app_type !== "general" && !r.app_types.includes(f.app_type) && !r.app_types.includes("general")) return false;
    if (f.app_type === "general" && !r.app_types.includes("general")) return false;
    if (f.free_only && !(r.cost === "free" || r.cost === "freemium")) return false;
    if (f.dofollow && r.dofollow !== true) return false;
    if (f.accepts_api && r.accepts_api !== true) return false;
    if (f.region && !(r.region === "global" || r.region.toLowerCase().includes(f.region.toLowerCase()))) return false;
    if (f.deadline_after && r.deadline && r.deadline < f.deadline_after) return false;
    if (q && !(`${r.name} ${r.summary ?? ""} ${r.category ?? ""}`.toLowerCase().includes(q))) return false;
    return true;
  });
  if (sortOverride) return sortRows(out, sortOverride);
  const sorted = sortRows(out, TYPE_BY_ID[f.type].sort);
  if (TYPE_BY_ID[f.type].sort !== "fit" || !f.app_type || f.app_type === "general") return sorted;
  // A specific app type: alternate places made for that type with general launch sites (each list in fit order), so the
  // top 10 has both; platform-only marketplaces stay at the end.
  const open = sorted.filter((r) => !r.extra?.platform_only), plat = sorted.filter((r) => r.extra?.platform_only);
  const spec = open.filter((r) => r.app_types.includes(f.app_type!)), gen = open.filter((r) => !r.app_types.includes(f.app_type!));
  const mixed: Row[] = [];
  for (let i = 0; i < Math.max(spec.length, gen.length); i++) { if (spec[i]) mixed.push(spec[i]); if (gen[i]) mixed.push(gen[i]); }
  return [...mixed, ...plat];
}

/** The matches for any filters: a type list, a where-to-submit app-type preset, or a 'match' audience (rows made for that
 * product first, then launch sites that take any app when the audience allows it). total = the unfiltered list size. */
export async function matchesFor(f: Filters): Promise<{ matches: Row[]; total: number }> {
  const a = f.audience ? AUDIENCE_BY_ID[f.audience] : null;
  if (!a || a.mode !== "match") { const all = await rowsOf(f.type); return { matches: filterRows(all, f), total: all.length }; }
  const by: Record<string, Row[]> = {};
  for (const t of AUDIENCE_SOURCE_TYPES) by[t] = await rowsOf(t);
  const { specific, general } = audienceRows(a, by) as { specific: Row[]; general: Row[] };
  const g = { ...f, app_type: undefined };
  return { matches: [...filterRows(specific, g, "made"), ...filterRows(general, g, "fit")], total: specific.length + general.length };
}

const costLabel = (r: Row) => r.cost === "unknown" ? "unknown" : r.cost === "freemium" ? "free tier" : r.cost;
const dfLabel = (v: boolean | null) => v === true ? "dofollow" : v === false ? "nofollow" : "unknown";

/** Deadline wording: a date, "rolling / check site" when none is posted, or closed when the date has passed. */
export function deadlineLabel(d: string | null, uncertain = false): string {
  if (!d) return "rolling / check site";
  if (uncertain) return `rolling / check site (next expected ${d})`;
  return d < new Date().toISOString().slice(0, 10) ? `closed ${d}; check site for the next round` : d;
}

/** The public shape of one entry (API, MCP, page). */
export function publicRow(r: Row, rank: number) {
  return {
    rank, name: r.name, url: r.url, submit_url: r.action_url || r.url, summary: r.summary, category: r.category,
    app_types: r.app_types, cost: r.cost, price: r.price, deadline: r.deadline, deadline_label: deadlineLabel(r.deadline, !!r.extra?.deadline_uncertain), region: r.region, eligibility: r.eligibility,
    dofollow: r.dofollow, accepts_api: r.accepts_api, submit_method: r.submit_method, dr: r.dr, ours: r.ours,
    last_verified: r.last_verified,
    event_date: (r.extra?.event_date as string) ?? null,
    stars: (r.extra?.stars as number) ?? null,
    verification: (r.extra?.verification as string) ?? null,
  };
}

export function csvOf(rows: Row[]): string {
  const cols = ["done", "rank", "name", "submit_url", "website", "category", "cost", "price", "dofollow", "ahrefs_dr", "accepts_api", "submit_method", "deadline", "region", "eligibility", "ours", "notes", "last_verified"];
  const q = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = rows.map((r, i) => [ "", i + 1, r.name, r.action_url || r.url, r.url, r.category, r.cost, r.price, dfLabel(r.dofollow), r.dr, r.accepts_api ? "yes" : "", r.submit_method, deadlineLabel(r.deadline, !!r.extra?.deadline_uncertain), r.region, r.eligibility, r.ours ? "ours" : "", (r.extra?.notes as string) || r.summary, r.last_verified ].map(q).join(","));
  return "\ufeff" + [cols.join(","), ...lines].join("\r\n") + "\r\n";
}

export function describe(f: Filters): string {
  const t = f.audience ? { label: AUDIENCE_BY_ID[f.audience].listLabel } : TYPE_BY_ID[f.type];
  const bits = [f.app_type && !f.audience ? (APP_TYPES.find((a) => a.id === f.app_type)?.label || f.app_type) : "", f.free_only ? "free only" : "", f.dofollow ? "dofollow only" : "", f.accepts_api ? "accepts API/agent submissions" : "", f.region ? "region " + f.region : "", f.deadline_after ? "deadline after " + f.deadline_after : "", f.q ? `"${f.q}"` : ""].filter(Boolean);
  return t.label + (bits.length ? " (" + bits.join(", ") + ")" : "");
}

// Short email (Dec 26 2026 deliverability, round 2): a summary plus the top names (no links), one link to the full list
// on the hosted result page (CSV download there). No attachment, links only on ynteractive.com.
const EMAIL_TOP = 5;
function listEmail(f: Filters, rows: Row[], unsubToken: string | null, resultLink: string, page: string, t: { noun: string; fields: string[] }) {
  const verified = rows.map((r) => r.last_verified).sort();
  const vline = verified.length ? ` Entries last verified ${verified[0]}${verified[0] !== verified[verified.length - 1] ? " to " + verified[verified.length - 1] : ""}.` : "";
  const top = rows.slice(0, EMAIL_TOP);
  const facts = (r: Row) => [costLabel(r) + (r.price ? `: ${r.price}` : ""), t.fields.includes("dofollow") ? dfLabel(r.dofollow) : "", r.dr !== null && t.fields.includes("dr") ? `DR ${r.dr}` : "", t.fields.includes("deadline") ? `deadline: ${deadlineLabel(r.deadline, !!r.extra?.deadline_uncertain)}` : (r.deadline ? `deadline ${r.deadline}` : "")].filter(Boolean).join(", ");
  const label = describe(f);
  const body = toolMail({
    intro: `Your list is ready: ${label}, ${rows.length} ${t.noun}.${vline}`,
    itemsLead: top.length ? `The top ${top.length}:` : undefined,
    items: top.map((r) => `${r.name}${r.ours ? " (ours)" : ""}${facts(r) ? " (" + facts(r) + ")" : ""}`),
    note: rows.length > top.length ? `All ${rows.length} are on your list page, with submit links and a CSV you can tick off in Sheets or Excel.` : "Your list page has the submit links and a CSV with a done column.",
    result: { url: resultLink, label: `Open your full list (${rows.length})` },
    again: page ? { url: page, label: "change the filters", lead: "Need a different list? You can" } : undefined,
    unsubToken,
    asked: "this list",
  });
  return { subject: `Your list: ${label} (${rows.length})`, ...body };
}

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

/** Maker Notes: add with consent, or record consent on an existing subscribed row without it. Never re-adds an unsubscribed address. */
async function joinMakerNotes(email: string, source: string, via: string): Promise<{ token: string; unsubscribed: boolean }> {
  const { data: row } = await db().from("newsletter_subscribers").select("id,status,consented_at,unsub_token").ilike("email", email.replace(/[\\%_]/g, "\\$&")).maybeSingle();
  const note = RESOURCES_CONSENT + ` (${source} ${via})`;
  if (!row) {
    const { data, error } = await db().from("newsletter_subscribers").insert({ email, source, status: "subscribed", consent_note: note, consented_at: new Date().toISOString() }).select("unsub_token").single();
    if (error) throw new Error("subscribe: " + error.message);
    return { token: data.unsub_token, unsubscribed: false };
  }
  if (row.status === "subscribed" && !row.consented_at) await db().from("newsletter_subscribers").update({ consented_at: new Date().toISOString(), consent_note: note }).eq("id", row.id);
  return { token: row.unsub_token, unsubscribed: row.status !== "subscribed" };
}

/** The whole request: filters -> top matches; with email, the full list by email + Maker Notes. Returns [status, body]. */
export async function listResources(p: Record<string, unknown>, ctx: Ctx): Promise<[number, Record<string, unknown>]> {
  if (String(p.company ?? "").trim()) return [200, { ok: true, queued: true }]; // honeypot: look fine, do nothing
  const f = parseFilters(p);
  if (typeof f === "string") return [400, { ok: false, error: f, types: TYPE_IDS, app_types: APP_TYPE_IDS }];
  const email = String(p.email ?? "").trim().toLowerCase();
  if (email && (!EMAIL_RE.test(email) || email.length > 254)) return [400, { ok: false, error: "Enter a valid email address." }];
  const ipHash = ctx.ip ? await sha("mr:" + ctx.ip) : null;
  const since = (ms: number) => new Date(Date.now() - ms).toISOString();
  const count = async (q: any) => ((await q).count ?? 0) as number;
  const base = () => db().from("maker_resource_requests").select("id", { count: "exact", head: true });

  if (ipHash && await count(base().eq("ip_hash", ipHash).gte("created_at", since(3600_000))) >= LIMIT_LIST_IP_HOUR) {
    return [429, { ok: false, error: "That's the limit for now. Try again in an hour." }];
  }
  if (email) {
    const [byIp, byEmail, all] = await Promise.all([
      ipHash ? count(base().eq("ip_hash", ipHash).not("email", "is", null).gte("created_at", since(3600_000))) : Promise.resolve(0),
      count(base().eq("email", email).gte("created_at", since(86400_000))),
      count(base().not("email", "is", null).gte("created_at", since(86400_000))),
    ]);
    if (byIp >= LIMIT_EMAIL_IP_HOUR || byEmail >= LIMIT_EMAIL_DAY || all >= LIMIT_EMAIL_ALL_DAY) {
      return [429, { ok: false, error: "That's the email limit for now. Try again later, or email rbreen@ynteractive.com." }];
    }
  }

  const aud = f.audience ? AUDIENCE_BY_ID[f.audience] : null;
  const t = aud ? { ...TYPE_BY_ID[f.type], label: aud.listLabel, noun: aud.noun, source: aud.source } : TYPE_BY_ID[f.type];
  const { matches, total } = await matchesFor(f);
  const published = aud?.mode === "app_type" || total >= MIN_PUBLISH;
  const pageUrl = published ? SITE + (aud ? audiencePath(aud) : pagePath(t)) : "";
  const verified = matches.map((r) => r.last_verified).sort();
  const body: Record<string, unknown> = {
    ok: true, type: f.type, ...(aud ? { audience: aud.id, get_listed: SITE + aud.submitPath } : {}), label: t.label, filters: { ...f, limit: undefined }, total_matches: matches.length,
    results: matches.slice(0, f.limit).map((r, i) => publicRow(r, i + 1)),
    sort: aud?.mode === "match" ? `places made for ${aud.lower} first (free with verified dofollow, then dofollow, then Ahrefs DR high to low)${aud.general ? ", then launch sites that take any app" : ""}; ours get no boost` : t.sort === "fit" ? "places made for your app type alternate with general launch sites; within each: free with verified dofollow first, then dofollow, then Ahrefs DR high to low; platform-only marketplaces last; ours get no boost" : t.sort === "deadline" ? "soonest upcoming deadline first" : "name A-Z",
    last_verified: verified.length ? { from: verified[0], to: verified[verified.length - 1] } : null,
    page: pageUrl || null,
    report_outdated: `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent("Outdated entry: " + t.label)}`,
  };
  const { data: ins } = await db().from("maker_resource_requests").insert({ resource_type: f.type, filters: f, email: email || null, ip_hash: ipHash, via: ctx.via, src: ctx.src ?? null, matches: matches.length }).select("id").single();

  if (!email) {
    body.full_list = `Add "email" to get all ${matches.length} by email (a link to the full list page with a CSV download). That also adds the address to Maker Notes, our free weekly tips for makers (unsubscribe anytime); only send an email the person agreed to.`;
    return [200, body];
  }
  // Dec 26 2026: opted in by default. An unsubscribed address is never emailed.
  const optIn = true; // Dec 28 2026 (Robert: "if it's possible, we need to force opt-in. We are providing a value here."): an email always joins Maker Notes;
  // newsletter_opt_in=false is ignored. An unsubscribed address is never re-added (joinMakerNotes) and send time skips suppressed/bounced.
  body.maker_notes = optIn;
  let emailed = false, err = "";
  try {
    let unsub: string | null = null;
    if (optIn) {
      const sub = await joinMakerNotes(email, t.source, ctx.via);
      if (sub.unsubscribed) throw new Error("unsubscribed address: not emailed");
      unsub = sub.token;
    } else {
      const { data: row } = await db().from("newsletter_subscribers").select("status").ilike("email", email.replace(/[\\%_]/g, "\\$&")).maybeSingle();
      if (row && row.status !== "subscribed") throw new Error("unsubscribed address: not emailed");
    }
    const link = resultUrl(ins?.id ? await resultToken("mr", ins.id) : null, body.page ? String(body.page) : SITE + "/tools");
    const m = listEmail(f, matches, unsub, link, pageUrl, t);
    const id = await sendToolMail(email, m.subject, m, unsub, [{ name: "kind", value: "maker_resources" }, { name: "type", value: f.type.replace(/[^a-z0-9_-]/g, "") }]);
    const out = { id };
    if (link.includes("/tools/r?")) body.results_page = link;
    emailed = true;
    if (ins?.id) await db().from("maker_resource_requests").update({ status: "emailed", resend_id: out.id ?? null }).eq("id", ins.id);
  } catch (e) {
    err = String((e as Error)?.message || e).slice(0, 300);
    if (ins?.id) await db().from("maker_resource_requests").update({ status: "email_failed", error: err }).eq("id", ins.id);
  }
  await opsLog("list-maker-resources", emailed ? "emailed" : "email_failed", false, { type: f.type, matches: matches.length, via: ctx.via, err: err || undefined }, email).catch(() => {});
  body.emailed = emailed;
  if (!emailed) body.email_error = err.startsWith("unsubscribed") ? "This address unsubscribed from our emails, so we did not send the list." : "We could not email the list just now. The top matches are below.";
  return [200, body];
}

/** Every type with its live entry count; page only for published types (MIN_PUBLISH+ entries). */
export async function typesSummary() {
  const out = [];
  for (const t of RESOURCE_TYPES) {
    const n = (await rowsOf(t.type)).length;
    if (n) out.push({ type: t.type, label: t.label, entries: n, page: n >= MIN_PUBLISH ? SITE + pagePath(t) : null, sort: t.sort });
  }
  return out;
}

/** Every maker audience with its two paths: get listed (submit form) and get the list (entries, page when published). */
export async function audiencesSummary() {
  const out = [];
  for (const a of AUDIENCES) {
    const f = parseFilters({ audience: a.id }) as Filters;
    const { total, matches } = await matchesFor(f);
    const published = a.mode === "app_type" || total >= MIN_PUBLISH;
    out.push({ audience: a.id, label: a.label, get_listed: SITE + a.submitPath, get_the_list: { entries: matches.length, page: published ? SITE + audiencePath(a) : null, api: `https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/list-maker-resources?audience=${a.id}` } });
  }
  return out;
}
