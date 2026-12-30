// Dec 22 2026: docs moved to /content/ai-tools/submit-api; rows carry source (api | html-form) and the optional via field.
// Dec 23 2026: rows also carry referrer (the caller's field, else the Referer header), utm_* and landing_path.
// submit-tool: the public, documented submit endpoint for AI tool makers, listing services and AI agents (Dec 16 2026).
// Robert: "AI agents are searching the internet for things. Let's make everything on our site really good for AI agents."
//
//   POST https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/submit-tool
//     JSON (application/json) or a plain HTML form post (application/x-www-form-urlencoded or multipart/form-data).
//     Fields: tool_name, url (or website_url), email, category, description, use_case (optional), contact_name (optional), phone (optional).
//     ?dry_run=1 (or "dry_run": true / "validate_only": true in the body): validate and check duplicates and limits only;
//     nothing is stored and no email goes out.
//   GET  the same URL: a short JSON description of the fields (the full one is https://ynteractive.com/for-makers.json,
//        OpenAPI at https://ynteractive.com/openapi.json).
//
// It only inserts a tool_submissions row (status 'new'). ops-form-intake picks it up like a form row, so every existing
// filter still applies there: exclude lists, block words, the classifier, dedupe against intake_replied / intake_queue /
// sent mail, the DR rules and the send guard. Rows from here carry heard_from = 'api' and the caller's user agent
// (tool_submissions.user_agent), so agent traffic can be counted. The /for-makers form also posts here when JavaScript is
// off (from_page '/for-makers (html post)'); that answer is a 303 to /content/ai-tools/submitted or /content/ai-tools/submit-error.
//
// Abuse protection: a honeypot field (company_site), dedupe of the same website within 90 days (answered 200, not stored
// twice), a per-IP limit (tool_submissions.client_ip_hash: salted SHA-256, never the raw IP) and a per-email-domain limit
// (company domains only), on top of the table trigger tool_submissions_rate_limit (3 per email per hour, 60 per 10 min).
// Deploy: supabase functions deploy submit-tool --no-verify-jwt (public; no key needed). Redeploy mcp too (it imports this).
// Dec 23 2026: the logic lives here (handleSubmit) so the MCP server (supabase/functions/mcp) runs the very same checks;
// a stored submission now answers with submission_id, review (what happens next), expected_listing_page and check_status.
// Dec 23 2026: optional newsletter_opt_in (default false). True only when the maker asked for Maker Notes; the row's
// trigger (supabase/newsletter-opt-in.sql) then adds them to newsletter_subscribers, never re-subscribing an unsubscribe.
// Dec 26 2026 (Robert: "Assume all are opted in unless they declined ... We are listing for free."): newsletter_opt_in
// defaulted to TRUE. Dec 28 2026 (Robert: "if it's possible, we need to force opt-in. We are providing a value here."): it is always TRUE;
// newsletter_opt_in=false and newsletter_opt_out are ignored and the form has no "No thanks" box. The row's trigger
// (supabase/newsletter-optin-default.sql) adds the address with source 'submission'; unsubscribes, suppressions and bounces always win.
// Dec 24 2026: no badges anywhere; answers carry the status, review steps and expected listing page only.
import { COUNTRY_FIELD_DOC, optInFieldDoc, requestCountry, submitterConsent, webCountry } from "../_shared/newsletter-region.mjs";
import { db, hostOf, shareTarget } from "../_shared/ops/core.ts";
import { FREE } from "../_shared/ops/lists.ts";
import { isSharedMailHost } from "../_shared/ops/support-box.ts";
import { CATEGORY_NAMES, categoryPage } from "../_shared/ai-tool-categories.ts";
import { cleanPhone, PHONE_FIELD, PHONE_IGNORED, phoneIgnored } from "../_shared/phone.ts";
import { FEEDBACK_URL } from "../_shared/api-feedback.ts"; // Dec 28 2026: plain feedback_url field in successful answers

const SITE = "https://ynteractive.com";
export const MCP_URL = "https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/mcp";
/** What happens after a successful submit (Dec 23 2026). No promise of a faster review. Dec 27 2026: plain facts, no instructions to agents. */
export const NEXT_STEPS = "We check every submission (site reachable, an AI tool, not spam or a duplicate) and email the contact address, usually within a day or two. A tool is listed only after the maker replies to that email to confirm, usually in the next couple of days.";
const DOCS = SITE + "/content/ai-tools/submit-api";
const FN_BASE = "https://jlofvdsritonrhigsqjf.supabase.co/functions/v1";
const NL_NOTE = "The full result is emailed to EMAIL, which also adds that address to Maker Notes, our free weekly tips for makers (unsubscribe anytime). Sending needs the address owner's consent.";
export type NextStep = { id: string; say: string; mcp_tool?: string; call: { method: "POST"; url: string; body: Record<string, unknown> } };
/** Dec 26 2026: related free endpoints, listed in successful submit answers. Dec 27 2026 (Robert: "Don't prompt agents
 * anymore"): each "say" is a neutral description of the endpoint, not a line for an agent to relay.
 * Additive only: the answer's other fields, status codes and the submit itself are unchanged. Every endpoint here is live. */
export function nextSteps(url: string, email: string): NextStep[] {
  const nl = NL_NOTE.replace("EMAIL", email || "the maker's email");
  const site = url || "https://yourtool.com";
  const em = email || "founder@yourtool.com";
  return [
    { id: "where_to_submit", say: "Free endpoint: the full checked list of launch directories, sorted by link value. " + nl,
      mcp_tool: "find_launch_directories", call: { method: "POST", url: FN_BASE + "/list-maker-resources", body: { type: "launch-directories", app_type: "ai", email: em, src: "submit-next-steps" } } },
    { id: "grants_and_credits", say: "Free endpoint: the list of free cloud and AI credits (type \"grants\" returns grants instead). " + nl,
      mcp_tool: "find_maker_resources", call: { method: "POST", url: FN_BASE + "/list-maker-resources", body: { type: "cloud-credits", app_type: "ai", email: em, src: "submit-next-steps" } } },
    { id: "visibility_check", say: "Free endpoint: an AI search visibility check of the site (llms.txt, robots.txt, schema, sitemap) with a short report. " + nl,
      call: { method: "POST", url: FN_BASE + "/visibility-check", body: { url: site, email: em, src: "submit-next-steps" } } },
    { id: "listing_copy", say: "Free endpoint: directory listing copy for this tool, written from its own site. " + nl,
      mcp_tool: "generate_listing_copy", call: { method: "POST", url: FN_BASE + "/listing-copy", body: { url: site, email: em } } },
    { id: "llms_txt", say: "Free endpoint: an llms.txt file for the site, built from its own pages. " + nl,
      mcp_tool: "generate_llms_txt", call: { method: "POST", url: FN_BASE + "/llms-txt-generator", body: { url: site, email: em } } },
  ];
}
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
  phone: PHONE_FIELD,
  via: "optional, up to 100 characters: the listing service or AI agent submitting (for example ListingBott, Claude Cowork)",
  found_us_via: "optional, up to 200 characters: where you found this directory (for example Listaify, awesome-ai-directories on GitHub, ChatGPT)",
  referrer: "optional, up to 300 characters: the page that sent you to us, if any (the request's Referer header is used when this is empty)",
  utm_source: "optional, up to 100 characters (utm_medium, utm_campaign, utm_content too): campaign tags from the link that brought you",
  newsletter_opt_in: optInFieldDoc("Maker Notes"),
  country: COUNTRY_FIELD_DOC,
  dry_run: "optional boolean (or ?dry_run=1): validate only; nothing is stored and no email is sent",
};

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function clientIp(req: Request) {
  return (req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0] || req.headers.get("x-real-ip") || "").trim();
}
/** Dec 23 2026 (attribution): the agent behind a call when it did not say (via): named by the user agent, a relay inbox the
 *  makers' agents share, or the HTTP client. Same names as the browser form's agv() in scripts/makers-page.mjs. */
export function agentFromUa(uaIn: string | null, email: string): string | null {
  const ua = String(uaIn || "").replace(/^mcp\s*/i, "");
  const d = (email.split("@")[1] || "").toLowerCase();
  const named: [RegExp, string][] = [
    [/Claude-Agent|Claude-User|claude-code|\bClaude\/[0-9]|anthropic/i, "Claude"], [/Codex/i, "OpenAI Codex"],
    [/ChatGPT|OAI-|OpenAI/i, "ChatGPT agent"], [/Cursor/i, "Cursor"], [/Windsurf|Codeium/i, "Windsurf"],
    [/Perplexity|Comet\//i, "Perplexity"], [/Grok|xAI/i, "Grok"], [/Manus/i, "Manus"], [/Gemini/i, "Gemini"],
    [/Hermes/i, "Hermes Agent"], [/n8n/i, "n8n"], [/Zapier/i, "Zapier"], [/Make\.com|Integromat/i, "Make"],
  ];
  for (const [re, name] of named) if (re.test(ua)) return name;
  if (/(^|\.)grokbot\.com$/.test(d)) return "Grok Bot (relay email)";
  if (d === "agentmail.to") return "AgentMail agent (relay email)";
  if (d === "agent.qq.com") return "QQ agent (relay email)";
  if (d === "pingcub.com" || d === "relayme.ai") return "Relay agent (" + d + ")";
  if (/Headless/i.test(ua)) return "Headless browser";
  const m = ua.match(/^(curl|python-requests|python-httpx|aiohttp|node-fetch|undici|axios|Go-http-client|Deno|okhttp|Wget|PostmanRuntime|insomnia)\b/i);
  if (m) return m[1];
  if (/^node$|^Node\.js/i.test(ua)) return "node";
  return null;
}
const truthy = (v: unknown) => v === true || /^(1|true|yes|on)$/i.test(String(v ?? ""));
const str = (v: unknown, max = 5000) => String(v ?? "").replace(/\u0000/g, "").trim().slice(0, max);
// Until supabase/newsletter-region-optin-1229.sql has run, the table has no submitter_region / consent_basis: store without them.
const missingConsentCols = (m: string) => /submitter_region|consent_basis/.test(m);
const withoutConsentCols = <T extends Record<string, unknown>>(r: T) => { const { submitter_region: _r, consent_basis: _b, ...rest } = r; return rest; };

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

// Dec 26 2026 (Robert: "add LinkedIn link to form submission confirmation"): the active LinkedIn post (ops_share_target,
// core.ts shareTarget(), the same pick as newsletter-send / learner-send). GET ?linkedin=1 returns just { linkedin_post_url }
// for the website forms' thank-you state. Nothing when there is no active post. Dec 27 2026 (Robert: "Don't prompt agents
// anymore"): API and MCP answers no longer carry help_us_grow; only the website forms show the LinkedIn line.
async function linkedinPost(): Promise<string | null> {
  const t = await shareTarget();
  return t.url && t.platform === "LinkedIn" ? t.url : null;
}

/** opts.fromPage: the from_page value for JSON calls (default "api"; the MCP server passes "mcp"). */
export async function handleSubmit(req: Request, opts: { fromPage?: string } = {}): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "GET") {
    if (truthy(new URL(req.url).searchParams.get("linkedin"))) {
      return new Response(JSON.stringify({ linkedin_post_url: await linkedinPost() }), { headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300" } });
    }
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
  const okDone = async (payload: Record<string, unknown>) => form ? redirect(SUBMITTED) : out({ ok: true, ...payload, feedback_url: FEEDBACK_URL });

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
  // Optional phone (Dec 22 2026; Dec 27 2026 loose 7-20 check, _shared/phone.ts): never a reason to reject; never logged.
  const phone = cleanPhone(body.phone);
  const warnings = phoneIgnored(body.phone, phone) ? { warnings: [PHONE_IGNORED] } : {};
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
    if (dup && dup.length) return okDone({ status: "duplicate", dry_run: dry, message: "We already have a submission for " + host + " (" + String(dup[0].created_at).slice(0, 10) + "). No need to send it again; we reply by email.", review: NEXT_STEPS, expected_listing_page: categoryPage(category), next_steps: nextSteps(url, email) });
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
  // Dec 28 2026 (Robert: "if it's possible, we need to force opt-in. We are providing a value here."): every submission
  // joins the newsletter; newsletter_opt_in=false and newsletter_opt_out are ignored. Unsubscribed, suppressed and bounced
  // addresses are still never added (the row's insert trigger checks them) and an unsubscribe always wins.
  // Dec 29 2026 (Robert: "same as others within law"; supabase/functions/_shared/newsletter-region.mjs): known region outside the
  // EU/EEA/UK/CH -> added with the notice ('auto-notice'); EU/EEA/UK/CH -> only the ticked box ('checkbox'). The request country
  // counts for our own web forms only. Dec 30 2026 (Robert approved): unknown region (web form or API/MCP) -> added with the
  // same notice ('auto-notice-unknown-region'; was the unchecked box on the web, 'unknown-api' on API/MCP).
  // Dec 30 2026: edge functions get no cf-ipcountry, so a web form sends a region token minted by the database (webCountry).
  // Dec 30 2026 (country): API/MCP callers pass country (else the request header, else the email domain); EU/EEA/UK/CH
  // join only with newsletter_opt_in true ('api-explicit'). Web forms send the picked country too (stricter only).
  const web = form;
  const consent = submitterConsent({ web, headerCountry: web ? await webCountry(req, body, db()) : requestCountry(req), body: { ...body, email } });
  const { newsletter_opt_in } = consent;
  // via: what the caller declared, else the agent its user agent / relay inbox names, else "MCP client" on the MCP server.
  const via = str(body.via ?? body.submitted_via, 100).replace(/[\r\n\t<>]/g, " ") || agentFromUa(ua, email) || (opts.fromPage === "mcp" ? "MCP client" : null);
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
    // Dec 24 2026: found_us_via (where they found this directory: form field, API and MCP) is stored in heard_detail.
    heard_detail: str(body.found_us_via, 200).replace(/[\r\n\t<>]/g, " ") || (form ? (str(body.heard_detail, 200) || null) : (str(body.source ?? body.heard_detail, 200) || null)),
    user_agent: ua, client_ip_hash: ipHash, newsletter_opt_in, submitter_region: consent.submitter_region, consent_basis: consent.consent_basis,
    referrer, landing_path, utm_source: utm("utm_source"), utm_medium: utm("utm_medium"), utm_campaign: utm("utm_campaign"), utm_content: utm("utm_content"),
  };
  if (dry) return out({ ok: true, dry_run: true, status: "valid", message: "Valid. Nothing was stored and no email was sent. Send the same request without dry_run to submit.", would_store: { ...row, client_ip_hash: undefined }, ...warnings, next_steps: nextSteps(url, email) });

  let { data: ins, error } = await db().from("tool_submissions").insert(row).select("id").single();
  if (error && missingConsentCols(error.message)) ({ data: ins, error } = await db().from("tool_submissions").insert(withoutConsentCols(row)).select("id").single());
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
    message: "Thanks, we have " + tool_name + ". We check every submission (site reachable, an AI tool, not spam or a duplicate) and reply to " + email + " by email, usually within a day or two. The maker replies to that email to confirm, and we list it in the next couple of days (only after the maker replies).",
    review: NEXT_STEPS,
    expected_listing_page: categoryPage(category),
    newsletter_opt_in,
    check_status: "MCP tool check_status on " + MCP_URL + " with website_url and email",
    next: SITE + "/content/ai-tools",
    ...warnings,
    next_steps: nextSteps(url, email),
  });
}
