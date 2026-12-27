// maker-gen (Dec 26 2026): the shared core of two free generator tools for app makers.
// Robert: "Looking to generate more email addresses via api." Each tool has an API (its own edge function), an MCP
// tool (supabase/functions/mcp) and a form page (scripts/maker-gen-pages.mjs):
//
//   listing-copy        ynteractive.com/tools/listing-copy          POST /functions/v1/listing-copy
//     Reads the app's public homepage and writes directory-ready listing copy: a one-liner (<=60), a short
//     description (<=160), a long description (~80 words), 3-5 categories, 5 tags, who it's for, plus variants for
//     Product Hunt, G2-style review sites and our AI tools directory. The API answers with the one-liner and the
//     short description; the full pack is emailed.
//   llms-txt-generator  ynteractive.com/tools/llms-txt-generator    POST /functions/v1/llms-txt-generator
//     Reads the homepage, robots.txt and sitemap and writes an llms.txt (llmstxt.org format) that links only URLs
//     found on the site. The API answers with the first lines; the full file (attached) and an install note are emailed.
//
// Both: email required; Maker Notes opt-in by default (form shows CONSENT next to the button; API/MCP callers can send
// newsletter_opt_in=false). An unsubscribed address is never re-added. Results go out through Resend.
// Safety: only public http(s) URLs on real domain names, every redirect re-checked, and every host's DNS answers
// checked against private/internal ranges (no SSRF). Pages capped at 600 KB, 8 s per fetch.
// Cost: the cheapest current Claude model (MAKER_GEN_MODEL, default claude-haiku-5-5), input capped (~6k chars of page
// text), max_tokens 2000 / 2400. Limits: 5 runs per IP an hour, 4 per email a day, 300 a day in all; the same
// tool + site + description within 24 h reuses the stored result (no model call).
// Table: supabase/maker-gen.sql (maker_generations). Secrets: Claude (or ANTHROPIC_API_KEY), RESEND_API_KEY.
import { db, opsLog } from "./ops/core.ts";
import { CATEGORY_NAMES } from "./ai-tool-categories.ts";
import { linkedinAsk, type LinkedInAsk } from "./linkedin-ask.ts";

export type GenTool = "listing-copy" | "llms-txt-generator";
export const CONSENT = "We'll email your results and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.";
export const PAGES: Record<GenTool, string> = {
  "listing-copy": "https://ynteractive.com/tools/listing-copy",
  "llms-txt-generator": "https://ynteractive.com/tools/llms-txt-generator",
};
const NAMES: Record<GenTool, string> = { "listing-copy": "Listing Copy Generator", "llms-txt-generator": "llms.txt Generator" };
const MODEL = Deno.env.get("MAKER_GEN_MODEL") || "claude-haiku-5-5";
const API_KEY = Deno.env.get("ANTHROPIC_API_KEY") || Deno.env.get("Claude") || "";
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = "Robert at Ynteractive <makernotes@ynteractive.com>";
const REPLY_TO = "rbreen@ynteractive.com";
const UNSUB_FN = (Deno.env.get("SUPABASE_URL") || "https://jlofvdsritonrhigsqjf.supabase.co").replace(/\/+$/, "") + "/functions/v1/newsletter-unsubscribe";
const SUBMIT = "https://ynteractive.com/content/ai-tools/submit";
const VCHECK = "https://ynteractive.com/tools/ai-visibility-check";
const ADDR = "Ynteractive LLC, 710 West Chocolate Avenue #1031, Hershey, PA 17033";
const UA = "Mozilla/5.0 (compatible; YnteractiveMakerTools/1.0; +https://ynteractive.com/tools/listing-copy)";
const LIMIT_IP_HOUR = 5, LIMIT_EMAIL_DAY = 4, LIMIT_ALL_DAY = 300;
const CACHE_MS = 24 * 3600_000;
const EMAIL_RE = /^[^@\s<>"]+@[^@\s<>"]+\.[a-z]{2,}$/i;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

// ------------------------------------------------------------------ URL safety
/** A public http(s) URL on a real domain name, or null. No IP literals, localhost, internal names or odd ports. */
export function normUrl(raw: string): URL | null {
  let s = String(raw || "").trim();
  if (!s || s.length > 300) return null;
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || (u.port && u.port !== "80" && u.port !== "443")) return null;
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)) return null;          // excludes IPv6 literals
  if (/^\d+(\.\d+){3}$/.test(h) || /^[0-9.]+$/.test(h)) return null;  // IPv4 literal (any dotted-number form)
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example|arpa)$/.test(h)) return null;
  if (/(^|\.)(supabase\.co|supabase\.in|supabase\.com|fly\.internal|nip\.io|sslip\.io|localtest\.me)$/.test(h)) return null;
  u.hostname = h; u.hash = "";
  return u;
}

function privateV4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !(n >= 0 && n <= 255))) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && p[2] === 0) || (a === 198 && (b === 18 || b === 19));
}
function privateV6(ip: string): boolean {
  const s = ip.toLowerCase();
  if (s === "::" || s === "::1") return true;
  const m = s.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (m) return privateV4(m[1]);
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s) || s.startsWith("64:ff9b:") || s.startsWith("2001:db8") || s.startsWith("::ffff:");
}
/** false when the host resolves to any private/internal address. If DNS lookups are not available, the name rules in normUrl stand. */
async function publicDns(host: string): Promise<boolean> {
  // deno-lint-ignore no-explicit-any
  const resolve = (Deno as any).resolveDns as undefined | ((h: string, t: string) => Promise<string[]>);
  if (typeof resolve !== "function") return true;
  const [a, aaaa] = await Promise.all([resolve(host, "A").catch(() => [] as string[]), resolve(host, "AAAA").catch(() => [] as string[])]);
  if (a.some(privateV4) || aaaa.some(privateV6)) return false;
  return true;
}

type Got = { ok: boolean; status: number; url: string; type: string; text: string; err?: string };
/** GET a public URL: manual redirects (each hop re-checked), 600 KB cap, timeout. */
export async function getPublic(url: string, timeoutMs = 8000, redirects = 4): Promise<Got> {
  let cur = normUrl(url)?.toString();
  if (!cur) return { ok: false, status: 0, url, type: "", text: "", err: "not a public web address" };
  try {
    for (let i = 0; i <= redirects; i++) {
      if (!(await publicDns(new URL(cur).hostname))) return { ok: false, status: 0, url: cur, type: "", text: "", err: "that address points to a private network" };
      const r = await fetch(cur, { redirect: "manual", headers: { "user-agent": UA, accept: "text/html,text/plain,application/xml;q=0.9,*/*;q=0.5" }, signal: AbortSignal.timeout(timeoutMs) });
      if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
        const next = normUrl(new URL(r.headers.get("location")!, cur).toString());
        try { await r.body?.cancel(); } catch { /* ignore */ }
        if (!next) return { ok: false, status: r.status, url: cur, type: "", text: "", err: "redirect to a non-public address" };
        cur = next.toString();
        continue;
      }
      const reader = r.body?.getReader();
      const chunks: Uint8Array[] = []; let n = 0;
      if (reader) {
        while (n < 600_000) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; }
        try { await reader.cancel(); } catch { /* ignore */ }
      }
      const buf = new Uint8Array(Math.min(n, 600_000)); let o = 0;
      for (const c of chunks) { const k = Math.min(c.length, buf.length - o); buf.set(c.subarray(0, k), o); o += k; if (o >= buf.length) break; }
      return { ok: r.status >= 200 && r.status < 300, status: r.status, url: cur, type: (r.headers.get("content-type") || "").toLowerCase(), text: new TextDecoder().decode(buf) };
    }
    return { ok: false, status: 0, url: cur, type: "", text: "", err: "too many redirects" };
  } catch (e) {
    return { ok: false, status: 0, url: cur, type: "", text: "", err: String((e as Error)?.name === "TimeoutError" ? `timed out after ${timeoutMs / 1000} s` : (e as Error)?.message || e).slice(0, 120) };
  }
}

// ------------------------------------------------------------------ page reading
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/\s+/g, " ").trim();
function meta(html: string, attr: "name" | "property", key: string): string {
  const re = new RegExp(`<meta\\b[^>]*\\b${attr}\\s*=\\s*["']${key.replace(/[:.]/g, "\\$&")}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  if (!tag) return "";
  return decode(tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1] ?? "");
}
const sameSite = (a: string, b: string) => a.replace(/^www\./, "") === b.replace(/^www\./, "");

export type Site = { url: string; host: string; title: string; description: string; ogTitle: string; ogDescription: string; headings: string[]; text: string; links: { url: string; text: string }[] };
export function readPage(html: string, base: string): Site {
  const host = new URL(base).hostname;
  const body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ");
  const headings = [...body.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => decode(m[2].replace(/<[^>]+>/g, " "))).filter((t) => t && t.length < 160);
  const links: { url: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const m of body.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let abs: URL;
    try { abs = new URL(decode(m[1]), base); } catch { continue; }
    if (!/^https?:$/.test(abs.protocol) || !sameSite(abs.hostname, host)) continue;
    abs.hash = "";
    if (/\.(png|jpe?g|gif|webp|svg|pdf|zip|mp4|css|js)$/i.test(abs.pathname)) continue;
    const k = abs.toString().replace(/\/$/, "");
    if (seen.has(k)) continue;
    seen.add(k);
    links.push({ url: abs.toString(), text: decode(m[2].replace(/<[^>]+>/g, " ")).slice(0, 80) });
    if (links.length >= 120) break;
  }
  const text = decode(body.replace(/<\/(p|div|li|h[1-6]|section|br)>/gi, ". ").replace(/<[^>]+>/g, " ")).replace(/(\.\s*){2,}/g, ". ").slice(0, 6000);
  return {
    url: base, host,
    title: decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").slice(0, 200),
    description: meta(html, "name", "description").slice(0, 400),
    ogTitle: meta(html, "property", "og:title").slice(0, 200),
    ogDescription: meta(html, "property", "og:description").slice(0, 400),
    headings: [...new Set(headings)].slice(0, 30),
    text, links,
  };
}

/** Up to 200 same-site page URLs from the sitemap (robots.txt Sitemap: lines first, else /sitemap.xml; one index level). */
async function sitemapUrls(origin: string, host: string): Promise<string[]> {
  const robots = await getPublic(origin + "/robots.txt", 5000);
  const fromRobots = robots.ok && !/<html/i.test(robots.text.slice(0, 400))
    ? [...robots.text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]).filter((s) => normUrl(s)) : [];
  const start = fromRobots[0] || origin + "/sitemap.xml";
  const locs = (xml: string) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map((m) => decode(m[1]));
  const first = await getPublic(start, 8000);
  if (!first.ok) return [];
  let urls: string[] = [];
  if (/<sitemapindex\b/i.test(first.text)) {
    const kids = locs(first.text).filter((s) => normUrl(s)).slice(0, 2);
    for (const k of kids) { const g = await getPublic(k, 8000); if (g.ok) urls.push(...locs(g.text)); }
  } else if (/<urlset\b/i.test(first.text)) urls = locs(first.text);
  const out: string[] = [];
  for (const s of urls) {
    try { const u = new URL(s); if (sameSite(u.hostname, host) && !out.includes(u.toString())) out.push(u.toString()); } catch { /* skip */ }
    if (out.length >= 200) break;
  }
  return out;
}

// ------------------------------------------------------------------ Claude
const S = { type: "string" };
const obj = (props: Record<string, unknown>) => ({ type: "object", properties: props, required: Object.keys(props), additionalProperties: false });
/** Structured output schema for the listing copy (lengths are enforced after, in shapeListing). */
const LC_SCHEMA = obj({
  name: S, one_liner: S, short_description: S, long_description: S,
  categories: { type: "array", items: S }, tags: { type: "array", items: S }, who_its_for: S,
  product_hunt: obj({ tagline: S, description: S, first_comment: S }),
  review_sites: obj({ description: S }),
  ynteractive: obj({ category: { type: "string", enum: CATEGORY_NAMES }, description: S }),
});

async function claude(system: string, user: string, maxTokens: number, schema?: unknown): Promise<{ text: string; inTok: number; outTok: number }> {
  if (!API_KEY) throw new Error("model key missing");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, output_config: { effort: "low", ...(schema ? { format: { type: "json_schema", schema } } : {}) }, system, messages: [{ role: "user", content: user }] }),
    signal: AbortSignal.timeout(50_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`model ${r.status}: ${String(j?.error?.message || "").slice(0, 160)}`);
  const text = (j.content || []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("\n").trim();
  if (j.stop_reason === "max_tokens") console.error("maker-gen: hit max_tokens", maxTokens, j.usage?.output_tokens);
  if (j.stop_reason !== "end_turn") console.error("maker-gen: stop_reason", j.stop_reason, "text chars", text.length);
  return { text, inTok: j.usage?.input_tokens ?? 0, outTok: j.usage?.output_tokens ?? 0 };
}

const siteFacts = (s: Site, desc: string) => [
  `Website: ${s.url}`,
  s.title && `Page title: ${s.title}`,
  s.description && `Meta description: ${s.description}`,
  s.ogTitle && s.ogTitle !== s.title && `og:title: ${s.ogTitle}`,
  s.ogDescription && s.ogDescription !== s.description && `og:description: ${s.ogDescription}`,
  s.headings.length && `Headings: ${s.headings.join(" | ")}`,
  desc && `The maker's own short description: ${desc}`,
  s.text && `Homepage text (trimmed): ${s.text}`,
].filter(Boolean).join("\n");

/** Cut to max characters at a word boundary, without a dangling comma. */
function clamp(s: unknown, max: number): string {
  let t = String(s ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  t = t.slice(0, max + 1);
  const cut = t.lastIndexOf(" ");
  t = (cut > max * 0.6 ? t.slice(0, cut) : t.slice(0, max)).replace(/[\s,;:\-–]+$/, "");
  for (let i = 0; i < 3; i++) t = t.replace(/[\s,;:\-–]+(and|or|with|for|the|a|an|to|of|in|on|your|that|by|&)$/i, "").replace(/[\s,;:\-–]+$/, "");
  return t;
}

export type ListingCopy = {
  name: string; one_liner: string; short_description: string; long_description: string; categories: string[]; tags: string[]; who_its_for: string;
  product_hunt: { tagline: string; description: string; first_comment: string };
  review_sites: { description: string };
  ynteractive: { category: string; description: string };
};

const LC_SYSTEM = `You write honest, plain-English directory listing copy for software products. Use ONLY facts from the provided website text and the maker's description. Never invent features, numbers, customers, awards, integrations, pricing or reviews. No hype words ("revolutionary", "game-changing", "best", "#1"), no emojis, no exclamation marks. If something is unclear, stay general rather than guessing. Character limits are strict: count characters and keep every field well under its limit, as a complete phrase.`;

function lcPrompt(s: Site, desc: string) {
  return `${siteFacts(s, desc)}

Write listing copy for this product as JSON with exactly these keys:
{
 "name": "the product name",
 "one_liner": "max 60 characters, what it does",
 "short_description": "max 160 characters, who it is for and what it does",
 "long_description": "about 80 words, plain sentences: the problem, what it does, who it suits",
 "categories": ["3 to 5 broad directory categories, e.g. 'Writing & content', 'Productivity'"],
 "tags": ["exactly 5 short lowercase tags"],
 "who_its_for": "one sentence",
 "product_hunt": { "tagline": "max 60 characters", "description": "max 260 characters", "first_comment": "a short, humble maker's first comment, 60-100 words, first person, ends by asking for feedback" },
 "review_sites": { "description": "for G2/Capterra-style review sites: 2-3 sentences on what it does and the main capabilities stated on the site" },
 "ynteractive": { "category": "exactly one of: ${CATEGORY_NAMES.join(" | ")}", "description": "max 300 characters, one line on what the tool does for someone at work" }
}`;
}

function parseJson(text: string): Record<string, unknown> {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error(`model did not return JSON (${text.length} chars): ` + text.slice(0, 60) + " ... " + text.slice(-80));
  return JSON.parse(text.slice(a, b + 1));
}

export function shapeListing(o: Record<string, unknown>): ListingCopy {
  const arr = (x: unknown, n: number, max: number) => (Array.isArray(x) ? x : []).map((v) => clamp(v, max)).filter(Boolean).slice(0, n);
  const ph = (o.product_hunt || {}) as Record<string, unknown>, rs = (o.review_sites || {}) as Record<string, unknown>, yn = (o.ynteractive || {}) as Record<string, unknown>;
  const cat = CATEGORY_NAMES.find((c) => c.toLowerCase() === String(yn.category || "").trim().toLowerCase()) || "Other";
  return {
    name: clamp(o.name, 80),
    one_liner: clamp(o.one_liner, 60),
    short_description: clamp(o.short_description, 160),
    long_description: clamp(o.long_description, 900),
    categories: arr(o.categories, 5, 40),
    tags: arr(o.tags, 5, 30).map((t) => t.toLowerCase()),
    who_its_for: clamp(o.who_its_for, 240),
    product_hunt: { tagline: clamp(ph.tagline, 60), description: clamp(ph.description, 260), first_comment: clamp(ph.first_comment, 900) },
    review_sites: { description: clamp(rs.description, 700) },
    ynteractive: { category: cat, description: clamp(yn.description, 300) },
  };
}

const LT_SYSTEM = `You write llms.txt files following the llmstxt.org format: a "# Name" H1, then a "> " one-paragraph summary, then an optional short paragraph of key facts, then "## " sections of Markdown link lists in the form "- [Page name](URL): one-line description". Use ONLY URLs from the provided list, copied exactly. Never invent URLs, features, pricing or numbers; describe a page only from its name, URL and the site text. Put docs/help pages under "## Docs", pricing under "## Pricing", main product pages under "## Key pages", blog or changelog under "## Optional". Skip sections with no matching URLs. Skip login, signup, cart, legal and tag/archive pages unless nothing else exists. At most 40 links. Output the file only: no code fence, no commentary.`;

function ltPrompt(s: Site, urls: { url: string; text: string }[]) {
  return `${siteFacts(s, "")}

URLs found on the site (homepage links and sitemap; anchor text after the tab when known):
${urls.map((u) => u.url + (u.text ? "\t" + u.text : "")).join("\n")}

Write the llms.txt for this site.`;
}

/** Drop any Markdown link line whose URL is not one we found on the site (no invented URLs). */
export function keepKnownLinks(md: string, allowed: string[]): string {
  const norm = (u: string) => u.trim().replace(/[#?].*$/, "").replace(/\/+$/, "").replace(/^http:/, "https:").replace("://www.", "://").toLowerCase();
  const ok = new Set(allowed.map(norm));
  const lines = md.replace(/^```[a-z]*\s*\n?|\n?```\s*$/g, "").split("\n").filter((line) => {
    const links = [...line.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map((m) => m[1]);
    return links.every((l) => ok.has(norm(l)));
  });
  // Remove headings left with no list under them.
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) {
      let j = i + 1; while (j < lines.length && !lines[j].trim()) j++;
      if (j >= lines.length || /^##?\s/.test(lines[j])) continue;
    }
    out.push(lines[i]);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

// ------------------------------------------------------------------ email
function wrap(inner: string, unsubUrl: string | null, ask: LinkedInAsk = null) {
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:640px;color:#1d2430;line-height:1.5">${inner}
${ask ? ask.html + "\n" : ""}<p>Robert Breen<br>Ynteractive</p>
<hr style="border:none;border-top:1px solid #eee;margin:20px 0">
<p style="color:#777;font-size:12px">${unsubUrl ? `You asked for this and chose to get Maker Notes, our free weekly tips for makers. <a href="${unsubUrl}">Unsubscribe</a> anytime.` : "You asked for this. You are not on our mailing list."}<br>${ADDR}</p></div>`;
}
const box = (label: string, val: string) => `<p style="margin:14px 0 4px"><b>${esc(label)}</b></p><div style="padding:10px 12px;border:1px solid #d8e2ee;border-radius:8px;background:#f6f9fc;white-space:pre-wrap">${esc(val)}</div>`;
const footText = (unsubUrl: string | null, ask: LinkedInAsk = null) => `\n${ask ? ask.text + "\n\n" : ""}Robert Breen, Ynteractive\n\n${unsubUrl ? "You chose to get Maker Notes. Unsubscribe: " + unsubUrl : "You are not on our mailing list."}\n${ADDR}\n`;

function listingEmail(domain: string, c: ListingCopy, unsubUrl: string | null, ask: LinkedInAsk = null) {
  const items: [string, string][] = [
    ["One-liner (max 60 characters)", c.one_liner],
    ["Short description (max 160 characters)", c.short_description],
    ["Long description (about 80 words)", c.long_description],
    ["Categories", c.categories.join(", ")],
    ["Tags", c.tags.join(", ")],
    ["Who it's for", c.who_its_for],
    ["Product Hunt tagline (max 60)", c.product_hunt.tagline],
    ["Product Hunt description (max 260)", c.product_hunt.description],
    ["Product Hunt maker's first comment", c.product_hunt.first_comment],
    ["G2 / Capterra-style review sites", c.review_sites.description],
    ["Our AI tools directory: category", c.ynteractive.category],
    ["Our AI tools directory: description (max 300)", c.ynteractive.description],
  ];
  const html = wrap(`<p>Hi,</p>
<p>Here is your listing copy pack for <b>${esc(domain)}</b>, ready to paste into directories. It is written only from your public homepage${c.name ? ` (${esc(c.name)})` : ""}, so read it once and fix anything we got wrong before you post.</p>
${items.map(([k, v]) => box(k, v)).join("\n")}
<p style="margin-top:18px"><b>Use it now:</b> <a href="${SUBMIT}">submit your tool to our AI tools directory</a> (free, 1-minute form) with the category and description above. Then check how AI assistants see your site with our <a href="${VCHECK}">free AI visibility check</a>.</p>
<p>Want new copy after a site change? <a href="${PAGES["listing-copy"]}">Run it again</a>.</p>`, unsubUrl, ask);
  const text = `Your listing copy pack for ${domain}\n(Written only from your public homepage; check it before you post.)\n\n` +
    items.map(([k, v]) => `${k}:\n${v}`).join("\n\n") +
    `\n\nSubmit to our AI tools directory (free): ${SUBMIT}\nFree AI visibility check: ${VCHECK}\nRun it again: ${PAGES["listing-copy"]}\n` + footText(unsubUrl, ask);
  return { subject: `Your listing copy pack for ${domain}`, html, text, attachments: [] as { filename: string; content: string }[] };
}

function llmsEmail(domain: string, file: string, unsubUrl: string | null, ask: LinkedInAsk = null) {
  const html = wrap(`<p>Hi,</p>
<p>Here is your <b>llms.txt</b> for <b>${esc(domain)}</b>. It is attached as a file and copied below. Every link in it is a page we found on your site (homepage links and sitemap).</p>
<p><b>How to install it (5 minutes):</b></p>
<ol>
<li>Read it once. Fix any description that is off, and add pages we missed (docs, pricing, API).</li>
<li>Save it as a plain-text file named <code>llms.txt</code> at the root of your site, so it opens at <code>https://${esc(domain)}/llms.txt</code>. Common places: the <code>public/</code> folder (Next.js, Vite, Astro, Netlify, Vercel), the site root via your host's file manager or FTP (WordPress), or a hosted-file or redirect setting (Webflow, Framer, Wix; check your builder's help).</li>
<li>Open that URL in a browser and check it shows as plain text, not your 404 page.</li>
<li>Update it when you add important pages.</li>
</ol>
<p>llms.txt is a proposed standard (llmstxt.org). Some AI tools and agents read it; it does not replace a sitemap or good page titles. To check the rest, run our <a href="${VCHECK}">free AI visibility check</a>.</p>
<pre style="padding:12px;border:1px solid #d8e2ee;border-radius:8px;background:#f6f9fc;white-space:pre-wrap;font-size:13px">${esc(file)}</pre>
<p>Building an AI tool? <a href="${SUBMIT}">List it free in our AI tools directory</a>.</p>`, unsubUrl, ask);
  const text = `Your llms.txt for ${domain} (also attached)\n\nInstall: save it as llms.txt at your site root so it opens at https://${domain}/llms.txt (public/ folder for Next.js, Vite, Astro, Netlify, Vercel; file manager or FTP for WordPress; your builder's hosted-file setting for Webflow, Framer, Wix). Open the URL and check it shows as plain text.\n\n----- llms.txt -----\n${file}\n--------------------\n\nFree AI visibility check: ${VCHECK}\nList your AI tool free: ${SUBMIT}\n` + footText(unsubUrl, ask);
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(file)));
  return { subject: `Your llms.txt for ${domain}`, html, text, attachments: [{ filename: "llms.txt", content: b64 }] };
}

// ------------------------------------------------------------------ Maker Notes
async function joinMakerNotes(email: string, tool: GenTool, u: URL, via: string): Promise<{ token: string | null; state: string }> {
  const e = email.toLowerCase();
  const { data: row } = await db().from("newsletter_subscribers").select("id,status,consented_at,unsub_token").ilike("email", e.replace(/[\\%_]/g, "\\$&")).maybeSingle();
  const note = CONSENT + ` (${NAMES[tool]}, ${via})`;
  if (!row) {
    const { data, error } = await db().from("newsletter_subscribers").insert({ email: e, source: "tool:" + tool, tool_url: u.origin, tool: u.hostname, status: "subscribed", consent_note: note, consented_at: new Date().toISOString() }).select("unsub_token").single();
    if (error) throw new Error("subscribe: " + error.message);
    return { token: data.unsub_token, state: "subscribed" };
  }
  if (row.status !== "subscribed") return { token: null, state: "unsubscribed earlier; not re-added" };
  if (!row.consented_at) await db().from("newsletter_subscribers").update({ consented_at: new Date().toISOString(), consent_note: note }).eq("id", row.id);
  return { token: row.unsub_token, state: "subscribed" };
}

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// ------------------------------------------------------------------ the run
export type GenInput = { url?: unknown; email?: unknown; description?: unknown; newsletter_opt_in?: unknown; company?: unknown; src?: unknown; via?: unknown };
export type GenOut = { status: number; body: Record<string, unknown> };

/** Runs one generation for the form page, the API or MCP. Never throws; returns an HTTP status and a JSON body. */
export async function runGen(tool: GenTool, b: GenInput, req: Request, channel: "form" | "api" | "mcp"): Promise<GenOut> {
  const fail = (status: number, error: string) => ({ status, body: { ok: false, error } });
  if (String(b.company ?? "").trim()) return { status: 200, body: { ok: true, emailed: true } }; // honeypot: look fine, do nothing
  const email = String(b.email ?? "").trim().toLowerCase();
  const u = normUrl(String(b.url ?? ""));
  if (!EMAIL_RE.test(email) || email.length > 254) return fail(400, "Enter a valid email address (we email the full result there).");
  if (!u) return fail(400, "Enter your app's public website, like https://yourapp.com.");
  const desc = tool === "listing-copy" ? String(b.description ?? "").replace(/\s+/g, " ").trim().slice(0, 300) : "";
  const optIn = !(b.newsletter_opt_in === false || String(b.newsletter_opt_in).toLowerCase() === "false");
  const via = String(b.via ?? "").slice(0, 100) || null;
  const src = (String(b.src ?? "").slice(0, 80) || channel);
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const ipHash = ip ? await sha("mg:" + ip) : null;
  const since = (ms: number) => new Date(Date.now() - ms).toISOString();

  const [byIp, byEmail, all] = await Promise.all([
    ipHash ? db().from("maker_generations").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since(3600_000)) : Promise.resolve({ count: 0 }),
    db().from("maker_generations").select("id", { count: "exact", head: true }).eq("email", email).neq("status", "failed").gte("created_at", since(86400_000)),
    db().from("maker_generations").select("id", { count: "exact", head: true }).gte("created_at", since(86400_000)),
  ]);
  if ((byIp.count ?? 0) >= LIMIT_IP_HOUR || (byEmail.count ?? 0) >= LIMIT_EMAIL_DAY || (all.count ?? 0) >= LIMIT_ALL_DAY) {
    return fail(429, "That's the limit for now. Try again in an hour, or email rbreen@ynteractive.com.");
  }

  const domain = u.hostname;
  const key = await sha(tool + "|" + domain + "|" + desc.toLowerCase());
  let result: Record<string, unknown> | null = null;
  let inTok = 0, outTok = 0;
  const { data: cached } = await db().from("maker_generations").select("result").eq("cache_key", key).gte("created_at", since(CACHE_MS)).not("result", "is", null).order("created_at", { ascending: false }).limit(1);
  if (cached?.[0]?.result) result = cached[0].result as Record<string, unknown>;

  if (!result) {
    const home = await getPublic(u.toString());
    const html = home.ok && /html|xml|text\/plain|^$/.test(home.type) ? home.text : "";
    if (!html && (tool === "llms-txt-generator" || !desc)) {
      return fail(422, `We could not read ${domain} (${home.err || "HTTP " + home.status}). Check the address is public${tool === "listing-copy" ? ", or add a short description and try again" : ""}.`);
    }
    const site = readPage(html, home.url || u.toString());
    try {
      if (tool === "listing-copy") {
        const r = await claude(LC_SYSTEM, lcPrompt(site, desc), 2000, LC_SCHEMA);
        inTok = r.inTok; outTok = r.outTok;
        result = shapeListing(parseJson(r.text)) as unknown as Record<string, unknown>;
        if (!(result as unknown as ListingCopy).one_liner) throw new Error("empty copy");
      } else {
        const sm = await sitemapUrls(u.origin, site.host);
        const pool: { url: string; text: string }[] = [{ url: site.url, text: "Home" }, ...site.links];
        for (const s of sm) if (!pool.some((p) => p.url.replace(/\/$/, "") === s.replace(/\/$/, ""))) pool.push({ url: s, text: "" });
        const urls = pool.slice(0, 150);
        const r = await claude(LT_SYSTEM, ltPrompt(site, urls), 2400);
        inTok = r.inTok; outTok = r.outTok;
        const file = keepKnownLinks(r.text, urls.map((x) => x.url));
        if (!/^#\s/m.test(file)) throw new Error("no llms.txt heading");
        result = { file, pages_found: urls.length, sitemap_urls: sm.length };
      }
    } catch (e) {
      const err = String((e as Error)?.message || e).slice(0, 200);
      await db().from("maker_generations").insert({ tool, email, url: u.toString(), domain, ip_hash: ipHash, src, via, channel, opt_in: optIn, status: "failed", error: err, cache_key: key, model: MODEL }).then(() => {}, () => {});
      await opsLog("maker-gen", "failed", false, { tool, domain, err }, email).catch(() => {});
      return fail(502, "Our writer had a problem with that site. Please try again in a minute, or email rbreen@ynteractive.com.");
    }
  }

  const { data: ins } = await db().from("maker_generations").insert({ tool, email, url: u.toString(), domain, ip_hash: ipHash, src, via, channel, opt_in: optIn, status: "generated", result, cache_key: key, model: MODEL, input_tokens: inTok || null, output_tokens: outTok || null }).select("id").single();

  let emailed = false, err = "", newsletter = optIn ? "" : "not added (newsletter_opt_in=false)";
  try {
    let token: string | null = null;
    if (optIn) { const j = await joinMakerNotes(email, tool, u, channel); token = j.token; newsletter = j.state; }
    const unsub = token ? UNSUB_FN + "?t=" + token : null;
    const ask = await linkedinAsk();
    const m = tool === "listing-copy" ? listingEmail(domain, result as unknown as ListingCopy, unsub, ask) : llmsEmail(domain, String(result.file), unsub, ask);
    if (!RESEND_KEY) throw new Error("no RESEND_API_KEY");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM, to: [email], reply_to: REPLY_TO, subject: m.subject, html: m.html, text: m.text,
        ...(m.attachments.length ? { attachments: m.attachments } : {}),
        ...(unsub ? { headers: { "List-Unsubscribe": "<" + unsub + ">, <mailto:rbreen@ynteractive.com?subject=unsubscribe>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
        tags: [{ name: "kind", value: tool.replace(/[^a-z0-9_-]/g, "_") }],
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(out).slice(0, 160)}`);
    emailed = true;
    if (ins?.id) await db().from("maker_generations").update({ status: "emailed", resend_id: out.id ?? null, newsletter }).eq("id", ins.id);
  } catch (e) {
    err = String((e as Error)?.message || e).slice(0, 300);
    if (ins?.id) await db().from("maker_generations").update({ status: "email_failed", error: err, newsletter }).eq("id", ins.id);
  }
  await opsLog("maker-gen", emailed ? "emailed" : "email_failed", false, { tool, domain, channel, err: err || undefined }, email).catch(() => {});

  const body: Record<string, unknown> = { ok: true, tool, domain, emailed, emailed_to: emailed ? email : undefined, newsletter: newsletter || undefined, page: PAGES[tool] };
  if (tool === "listing-copy") {
    const c = result as unknown as ListingCopy;
    body.one_liner = c.one_liner;
    body.short_description = c.short_description;
    body.full_pack = emailed ? "The full pack (long description, categories, tags, who it's for, Product Hunt, G2-style and AI tools directory versions) was emailed." : "We could not email the full pack. Please try again later.";
  } else {
    const lines = String(result.file).split("\n");
    body.preview = lines.slice(0, 8).join("\n");
    body.total_lines = lines.length;
    body.full_file = emailed ? "The full llms.txt (attached) and an install note were emailed." : "We could not email the full file. Please try again later.";
  }
  return { status: 200, body };
}

/** GET on the API: the field rules, for people and agents. */
export function describe(tool: GenTool) {
  return {
    name: NAMES[tool], page: PAGES[tool], method: "POST", content_type: "application/json", free: true, key: "none",
    fields: {
      url: "required: the app's public website (https://yourapp.com)",
      email: "required: where we email the full result",
      ...(tool === "listing-copy" ? { description: "optional: a short description of the app (max 300 characters); helps when the homepage says little" } : {}),
      newsletter_opt_in: "optional, default true: also join Maker Notes, our free weekly tips for makers (unsubscribe anytime). Send false to decline; the result is still emailed.",
      via: "optional: the agent or service calling, e.g. 'Claude'",
    },
    returns: tool === "listing-copy" ? "one_liner and short_description; the full pack is emailed" : "the first lines of the llms.txt; the full file is emailed",
    limits: "5 runs per IP an hour, 4 per email a day",
    consent: CONSENT,
    openapi: "https://ynteractive.com/openapi.json",
    mcp: "https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/mcp",
  };
}

/** CORS-open HTTP handler shared by both edge functions. */
export async function httpHandler(tool: GenTool, req: Request): Promise<Response> {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type, apikey, authorization, x-client-info" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body, null, 1), { status, headers: { ...cors, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method === "GET") return json(describe(tool));
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  let b: GenInput = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "Send JSON: {\"url\": \"https://yourapp.com\", \"email\": \"you@yourapp.com\"}" }, 400); }
  const channel = String(b.src ?? "") === "page" ? "form" : "api";
  try {
    const r = await runGen(tool, b, req, channel);
    return json(r.body, r.status);
  } catch (e) {
    console.error(tool, (e as Error)?.message);
    return json({ ok: false, error: "Something went wrong on our side. Please try again in a minute." }, 500);
  }
}
