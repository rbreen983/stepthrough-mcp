// Dec 22 2026: docs moved to /content/ai-tools/submit-api; rows carry source (api | html-form) and the optional via field.
// Dec 23 2026: rows also carry referrer (the caller's field, else the Referer header), utm_* and landing_path.
// submit-tool: the public, documented submit endpoint for AI tool makers, listing services and AI agents (Dec 16 2026).
//
//   POST https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/submit-tool
//     JSON (application/json) or a plain HTML form post (application/x-www-form-urlencoded or multipart/form-data).
//     Fields: tool_name, url (or website_url), email, category, description, use_case (optional), contact_name (optional), phone (optional).
//     ?dry_run=1 (or "dry_run": true / "validate_only": true in the body): validate and check duplicates and limits only;
//     nothing is stored and no email goes out.
//   GET  the same URL: a short JSON description of the fields (the full one is https://ynteractive.com/for-makers.json,
//        OpenAPI at https://ynteractive.com/openapi.json).
//
// It only inserts a tool_submissions row (status 'new'); a separate review job reads new rows and a person reviews
// every submission. Rows carry the caller's user agent, so agent traffic can be counted.
// The /for-makers HTML form also posts here when JavaScript is off (from_page '/for-makers (html post)'); that answer is a 303 to /content/ai-tools/submitted or /content/ai-tools/submit-error.
//
// Abuse protection: a honeypot field (company_site), dedupe of the same website within 90 days (answered 200, not stored
// twice), a per-IP limit (tool_submissions.client_ip_hash: salted SHA-256, never the raw IP) and a per-email-domain limit
// (company domains only), on top of the table trigger tool_submissions_rate_limit (3 per email per hour, 60 per 10 min).
// Deploy: supabase functions deploy submit-tool --no-verify-jwt (public; no key needed). Redeploy mcp too (it imports this).
// Dec 23 2026: the logic lives here (handleSubmit) so the MCP server (supabase/functions/mcp) runs the very same checks;
// a stored submission now answers with submission_id, review (what happens next), expected_listing_page and check_status.
import { db, hostOf } from "../_shared/ops/core.ts";
import { FREE } from "../_shared/ops/lists.ts";
import { isSharedMailHost } from "../_shared/ops/support-box.ts";
import { CATEGORY_NAMES, categoryPage } from "../_shared/ai-tool-categories.ts";

const SITE = "https://ynteractive.com";
export const MCP_URL = "https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/mcp";
/** What an agent can tell the maker after a successful submit (Dec 23 2026). No promise of a faster review. */
export const NEXT_STEPS = "We review every submission by hand and email the contact address, usually within a day or two. The maker should reply to that email: a free listing goes live only after the maker replies.";
const DOCS = SITE + "/content/ai-tools/submit-api";
const SUBMITTED = SITE + "/content/ai-tools/submitted", SUBMIT_ERROR = SITE + "/content/ai-tools/submit-error";
const IP_PER_HOUR = 20, IP_PER_DAY = 60, DOMAIN_PER_DAY = 25, DEDUPE_DAYS = 90;
const OWN = ["ynteractive.com", "tableaucommons.com", "stepthrough.ai"];
const BLOCKED_TOPIC = /\b(crypto|casino|gambl\w*|betting|porn|adult|nsfw|escort)\b/i;
const HEARD = ["google", "ai-search", "directory", "linkedin-x", "email", "other", "newsletter", "reddit-community", "friend", "api"];

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info" };
const out = (body: unknown, status = 200) => new Response(JSON.stringify(body, null, 1), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
const redirect = (to: string) => new Response(null, { status: 303, headers: { ...CORS, Location: to } });

export const FIELDS = {
  tool_name: "required, 1-120 characters: the tool's name",
  website_url: "required: the tool's website, https://... (url is accepted too)",
  email: "required: a contact email at the maker (or the listing service submitting for them); we reply there",
  category: "optional: one of the categories listed in 'categories', spelled exactly; default 'Other'",
  description: "required, 1-300 characters: one line on what the tool does for someone at work",
  use_case: "optional, up to 1000 characters: a work task you'd like the free lesson to teach",
  contact_name: "optional, up to 120 characters: the maker's name",
  phone: "optional, up to 30 characters: a phone number to reach you about the listing (+ digits spaces ( ) - . kept, anything else dropped; never shared or sold)",
  via: "optional, up to 100 characters: the listing service or AI agent submitting (for example ListingBott, Claude Cowork)",
  referrer: "optional, up to 300 characters: the page that sent you to us, if any (the request's Referer header is used when this is empty)",
  utm_source: "optional, up to 100 characters (utm_medium, utm_campaign, utm_content too): campaign tags from the link that brought you",
  dry_run: "optional boolean (or ?dry_run=1): validate only; nothing is stored and no email is sent",
};

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function clientIp(req: Request) {
  return (req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0] || req.headers.get("x-real-ip") || "").trim();
}
const truthy = (v: unknown) => v === true || /^(1|true|yes|on)$/i.test(String(v ?? ""));
const str = (v: unknown, max = 5000) => String(v ?? "").replace(/\u0000/g, "").trim().slice(0, max);

async function readBody(req: Request): Promise<{ data: Record<string, unknown>; form: boolean }> {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    const data: Record<string, unknown> = {};
    for (const [k, v] of fd.entries()) if (typeof v === "string") data[k] = v;
    return { data, form: true };
  }
  const text = await req.text();
  if (!text.trim()) return { data: {}, form: false };
  try {
    const j = JSON.parse(text);
    if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("not an object");
    return { data: j as Record<string, unknown>, form: false };
  } catch { throw new Error("Send a JSON object (Content-Type: application/json) or a form post."); }
}

/** opts.fromPage: the from_page value for JSON calls (default "api"; the MCP server passes "mcp"). */
export async function handleSubmit(req: Request, opts: { fromPage?: string } = {}): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "GET") {
    return out({
      name: "Stepthrough AI tools directory: submit a tool", method: "POST", content_types: ["application/json", "application/x-www-form-urlencoded"],
      fields: FIELDS, categories: CATEGORY_NAMES, free: true, captcha: false, account: false, docs: DOCS, openapi: SITE + "/openapi.json", human_form: SITE + "/content/ai-tools/submit",
      email_alternative: "rbreen@ynteractive.com (one email can list several tools)",
      mcp_server: MCP_URL + " (Streamable HTTP; tools submit_tool, check_status, list_categories)",
      after_submit: NEXT_STEPS,
    });
  }
  if (req.method !== "POST") return out({ ok: false, error: "Use POST. Docs: " + DOCS }, 405);

  let body: Record<string, unknown>, form = false;
  try { ({ data: body, form } = await readBody(req)); } catch (e) { return out({ ok: false, error: String((e as Error).message), docs: DOCS }, 400); }
  const q = new URL(req.url).searchParams;
  const dry = truthy(q.get("dry_run")) || truthy(q.get("validate_only")) || truthy(body.dry_run) || truthy(body.validate_only);
  const fail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
    form ? redirect(SUBMIT_ERROR + "?reason=" + encodeURIComponent(status === 429 ? "limit" : "fields")) : out({ ok: false, error, ...extra, docs: DOCS }, status);
  const okDone = (payload: Record<string, unknown>) => form ? redirect(SUBMITTED) : out({ ok: true, ...payload });

  // Honeypot (the HTML form's hidden company_site field): answer like a success, store nothing.
  if (str(body.company_site)) return okDone({ status: "received" });

  // ---- validate
  const tool_name = str(body.tool_name ?? body.name ?? body.tool, 200);
  let url = str(body.url ?? body.website_url ?? body.website, 400);
  if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
  const email = str(body.email, 300).toLowerCase();
  const category = str(body.category, 200) || "Other";
  const description = str(body.description, 2000).replace(/\s+/g, " ");
  const use_case = str(body.use_case, 1000) || null;
  const contact_name = str(body.contact_name, 120) || "(not given)";
  // Optional phone (Dec 22 2026): cleaned, never a reason to reject; never logged.
  const phone = str(body.phone, 200).replace(/[^0-9+() .-]/g, "").replace(/\s+/g, " ").slice(0, 30).trim() || null;
  const host = hostOf(url);
  const problems: string[] = [];
  if (!tool_name) problems.push("tool_name is required");
  else if (tool_name.length > 120) problems.push("tool_name must be 120 characters or fewer");
  if (!url) problems.push("website_url is required");
  else if (url.length > 300 || !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(url) || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) problems.push("website_url must be the tool's website, like https://yourtool.com");
  if (!email) problems.push("email is required");
  else if (email.length > 254 || !/^[^\s@]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email)) problems.push("email is not a valid address");
  if (category.length > 60) problems.push("category must be 60 characters or fewer");
  if (!description) problems.push("description is required");
  else if (description.length > 300) problems.push("description must be 300 characters or fewer (one line)");
  if (problems.length) return fail(422, problems.join("; "), { problems, fields: FIELDS });
  if (OWN.some((o) => host === o || host.endsWith("." + o))) return fail(422, "That is our own site.");
  if (BLOCKED_TOPIC.test(tool_name + " " + description)) return fail(422, "We don't list tools in this category (gambling, crypto, adult).");

  const emailDomain = email.split("@")[1];
  const ua = str(req.headers.get("user-agent"), 300) || null;
  const ip = clientIp(req);
  const ipHash = ip ? (await sha((Deno.env.get("SUBMIT_IP_SALT") || Deno.env.get("SUPABASE_URL") || "") + "|" + ip)).slice(0, 32) : null;
  const since = (ms: number) => new Date(Date.now() - ms).toISOString();

  // ---- dedupe: the same website in the last DEDUPE_DAYS days (any status) is answered as already received
  {
    const { data: dup, error } = await db().from("tool_submissions").select("id,created_at,status")
      .or(`website_url.ilike.%//${host}%,website_url.ilike.%//www.${host}%`).gte("created_at", since(DEDUPE_DAYS * 86400000)).limit(1);
    if (error) return out({ ok: false, error: "Could not check right now, please retry in a minute." }, 503);
    if (dup && dup.length) return okDone({ status: "duplicate", dry_run: dry, message: "We already have a submission for " + host + " (" + String(dup[0].created_at).slice(0, 10) + "). No need to send it again; we reply by email.", review: NEXT_STEPS, expected_listing_page: categoryPage(category) });
  }

  // ---- rate limits (stored rows only): per IP and per company email domain
  if (ipHash) {
    const [{ count: h }, { count: d }] = await Promise.all([
      db().from("tool_submissions").select("id", { count: "exact", head: true }).eq("client_ip_hash", ipHash).gte("created_at", since(3600000)),
      db().from("tool_submissions").select("id", { count: "exact", head: true }).eq("client_ip_hash", ipHash).gte("created_at", since(86400000)),
    ]);
    if ((h || 0) >= IP_PER_HOUR || (d || 0) >= IP_PER_DAY) return fail(429, "Too many submissions from this address. Try again later, or email several tools in one message to rbreen@ynteractive.com.");
  }
  // Dec 23 2026: relay inboxes (agentmail.to, mail.grokbot.com, relayme.ai...) are shared by many makers' agents, like
  // freemail: no per-email-domain limit there (the same-website dedupe above and the per-address limit still apply).
  if (!FREE.includes(emailDomain) && !isSharedMailHost(emailDomain)) {
    const { count } = await db().from("tool_submissions").select("id", { count: "exact", head: true }).ilike("email", "%@" + emailDomain).gte("created_at", since(86400000));
    if ((count || 0) >= DOMAIN_PER_DAY) return fail(429, "Too many submissions from " + emailDomain + " today. Try again tomorrow, or email several tools in one message to rbreen@ynteractive.com.");
  }
  {
    const { count } = await db().from("tool_submissions").select("id", { count: "exact", head: true }).ilike("email", email).gte("created_at", since(3600000));
    if ((count || 0) >= 3) return fail(429, "Three submissions an hour per email address. Try again later, or email several tools in one message to rbreen@ynteractive.com.");
  }

  const heardForm = str(body.heard_from, 40);
  const via = str(body.via ?? body.submitted_via, 100).replace(/[\r\n\t<>]/g, " ") || null;
  const page = str(body.from_page, 120);
  // Source (Dec 23 2026): the caller's own referrer / utm_* fields first; when it gave none, the request's Referer header.
  // A Referer on our own site (the no-JS form posting from /for-makers) is not an outside source, but its query string
  // still carries the landing URL's utm_* tags, so those are kept. Never a reason to reject.
  const refHdr = str(req.headers.get("referer"), 1000);
  let refUrl: URL | null = null;
  try { refUrl = refHdr ? new URL(refHdr) : null; } catch { refUrl = null; }
  const ownRef = !!refUrl && OWN.some((o) => refUrl!.hostname === o || refUrl!.hostname.endsWith("." + o));
  const clean = (v: unknown, n: number) => str(v, 1000).replace(/[\r\n\t<>]/g, " ").split(/[?#]/)[0].slice(0, n) || null;
  const referrer = clean(body.referrer ?? body.referer, 300) || (refUrl && !ownRef ? clean(refUrl.origin + refUrl.pathname, 300) : null);
  const utm = (k: string) => str(body[k] ?? refUrl?.searchParams.get(k) ?? (k === "utm_source" ? refUrl?.searchParams.get("src") : ""), 100).replace(/[\r\n\t<>]/g, " ") || null;
  const landing_path = clean(body.landing_path, 200) || (refUrl && ownRef ? clean(refUrl.pathname, 200) : null);
  const row = {
    tool_name, website_url: url, contact_name, email, phone, category, description, use_case,
    from_page: form ? ((/^\/[\w\/-]*$/.test(page) ? page : "/for-makers") + " (html post)") : (opts.fromPage || "api"),
    source: form ? "html-form" : "api", via,
    heard_from: form ? (HEARD.includes(heardForm) ? heardForm : "api") : "api",
    heard_detail: form ? (str(body.heard_detail, 200) || null) : (str(body.source ?? body.heard_detail, 200) || null),
    user_agent: ua, client_ip_hash: ipHash,
    referrer, landing_path, utm_source: utm("utm_source"), utm_medium: utm("utm_medium"), utm_campaign: utm("utm_campaign"), utm_content: utm("utm_content"),
  };
  if (dry) return out({ ok: true, dry_run: true, status: "valid", message: "Valid. Nothing was stored and no email was sent. Send the same request without dry_run to submit.", would_store: { ...row, client_ip_hash: undefined } });

  let { data: ins, error } = await db().from("tool_submissions").insert(row).select("id").single();
  if (error && !/too many/i.test(error.message)) {
    console.error("insert with source fields", error.message);
    const { referrer: _r, landing_path: _l, utm_source: _a, utm_medium: _b, utm_campaign: _c, utm_content: _d, ...bare } = row;
    ({ data: ins, error } = await db().from("tool_submissions").insert(bare).select("id").single());
  }
  if (error) {
    if (/too many/i.test(error.message)) return fail(429, "Too many submissions right now. Try again later, or email rbreen@ynteractive.com.");
    console.error("insert", error.message);
    return fail(400, "Could not store this submission: " + error.message.slice(0, 200));
  }
  return okDone({
    status: "received", submission_id: ins?.id ?? null,
    message: "Thanks, we have " + tool_name + ". We review every submission and reply to " + email + " by email, usually within a day or two. A free directory listing follows when it fits (after the maker replies to our email), and a free hands-on lesson when it suits our learners.",
    review: NEXT_STEPS,
    expected_listing_page: categoryPage(category),
    check_status: "MCP tool check_status on " + MCP_URL + " with website_url and email",
    next: SITE + "/content/ai-tools",
  });
}
