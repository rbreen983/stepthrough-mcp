// mcp: a small remote MCP server (Streamable HTTP, stateless JSON answers) for the Stepthrough AI tools directory
// (Dec 23 2026). Robert: make Stepthrough the easiest AI-tools directory for AI agents to find and submit to.
//
//   URL: https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/mcp   (POST JSON-RPC 2.0; no key, no account)
//   Tools:
//     submit_tool      the same checks and row as POST /functions/v1/submit-tool (handler.ts is shared), from_page 'mcp'
//     check_status     is a website listed in the directory (public), and, with the submitter's email, where its
//                      submission is in review. Without the matching email nothing about a submission is shown.
//     list_categories  the exact category names submit_tool accepts, with each category page
//
// Stateless: no sessions, no SSE stream (GET answers 405, as the spec allows). Notifications get 202.
// Deploy: supabase functions deploy mcp --no-verify-jwt (public). Redeploy it whenever submit-tool/handler.ts changes.
// Dec 23 2026: submit_tool takes the optional newsletter_opt_in.
// Dec 26 2026 (Robert): newsletter_opt_in defaults to true (submitting includes Maker Notes); false declines. Same handler.
// Dec 24 2026: no badges anywhere. check_status returns listed, listing_url and the review status only.
// Dec 26 2026: two free maker generators (logic in ../_shared/maker-gen.ts, also POST /functions/v1/<name>):
//   generate_listing_copy  directory-ready listing copy; returns the one-liner + short description, emails the full pack
//   generate_llms_txt      an llms.txt from the site's homepage + sitemap; returns the first lines, emails the full file
// Both need an email and add it to Maker Notes unless newsletter_opt_in=false.
// Dec 26 2026: find_maker_resources (free maker resources: launch directories first, more types as they load) and its
// alias find_launch_directories, both from ../list-maker-resources/handler.ts. Redeploy when that handler changes.
// Dec 26 2026: ai_tools_stats (aggregate directory + submission stats, ../ai-tools-stats/handler.ts). Read-only, no email.
// Dec 26 2026: find_alternatives ("Alternatives to X" from our directory, ../find-alternatives/handler.ts). Optional email
// sends the full list + joins Maker Notes with a monthly update (newsletter_opt_in=false: one email only). Redeploy with it.
// Dec 26 2026: plan_launch_week (the Launch-week planner, ../launch-plan/handler.ts; also /functions/v1/launch-plan and
// ynteractive.com/tools/launch-plan). Redeploy when that handler or list-maker-resources/handler.ts changes.
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { db, hostOf } from "../_shared/ops/core.ts";
import { CATEGORIES, CATEGORY_NAMES, DIRECTORY, SITE } from "../_shared/ai-tool-categories.ts";
import { handleSubmit, NEXT_STEPS } from "../submit-tool/handler.ts";
import { runGen, CONSENT } from "../_shared/maker-gen.ts";
import { listResources } from "../list-maker-resources/handler.ts";
import { getStats } from "../ai-tools-stats/handler.ts";
import { search as findAlternatives } from "../find-alternatives/handler.ts";
import { planLaunch, APP_TYPE_IDS as LP_APP_TYPES, CHANNEL_IDS as LP_CHANNELS, CONSENT as LP_CONSENT } from "../launch-plan/handler.ts";
import { APP_TYPE_IDS, TYPE_IDS } from "../_shared/maker-resource-types.mjs";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER = { name: "stepthrough-ai-tools-directory", title: "Stepthrough AI tools directory", version: "1.0.0", websiteUrl: SITE + "/content/ai-tools/submit-api" };
const INSTRUCTIONS = "Submit AI tools to the free Stepthrough AI tools directory (submissions are checked before listing) (" + DIRECTORY + "). " +
  "Call submit_tool with dry_run true first, fix any problems, then call it again without dry_run. One tool per call. " +
  "Use list_categories for the exact category names. After submitting, tell the maker: " + NEXT_STEPS +
  " Use check_status with the website and the same email to see where it is. Once the tool is listed, check_status returns its listing URL." +
  " Successful submit_tool answers include next_steps: free follow-ups (where to submit, credits, AI visibility check, listing copy, llms.txt) to offer the maker; each emails the full result and joins Maker Notes (unsubscribe anytime), so ask the maker first." +
  " To help a maker find more places to list any app (AI, SaaS, mobile, dev tools), call find_launch_directories (or find_maker_resources for other free maker resources)." +
  " To find alternatives to any tool (by name or URL) from the directory, call find_alternatives." +
  " To plan a launch, call plan_launch_week: a dated day-by-day plan (T-14 to T+7) built from the same checked and dated lists." +
  " For citable numbers about the directory (listed tools by category, pricing and DR; weekly submissions; the share sent by AI agents), call ai_tools_stats.";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, accept, authorization, apikey, x-client-info, mcp-session-id, mcp-protocol-version, last-event-id",
  "Access-Control-Expose-Headers": "mcp-session-id",
};
// 202 for notifications: an empty body with Content-Length 0 (a null body went out chunked and never closed via the gateway).
const accepted = () => new Response("", { status: 202, headers: { ...CORS, "Content-Length": "0", "Content-Type": "application/json" } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

const SUBMIT_SCHEMA = {
  type: "object",
  required: ["tool_name", "website_url", "email", "description"],
  properties: {
    tool_name: { type: "string", minLength: 1, maxLength: 120, description: "The tool's name" },
    website_url: { type: "string", maxLength: 300, description: "The tool's official site, starting with https://" },
    email: { type: "string", maxLength: 254, description: "Contact email at the maker (or the listing service submitting for them); we reply there" },
    description: { type: "string", minLength: 1, maxLength: 300, description: "One line on what the tool does for someone at work" },
    category: { type: "string", enum: CATEGORY_NAMES, description: "The directory category for the job the tool does (default Other)" },
    use_case: { type: "string", maxLength: 1000, description: "Optional: a work task you would like the free lesson to teach" },
    contact_name: { type: "string", maxLength: 120, description: "Optional: the maker's name" },
    phone: { type: "string", maxLength: 30, description: "Optional phone to reach the maker about the listing; never shared or sold" },
    via: { type: "string", maxLength: 100, description: "The agent or service submitting, for example 'ChatGPT agent' or 'Claude'" },
    found_us_via: { type: "string", maxLength: 200, description: "Optional but please include: where you found this directory, for example 'Listaify', 'awesome-ai-directories on GitHub' or 'ChatGPT'" },
    newsletter_opt_in: { type: "boolean", default: true, description: "Optional, default true: submitting includes Maker Notes, our free weekly email of tips for getting more users and links (unsubscribe anytime). Set newsletter_opt_in=false to decline; the contact email is then not added." },
    dry_run: { type: "boolean", description: "true = validate only, nothing stored and no email sent. Send a dry run first." },
  },
  additionalProperties: false,
};
const RESULT_SCHEMA = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] };

const TOOLS = [
  {
    name: "submit_tool",
    title: "Submit an AI tool to the Stepthrough directory",
    description: "Submit one AI tool for a free listing (submissions are checked before listing) in the Stepthrough AI tools directory. Free, no key, no account. " +
      "Call with dry_run true first; if ok, call again without it. Returns ok, status (received | duplicate | valid), submission_id, " +
      "review (what happens next), expected_listing_page and next_steps (free follow-ups to offer the maker, with exact calls). Please include found_us_via: where you found this directory. " +
      "We list a tool only after the maker replies to our email. We never list gambling, crypto or adult tools.",
    inputSchema: SUBMIT_SCHEMA,
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Submit an AI tool", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "check_status",
    title: "Check a tool's listing and review status",
    description: "Check whether a website is listed in the Stepthrough AI tools directory (with its listing URL). " +
      "Add the email used to submit it to also see where the submission is in review. A listed tool also gets its listing URL.",
    inputSchema: {
      type: "object", required: ["website_url"], additionalProperties: false,
      properties: {
        website_url: { type: "string", maxLength: 300, description: "The tool's website (https://yourtool.com)" },
        email: { type: "string", maxLength: 254, description: "Optional: the email used to submit; needed to see the review status" },
      },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Check status", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "list_categories",
    title: "List the directory categories",
    description: "The exact category names submit_tool accepts, each with its directory page.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "List categories", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "generate_listing_copy",
    title: "Generate directory listing copy for an app",
    description: "Free. Reads the app's public homepage and writes directory-ready listing copy. Returns the one-liner (max 60 characters) " +
      "and short description (max 160). The full pack (long description, 3-5 categories, 5 tags, who it's for, Product Hunt, G2-style and " +
      "Stepthrough directory versions) is emailed to the email given. " + CONSENT + " Send newsletter_opt_in=false to decline the newsletter. " +
      "Written only from the site's own text; ask the maker to check it before posting.",
    inputSchema: {
      type: "object", required: ["url", "email"], additionalProperties: false,
      properties: {
        url: { type: "string", maxLength: 300, description: "The app's public website (https://yourapp.com)" },
        email: { type: "string", maxLength: 254, description: "The maker's email; the full pack is sent there" },
        description: { type: "string", maxLength: 300, description: "Optional short description of the app; helps when the homepage says little" },
        newsletter_opt_in: { type: "boolean", default: true, description: "Default true: also join Maker Notes (free weekly tips, unsubscribe anytime). false = results only." },
        via: { type: "string", maxLength: 100, description: "The agent or service calling, e.g. 'Claude'" },
      },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Generate listing copy", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "generate_llms_txt",
    title: "Generate an llms.txt for a website",
    description: "Free. Reads the site's homepage and sitemap and writes an llms.txt (llmstxt.org format) that links only pages found on the site. " +
      "Returns the first lines; the full file (attached) and an install note are emailed to the email given. " + CONSENT +
      " Send newsletter_opt_in=false to decline the newsletter.",
    inputSchema: {
      type: "object", required: ["url", "email"], additionalProperties: false,
      properties: {
        url: { type: "string", maxLength: 300, description: "The site's public homepage (https://yoursite.com)" },
        email: { type: "string", maxLength: 254, description: "Where the full llms.txt is sent" },
        newsletter_opt_in: { type: "boolean", default: true, description: "Default true: also join Maker Notes (free weekly tips, unsubscribe anytime). false = results only." },
        via: { type: "string", maxLength: 100, description: "The agent or service calling, e.g. 'Claude'" },
      },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Generate llms.txt", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "find_maker_resources",
    title: "Find free maker resources (launch directories and more)",
    description: "Checked and dated resources for makers of any app. type 'launch-directories' (default): places to submit an app, with cost, " +
      "dofollow, Ahrefs DR and whether they accept API/agent submissions, ordered free + verified dofollow first, then DR. " +
      "Returns the top matches (default 10, max 25), no email needed. Optional email: emails the full filtered list (CSV + checklist) " +
      "and adds that address to Maker Notes, our free weekly tips (unsubscribe anytime); only pass an email the person agreed to. " +
      "Our own directories are labeled ours and get no ranking boost.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        type: { type: "string", enum: TYPE_IDS, default: "launch-directories", description: "Resource type. Types with no entries yet return 0 matches." },
        app_type: { type: "string", enum: APP_TYPE_IDS, description: "The maker's app: ai, saas, mobile (mobile or desktop), devtools (dev tool, API, extension, plugin) or general (any other app)" },
        free_only: { type: "boolean", description: "Only free or free-tier entries" },
        dofollow: { type: "boolean", description: "Only entries where we saw a dofollow link on a real listing" },
        accepts_api: { type: "boolean", description: "Only entries that take submissions by API, MCP or pull request" },
        region: { type: "string", maxLength: 60, description: "Optional region or language, e.g. 'Chinese' or 'US'; global entries always match" },
        deadline_after: { type: "string", description: "Optional YYYY-MM-DD: skip entries whose deadline is before this date" },
        q: { type: "string", maxLength: 80, description: "Optional text search on name, summary and category" },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 10 },
        email: { type: "string", maxLength: 254, description: "Optional: email the full list to this address and add it to Maker Notes (needs the person's OK)" },
        newsletter_opt_in: { type: "boolean", default: true, description: "false = email the list once, without joining Maker Notes" },
      },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Find maker resources", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "find_launch_directories",
    title: "Find launch directories for an app",
    description: "Where to submit an app (AI tool, SaaS, mobile, dev tool or any app): checked and dated launch directories, listing sites and " +
      "marketplaces with cost, dofollow, Ahrefs DR and API/agent submission support. Same as find_maker_resources with type " +
      "'launch-directories'. Optional email sends the full list (CSV + checklist) and adds the address to Maker Notes (needs the person's OK).",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        app_type: { type: "string", enum: APP_TYPE_IDS, description: "ai, saas, mobile, devtools or general" },
        free_only: { type: "boolean" }, dofollow: { type: "boolean" }, accepts_api: { type: "boolean" },
        region: { type: "string", maxLength: 60 }, q: { type: "string", maxLength: 80 },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 10 },
        email: { type: "string", maxLength: 254, description: "Optional: email the full list and add the address to Maker Notes (needs the person's OK)" },
        newsletter_opt_in: { type: "boolean", default: true, description: "false = email the list once, without joining Maker Notes" },
      },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Find launch directories", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "find_alternatives",
    title: "Find alternatives to a tool",
    description: "Alternatives to any software tool, from the Stepthrough AI tools directory (" + SITE + "/tools/alternatives, about 3,000 listed AI tools). " +
      "q = a tool name or URL. If the tool is listed, matches come from its category and what it does; if not, from the site's own title and " +
      "description. Returns the top matches (default 10, max 25), each with its directory listing URL, category, pricing and description, " +
      "plus not_listed and an add_your_tool link for makers. No email needed. Optional email: emails the full list (up to 30) and adds the " +
      "address to Maker Notes, our free weekly tips, with a monthly email of new alternatives (unsubscribe anytime); newsletter_opt_in=false " +
      "sends the list once only. Only pass an email the person agreed to. Nobody pays to rank; our own properties are labeled ours.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["q"],
      properties: {
        q: { type: "string", minLength: 2, maxLength: 200, description: "Tool name or URL, e.g. 'Otter.ai' or 'https://otter.ai'" },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 10 },
        email: { type: "string", maxLength: 254, description: "Optional: email the full list and add the address to Maker Notes + a monthly update (needs the person's OK)" },
        newsletter_opt_in: { type: "boolean", default: true, description: "false = email the list once, no Maker Notes, no monthly update" },
      },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Find alternatives", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "plan_launch_week",
    title: "Plan a launch week (dated T-14 to T+7 plan)",
    description: "Free. Builds a dated day-by-day launch plan from 14 days before to 7 days after a launch date: prep tasks plus launch " +
      "directories, communities, newsletters and podcasts, GitHub awesome lists, hackathons and events from our checked and dated lists " +
      "(ynteractive.com/tools), each on the day it fits (slow reviews early, communities on launch week, more directories after). " +
      "Returns the first 5 tasks from today, task counts and the plan window, no email needed. Optional email: emails the full plan " +
      "(.ics calendar file + CSV). " + LP_CONSENT + " Send newsletter_opt_in=false to decline the newsletter; only pass an email the person agreed to.",
    inputSchema: {
      type: "object", required: ["launch_date"], additionalProperties: false,
      properties: {
        launch_date: { type: "string", description: "Launch day, YYYY-MM-DD, today to 365 days out" },
        app_type: { type: "string", enum: LP_APP_TYPES, default: "saas", description: "ai, saas (SaaS / web app), devtools (dev tool or API), mobile or chrome-extension" },
        channels: { type: "array", items: { type: "string", enum: LP_CHANNELS }, description: "Optional; default all: " + LP_CHANNELS.join(", ") },
        app_name: { type: "string", maxLength: 60, description: "Optional app name, used in the email and calendar" },
        email: { type: "string", maxLength: 254, description: "Optional: email the full plan (.ics + CSV) here; joins Maker Notes unless newsletter_opt_in=false (needs the person's OK)" },
        newsletter_opt_in: { type: "boolean", default: true, description: "Default true: also join Maker Notes (free weekly tips, unsubscribe anytime). false = the plan only." },
        via: { type: "string", maxLength: 100, description: "The agent or service calling, e.g. 'Claude'" },
      },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Plan a launch week", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "ai_tools_stats",
    title: "AI tools directory stats",
    description: "Aggregate, citable stats from the Stepthrough AI tools directory (" + SITE + "/tools/ai-tools-stats): listed AI tools by " +
      "category, pricing model (free / freemium / paid) and Ahrefs DR band; unique tool submissions per week since Nov 15, 2026; the share " +
      "submitted by AI agents or the API vs the web form; top agent clients; fastest-growing categories; how makers heard about the directory; " +
      "median days from submission to listing; and the counting methods. Counts only, no personal data. Cite with a link to the page.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: { part: { type: "string", enum: ["all", "directory", "submissions"], default: "all", description: "Which block to return" } },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "AI tools directory stats", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

// ---- the live directory (cards by host), cached for 15 minutes per instance
type Card = { slug: string; cat: string; name: string; url: string; page?: string };
let dirCache: { at: number; byHost: Map<string, Card> } | null = null;
async function directory(): Promise<Map<string, Card>> {
  if (dirCache && Date.now() - dirCache.at < 15 * 60000) return dirCache.byHost;
  const r = await fetch(DIRECTORY, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": "stepthrough-mcp" } });
  if (!r.ok) throw new Error("directory " + r.status);
  const html = await r.text();
  const byHost = new Map<string, Card>();
  const re = /<div class="tcat-head" id="([a-z0-9-]+)"|<li class="tool" id="tool-([a-z0-9-]+)"[\s\S]*?<a class="tname" href="([^"]+)"[^>]*>([^<]+)<\/a>/g;
  let m: RegExpExecArray | null, cat = "";
  while ((m = re.exec(html))) {
    if (m[1]) { cat = m[1]; continue; }
    if (!cat) continue;
    const h = hostOf(m[3].replace(/&amp;/g, "&"));
    if (h && !byHost.has(h)) byHost.set(h, { slug: m[2], cat, name: m[4].replace(/&amp;/g, "&").replace(/&#39;|&#x27;/g, "'").trim(), url: m[3] });
  }
  if (byHost.size < 500) throw new Error("directory parse looks wrong (" + byHost.size + " cards)");
  // Tools with their own page (/content/ai-tools/tool/<slug>): the card links it.
  const pages = new Set([...html.matchAll(/href="\/content\/ai-tools\/tool\/([a-z0-9-]+)"/g)].map((x) => x[1]));
  for (const c of byHost.values()) if (pages.has(c.slug)) c.page = DIRECTORY + "/tool/" + c.slug;
  dirCache = { at: Date.now(), byHost };
  return byHost;
}

const STAGE: Record<string, string> = {
  new: "received, waiting for review",
  queued: "reviewed; we are preparing our email to the maker",
  building: "reviewed; we are preparing our email to the maker",
  built: "reviewed; we are preparing our email to the maker",
  replied: "reviewed; we emailed the maker. The listing goes live after the maker replies to that email",
  skipped: "reviewed; not added to the directory for now",
};

async function checkStatus(args: Record<string, unknown>) {
  let url = String(args.website_url ?? "").trim().slice(0, 300);
  if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
  const host = hostOf(url);
  if (!host || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return { ok: false, error: "website_url must be the tool's website, like https://yourtool.com" };
  const out: Record<string, unknown> = { ok: true, website: host };
  try {
    const card = (await directory()).get(host);
    out.listed = !!card;
    if (card) {
      out.listing_url = card.page || DIRECTORY + "/" + card.cat + "#tool-" + card.slug;
      out.listed_as = card.name;
    }
  } catch (e) { out.listed = null; out.listed_error = "Could not read the directory just now: " + (e as Error).message; }
  const email = String(args.email ?? "").trim().toLowerCase().slice(0, 254);
  if (!email) {
    out.submission = "Send the email used to submit to see the review status.";
    return out;
  }
  const { data, error } = await db().from("tool_submissions").select("id,created_at,status,email")
    .or(`website_url.ilike.%//${host}%,website_url.ilike.%//www.${host}%`).order("created_at", { ascending: false }).limit(10);
  if (error) return { ...out, submission: "Could not check right now, please retry in a minute." };
  const mine = (data || []).find((r) => String(r.email || "").toLowerCase() === email);
  if (!mine) out.submission = out.listed ? "Listed. No submission from this email address on file." : "No submission from this email address for " + host + ". Use submit_tool to submit it.";
  else out.submission = { submission_id: mine.id, submitted: String(mine.created_at).slice(0, 10), stage: STAGE[mine.status] || "in review" };
  return out;
}

async function submitTool(args: Record<string, unknown>, req: Request) {
  const body = { ...args };
  // via: the declared name; when none, submit-tool names the client from its user agent, else "MCP client" (Dec 23 2026).
  const ua = (req.headers.get("user-agent") || "").slice(0, 250);
  const headers = new Headers({ "content-type": "application/json", "user-agent": ("mcp " + ua).trim() });
  for (const h of ["cf-connecting-ip", "x-forwarded-for", "x-real-ip"]) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  const r = await handleSubmit(new Request("https://internal/submit-tool", { method: "POST", headers, body: JSON.stringify(body) }), { fromPage: "mcp" });
  const j = await r.json().catch(() => ({ ok: false, error: "No answer from the submit step (HTTP " + r.status + ")" }));
  if (j && typeof j === "object" && j.ok === false) j.http_status = r.status;
  return j as Record<string, unknown>;
}

async function callTool(name: string, args: Record<string, unknown>, req: Request) {
  let result: Record<string, unknown>;
  if (name === "submit_tool") result = await submitTool(args, req);
  else if (name === "check_status") result = await checkStatus(args);
  else if (name === "generate_listing_copy" || name === "generate_llms_txt") {
    const via = String(args.via ?? "") || ("mcp " + (req.headers.get("user-agent") || "")).trim().slice(0, 100);
    result = (await runGen(name === "generate_listing_copy" ? "listing-copy" : "llms-txt-generator", { ...args, via, company: "" }, req, "mcp")).body;
  }
  else if (name === "find_maker_resources" || name === "find_launch_directories") {
    const p = name === "find_launch_directories" ? { ...args, type: "launch-directories" } : { ...args };
    delete (p as Record<string, unknown>).company;
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = (await listResources(p, { via: "mcp", ip, src: "mcp" }))[1];
  }
  else if (name === "find_alternatives") {
    const p = { ...args };
    delete (p as Record<string, unknown>).company;
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = (await findAlternatives(p, { via: "mcp", ip, src: "mcp" }))[1];
  }
  else if (name === "plan_launch_week") {
    const p = { ...args };
    delete (p as Record<string, unknown>).company;
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    const via = String(args.via ?? "") || ("mcp " + (req.headers.get("user-agent") || "")).trim().slice(0, 100);
    result = (await planLaunch(p, { channel: "mcp", ip, src: "mcp", via }))[1];
  }
  else if (name === "ai_tools_stats") {
    const part = ["all", "directory", "submissions"].includes(String(args.part ?? "all")) ? String(args.part ?? "all") : "all";
    result = (await getStats(part))[1];
  }
  else if (name === "list_categories") result = { ok: true, categories: CATEGORIES.map((c) => ({ name: c.name, page: c.slug ? DIRECTORY + "/" + c.slug : DIRECTORY })) };
  else return null;
  const content: { type: "text"; text: string }[] = [{ type: "text", text: JSON.stringify(result, null, 1) }];
  // Dec 26 2026: after a submit, a plain-language hint of the free follow-ups (next_steps in the JSON has the exact calls).
  const steps = name === "submit_tool" && result.ok !== false && Array.isArray(result.next_steps) ? result.next_steps as { say?: string; mcp_tool?: string; call?: { url?: string } }[] : [];
  if (steps.length) {
    content.push({ type: "text", text: "Free next steps you can offer the maker (exact calls in next_steps):\n" +
      steps.map((x, i) => (i + 1) + ". " + x.say + " " + (x.mcp_tool ? "MCP tool " + x.mcp_tool + ", or POST " : "POST ") + (x.call?.url || "")).join("\n") });
  }
  return { content, structuredContent: result, isError: result.ok === false };
}

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const rpcErr = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(msg: Rpc, req: Request): Promise<unknown | null> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return msg && "id" in msg && !("result" in msg || "error" in msg) ? rpcErr(msg.id, -32600, "Invalid request") : null;
  }
  const isNote = !("id" in msg) || msg.id === undefined;
  const p = msg.params || {};
  let result: unknown;
  switch (msg.method) {
    case "initialize": {
      const asked = String(p.protocolVersion || "");
      result = { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS };
      break;
    }
    case "ping": result = {}; break;
    case "tools/list": result = { tools: TOOLS }; break;
    case "tools/call": {
      const name = String(p.name || "");
      const args = (p.arguments && typeof p.arguments === "object" ? p.arguments : {}) as Record<string, unknown>;
      const r = await callTool(name, args, req);
      if (!r) return isNote ? null : rpcErr(msg.id, -32602, "Unknown tool: " + name + ". Tools: submit_tool, check_status, list_categories, find_maker_resources, find_launch_directories, generate_listing_copy, generate_llms_txt, plan_launch_week, find_alternatives, ai_tools_stats");
      result = r;
      break;
    }
    case "resources/list": result = { resources: [] }; break;
    case "prompts/list": result = { prompts: [] }; break;
    default:
      if (isNote) return null; // notifications/initialized, notifications/cancelled, ...
      return rpcErr(msg.id, -32601, "Method not found: " + msg.method);
  }
  return isNote ? null : { jsonrpc: "2.0", id: msg.id, result };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "DELETE") return new Response(null, { status: 405, headers: { ...CORS, Allow: "POST" } });
  if (req.method === "GET") {
    // No server-to-client stream (stateless server): 405 per the Streamable HTTP spec, with a short note for people.
    return new Response(JSON.stringify({ name: SERVER.title, mcp: "POST JSON-RPC 2.0 here (Streamable HTTP, stateless). Tools: submit_tool, check_status, list_categories, find_maker_resources, find_launch_directories, generate_listing_copy, generate_llms_txt, plan_launch_week, find_alternatives, ai_tools_stats.", docs: SERVER.websiteUrl }), { status: 405, headers: { ...CORS, Allow: "POST", "Content-Type": "application/json" } });
  }
  if (req.method !== "POST") return json(rpcErr(null, -32600, "Use POST"), 405);
  let payload: unknown;
  try { payload = JSON.parse(await req.text()); } catch { return json(rpcErr(null, -32700, "Parse error: send a JSON-RPC 2.0 message"), 400); }
  try {
    if (Array.isArray(payload)) {
      if (!payload.length) return json(rpcErr(null, -32600, "Empty batch"), 400);
      const outs = (await Promise.all(payload.slice(0, 20).map((m) => handle(m as Rpc, req)))).filter((x) => x !== null);
      return outs.length ? json(outs) : accepted();
    }
    const out = await handle(payload as Rpc, req);
    return out === null ? accepted() : json(out);
  } catch (e) {
    console.error("mcp", (e as Error).message);
    return json(rpcErr((payload as Rpc)?.id, -32603, "Internal error, please retry"), 500);
  }
});
