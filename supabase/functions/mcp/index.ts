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
// Dec 26 2026 (Robert): newsletter_opt_in defaults to true. Dec 28 2026 (Robert: "if it's possible, we need to force opt-in. We are providing a value here."):
// every submission and every emailed result joins Maker Notes; newsletter_opt_in=false is ignored. Same handlers.
// Dec 24 2026: no badges anywhere. check_status returns listed, listing_url and the review status only.
// Dec 26 2026: two free maker generators (logic in ../_shared/maker-gen.ts, also POST /functions/v1/<name>):
//   generate_listing_copy  directory-ready listing copy; returns the one-liner + short description, emails the full pack
//   generate_llms_txt      an llms.txt from the site's homepage + sitemap; returns the first lines, emails the full file
// Both need an email and add it to Maker Notes.
// Dec 26 2026: find_maker_resources (free maker resources: launch directories first, more types as they load) and its
// alias find_launch_directories, both from ../list-maker-resources/handler.ts. Redeploy when that handler changes.
// Dec 26 2026: ai_tools_stats (aggregate directory + submission stats, ../ai-tools-stats/handler.ts). Read-only, no email.
// Dec 26 2026: find_alternatives ("Alternatives to X" from our directory, ../find-alternatives/handler.ts). Optional email
// sends the full list + joins Maker Notes with a monthly update. Redeploy with it.
// Dec 26 2026: plan_launch_week (the Launch-week planner, ../launch-plan/handler.ts; also /functions/v1/launch-plan and
// ynteractive.com/tools/launch-plan). Redeploy when that handler or list-maker-resources/handler.ts changes.
// Dec 27 2026: search_ai_tools (search and read the directory by words, category and pricing; free, no email;
// ../_shared/directory-search-ai.ts, also GET /functions/v1/directory-search/ai-tools). Read-only.
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { callExtra, EXTRA_TOOLS, EXTRA_TOOL_NAMES } from "../_shared/agent-extras.ts";
import { db, hostOf } from "../_shared/ops/core.ts";
import { CATEGORIES, CATEGORY_NAMES, DIRECTORY, SITE } from "../_shared/ai-tool-categories.ts";
import { handleSubmit, NEXT_STEPS } from "../submit-tool/handler.ts";
import { runGen, CONSENT } from "../_shared/maker-gen.ts";
import { listResources } from "../list-maker-resources/handler.ts";
import { getStats } from "../ai-tools-stats/handler.ts";
import { search as findAlternatives } from "../find-alternatives/handler.ts";
import { searchAiTools } from "../_shared/directory-search-ai.ts";
import { planLaunch, APP_TYPE_IDS as LP_APP_TYPES, CHANNEL_IDS as LP_CHANNELS, CONSENT as LP_CONSENT } from "../launch-plan/handler.ts";
import { APP_TYPE_IDS, AUDIENCE_IDS, TYPE_IDS } from "../_shared/maker-resource-types.mjs";
// Dec 28 2026 (Robert: "How about list your mcp"): submit_mcp_server, the same handler and row as the MCP servers directory's
// own API (POST /functions/v1/directory-submit/mcp, table directory_submissions type mcp, intake directory-intake) and the
// submit_mcp_server tool on ynteractive.com/directory/mcp. Redeploy this function when directory-submit/handler.ts changes.
import { handleSubmit as handleDirSubmit } from "../directory-submit/handler.ts";
import { typeDef } from "../_shared/directory-types.ts";
// Dec 29 2026: the open-source AI projects directory (search_open_source_ai, open_source_ai_stats, submit_open_source_ai)
// from ../_shared/open-source-ai.ts (REST twin: /functions/v1/open-source-ai/<tool>). Redeploy this function when that file changes.
import { callOpenSourceAi, OSS_NAMES, OSS_TOOLS } from "../_shared/open-source-ai.ts";
// Dec 29 2026 (Robert: "can we target employers wanting to post job with ai agent and candidates trying to apply? All through mcp?"):
// the AI jobs board, ../_shared/ai-jobs.ts (REST twin: /functions/v1/ai-jobs). post_job (email-confirmed), close_job, extend_job,
// search_jobs, get_job, apply_to_job (emailed to the employer; no contact data served). "Not open yet" until content/ai-jobs.json
// says open: true and the site is deployed. Redeploy this function when that file or ai-job-fields.mjs changes.
import { AI_JOB_NAMES, AI_JOB_TOOLS, callAiJobTool } from "../_shared/ai-jobs.ts";
// Dec 29 2026 (Robert: "let's just go towards 100 api"): the first maker data tools (dataset_catalog, data_freshness,
// free_dofollow_directories, directories_by_dr, directories_accepting_api, dead_directories, directory_changes), read-only,
// from ../_shared/maker-data.ts (REST twin: GET /functions/v1/maker-data/<tool>). Redeploy this function when that file changes.
// Second group (same day): category_size, free_tier_share, new_tools_per_week, category_growth, pricing_benchmark, price_lookup,
// trial_length_benchmark, pricing_model_mix, get_dr, dr_percentile (../_shared/maker-market.mjs, over /tools/maker-data-index.json).
import { callMakerData, MAKER_DATA_NAMES, MAKER_DATA_TOOLS } from "../_shared/maker-data.ts";
// Dec 29 2026: the AI data centers dataset (search_data_centers, data_center_stats, submit_data_center) from
// ../_shared/data-centers.ts (REST twin: /functions/v1/data-centers/<tool>). Redeploy this function when that file changes.
import { callDataCenters, DATA_CENTER_NAMES, DATA_CENTER_TOOLS } from "../_shared/data-centers.ts";
// Dec 29 2026: LLM API prices (llm_api_prices, llm_price_compare), read-only, from ../_shared/llm-prices-tools.ts (REST twin:
// GET /functions/v1/llm-prices/<tool>; page /tools/llm-api-prices). Redeploy this function when that file or llm-prices.mjs changes.
import { callLlmPrices, LLM_TOOL_NAMES, LLM_TOOLS } from "../_shared/llm-prices-tools.ts";
// Dec 29 2026: AI startup credits, grants and accelerators (search_startup_programs, upcoming_deadlines,
// subscribe_deadline_reminders, submit_program) from ../_shared/startup-programs.ts (REST twin: /functions/v1/startup-programs/<tool>).
import { callStartupPrograms, SP_NAMES, SP_TOOLS } from "../_shared/startup-programs.ts";
// Dec 29 2026 (Robert: "It's either get data or be listed in this data"): the AI creators and educators directory, from
// ../_shared/ai-creators.ts (REST twin: /functions/v1/ai-creators). submit_ai_creator (creators list themselves) and the
// read-only search_ai_creators / ai_creators_stats (approved creators only, no contact details). Redeploy when that file changes.
import { AI_CREATOR_NAMES, AI_CREATOR_TOOLS, callAiCreatorRead, submitCreator } from "../_shared/ai-creators.ts";
const AICR_INSTRUCTIONS = " AI creators and educators directory (people who make AI content on YouTube, newsletters, LinkedIn, podcasts, courses): submit_ai_creator lets a creator list THEMSELVES (i_am_the_creator true; send region: us/other get Maker Notes with an unsubscribe-any-time notice unless newsletter_opt_in is false, eu_uk only with newsletter_opt_in true); search_ai_creators and ai_creators_stats read approved, self-listed creators only (no emails or contact details; audience size is self-reported).";
// Dec 29 2026 (product queue row 5): request_api_key emails a free data API key (../_shared/api-keys.ts, REST twin
// POST /functions/v1/api-keys). The maker data tools take it as the x-api-key header, ?key= on the MCP URL or the api_key
// argument; without one (once ops_state 'api_key_gate' is on) they answer a preview. Redeploy with api-keys.ts changes.
import { API_KEY_TOOL, requestApiKey } from "../_shared/api-keys.ts";
import { keyFrom } from "../_shared/api-key-rules.mjs";
// Dec 29 2026: the AI training directory (search_training, training_stats, submit_training) from ../_shared/ai-training.ts
// (REST twin: /functions/v1/ai-training/<tool>). Redeploy this function when that file or its seed changes.
import { callTraining, TRAINING_NAMES, TRAINING_TOOLS } from "../_shared/ai-training.ts";
import { COUNTRY_FIELD_DOC, COUNTRY_TOOL_NOTE, optInFieldDoc } from "../_shared/newsletter-region.mjs";
// Dec 29 2026 (Robert: "Maybe spot for speakers and ai events as well"): AI speakers + AI events, ../_shared/ai-events.ts
// (REST twin: /functions/v1/ai-events). search_ai_speakers, search_ai_events, submit_ai_speaker, submit_ai_event (email-
// confirmed, no contact data served). "Not open yet" until content/ai-events.json says open: true and the site is deployed.
// Redeploy this function when that file or ai-events-fields.mjs changes.
import { AI_EVENT_NAMES, AI_EVENT_TOOLS, callAiEventTool } from "../_shared/ai-events.ts";
// Dec 29 2026: the prompt and agent template library (search_ai_templates, ai_templates_stats, submit_ai_template) from
// ../_shared/ai-templates.ts (REST twin: /functions/v1/ai-templates/<tool>). Redeploy this function when that file or its seed changes.
import { callTemplates, TEMPLATE_NAMES, TEMPLATE_TOOLS } from "../_shared/ai-templates.ts";
// Dec 29 2026: GPU cloud prices (gpu_prices, gpu_price_compare read-only; submit_gpu_price for providers) from
// ../_shared/gpu-prices-tools.ts (REST twin: /functions/v1/gpu-prices/<tool>; page /tools/gpu-cloud-prices). Redeploy this
// function when that file or gpu-prices.mjs changes.
import { callGpuPrices, GPU_TOOL_NAMES, GPU_TOOLS } from "../_shared/gpu-prices-tools.ts";

const MCP_TYPE = typeDef("mcp") as NonNullable<ReturnType<typeof typeDef>>;
const MCP_DIR = SITE + "/content/" + MCP_TYPE.slug;
// Dec 28 2026: submit_automation_template, the same code path as submit_mcp_server (directory-submit handler, table
// directory_submissions type template, intake directory-intake, forced opt-in, ops_suppressed checks and send guard).
const TPL_TYPE = typeDef("template") as NonNullable<ReturnType<typeof typeDef>>;
const TPL_DIR = SITE + "/content/" + TPL_TYPE.slug;
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER = { name: "stepthrough-ai-tools-directory", title: "Stepthrough AI tools directory", version: "1.0.0", websiteUrl: SITE + "/content/ai-tools/submit-api" };
const INSTRUCTIONS = "Clients with a tool limit can load one focused set instead of all tools: " + "https://ynteractive.com/mcp?set=submit (submitting AI tools, MCP servers and templates; check_status), ?set=data, ?set=prices or ?set=careers. " +
  "Submit AI tools to the free Stepthrough AI tools directory (submissions are checked before listing) (" + DIRECTORY + "). " +
  "Call submit_tool with dry_run true first, fix any problems, then call it again without dry_run. One tool per call. " +
  "Use list_categories for the exact category names. After a submission: " + NEXT_STEPS +
  " Use check_status with the website and the same email to see where it is. Once the tool is listed, check_status returns its listing URL." +
  " Successful submit_tool answers include next_steps: related free endpoints (where to submit, credits, AI visibility check, listing copy, llms.txt), each with its exact call; each emails the full result to the address given and adds it to Maker Notes (unsubscribe anytime), so it needs the address owner's consent." +
  " find_launch_directories lists more places to list any app (AI, SaaS, mobile, dev tools); find_maker_resources lists other free maker resources; its audience parameter gives the list of places for MCP servers, browser extensions, mobile apps, GPTs and skills, AI tools or SaaS." +
  " search_ai_tools finds AI tools for a job (by words, category or pricing): free, no email." +
  " find_alternatives finds alternatives to any tool (by name or URL) from the directory." +
  " plan_launch_week returns a dated day-by-day launch plan (T-14 to T+7) built from the same checked and dated lists." +
  " ai_tools_stats returns numbers about the directory (listed tools by category, pricing and DR; weekly submissions; the share sent by AI agents)." + " submit_mcp_server submits an MCP server to the separate Stepthrough MCP servers directory (" + MCP_DIR + "), with the same review." + " submit_automation_template submits an n8n, Make or Zapier workflow template or AI agent template to the Stepthrough automation templates directory (" + TPL_DIR + "), with the same review." + " Two free helpers on every Stepthrough MCP server: match_directories (which of our 7 free directories fit a product, already-listed status and the exact submit calls) and check_launch_readiness (what directories reject: pricing, privacy policy, contact, og:image, parked page; full report by email only with consent)." +
  " Read-only maker data, no email: dataset_catalog (our datasets, counts, as-of dates, sources), data_freshness (how fresh a dataset or a directory record is), free_dofollow_directories, directories_by_dr and directories_accepting_api (launch directories filtered by DR, cost, link type, API submission and category), dead_directories (directories found down or gone) and directory_changes (what our audits changed). Every answer has as_of and source, every record checked_on; records checked more than 60 days ago are left out." +
  " Market numbers, read-only, no email: category_size, free_tier_share, new_tools_per_week and category_growth (counts and shares from the AI tools directory), pricing_benchmark (median, p25 and p75 price per month by category), price_lookup (one tool's price record with its vendor page and checked date), trial_length_benchmark, pricing_model_mix, get_dr (Ahrefs DR of a listed site) and dr_percentile (where a DR sits in its category). Every answer has as_of, source, checked_on and sample_size; price records are high or medium confidence only and are not served when checked more than 90 days ago." +
  " AI data centers, no email: search_data_centers (where AI data centers are, operator, status, power; Epoch AI CC BY 4.0, Wikidata CC0 and operator-submitted listings, each record with source, license and checked_on), data_center_stats (counts by country, operator or status) and submit_data_center (operators list a facility; reviewed before it is served)." +
  " LLM API prices, no email: llm_api_prices (input, output and cached-input USD per 1M tokens by provider and model, filter and sort by price, source_url and checked_on per record) and llm_price_compare (2-5 models side by side plus an estimated cost for a token volume, labelled as an estimate). Records checked more than 45 days ago are left out." +
  " AI startup programs: search_startup_programs (cloud credits, API credits, accelerators and grants for AI startups with amount, eligibility, deadline or rolling, url, source and checked_on), upcoming_deadlines (dated deadlines soonest first), subscribe_deadline_reminders (an email before each deadline; captures an email) and submit_program (program runners list a program; reviewed before it is served)." +
  " request_api_key emails a free data API key; without a key the maker data answers can be a preview (the first 10 results, page 1), with it full results (x-api-key header or api_key argument)." +
  " AI training, no email to read: search_training (AI courses, bootcamps, certifications, workshops and corporate training, free and paid; filters topic, level, format, price_type, max_price, certificate, language; stable mixed order, no paid placement; our own courses are marked ours), training_stats (counts by topic, format, price_type or level) and submit_training (providers list a course; reviewed before it is served)." +
  " AI speakers and events, self-submitted and email-confirmed: search_ai_speakers (people who speak about AI, by topic, format, location), search_ai_events (upcoming AI events, soonest first; past events drop off), submit_ai_speaker and submit_ai_event (dry_run first; live after the emailed link is clicked)." +
  " AI templates, no email to read: search_ai_templates (prompts, Claude skills, custom GPTs, n8n / Make workflows and agent configs, free and paid; filters type, tool, use_case, price_type, has_lesson; each links its free Stepthrough lesson; stable mixed order, no paid placement), ai_templates_stats (counts by type, tool or price_type) and submit_ai_template (creators list their own template; reviewed before it is served)." +
  " GPU cloud prices, no email: gpu_prices (USD per GPU-hour for H100, H200, B200, A100, L40S, RTX 4090 and more by provider, on-demand or spot, source_url and checked_on per record) and gpu_price_compare (one GPU across providers plus an estimated cost for your GPU-hours, labelled as an estimate); records checked more than 45 days ago are left out. submit_gpu_price lets GPU cloud providers add or correct their prices (checked against their public pricing page before listing).";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, accept, authorization, apikey, x-client-info, mcp-session-id, mcp-protocol-version, last-event-id, x-api-key",
  "Access-Control-Expose-Headers": "mcp-session-id",
  // Dec 26 2026: do NOT add Cache-Control no-transform, Content-Encoding or SSE answers here. Requests carrying
  // mcp-protocol-version (or to /functions/v1/mcp) take a Supabase platform path that sends such bodies unframed under
  // "transfer-encoding: chunked" (tried in #1629, reverted). Gzip-accepting clients break there too; platform bug.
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
    phone: { type: "string", maxLength: 20, description: "Optional: a phone number (digits, spaces, + - ( )) to reach the maker about the listing; never shown publicly, shared or sold, and no texts or calls without asking" },
    via: { type: "string", maxLength: 100, description: "The agent or service submitting, for example 'ChatGPT agent' or 'Claude'" },
    found_us_via: { type: "string", maxLength: 200, description: "Optional: where you found this directory, for example 'Listaify', 'awesome-ai-directories on GitHub' or 'ChatGPT'" },
    newsletter_opt_in: { type: "boolean", description: optInFieldDoc("Maker Notes") }, country: { type: "string", pattern: "^[A-Za-z]{2}$", description: COUNTRY_FIELD_DOC }, region: { type: "string", description: "Older name for country (ISO code, or us / eu_uk / other)." },
    dry_run: { type: "boolean", description: "true = validate only, nothing stored and no email sent. Send a dry run first." },
  },
  additionalProperties: false,
};
const RESULT_SCHEMA = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] };
const MCP_SUBMIT_SCHEMA = {
  type: "object",
  required: ["tool_name", "website_url", "email", "description"],
  properties: {
    tool_name: { type: "string", minLength: 1, maxLength: 120, description: "The MCP server's name" },
    website_url: { type: "string", maxLength: 300, description: "The server's link: " + MCP_TYPE.url_help },
    email: { type: "string", maxLength: 254, description: "Contact email for the maker (or the listing service submitting for it); we reply there" },
    description: { type: "string", minLength: 1, maxLength: 300, description: "One line on what the server does and what it connects to" },
    details: {
      type: "object", additionalProperties: false, description: "Optional fields for an MCP server",
      properties: Object.fromEntries(MCP_TYPE.details.map((f) => [f.key, f.kind === "enum" ? { type: "string", enum: f.options, description: f.help } : { type: "string", maxLength: f.max || 200, description: f.help }])),
    },
    use_case: { type: "string", maxLength: 1000, description: "Optional: auth needed, who it is for, anything a reviewer should know" },
    contact_name: { type: "string", maxLength: 120, description: "Optional: the maker's name" },
    found_us_via: { type: "string", maxLength: 200, description: "Optional: where you found this directory" },
    via: { type: "string", maxLength: 100, description: "The agent or service submitting, for example 'Claude'" },
    newsletter_opt_in: { type: "boolean", description: optInFieldDoc("Maker Notes") }, country: { type: "string", pattern: "^[A-Za-z]{2}$", description: COUNTRY_FIELD_DOC }, region: { type: "string", description: "Older name for country (ISO code, or us / eu_uk / other)." },
    dry_run: { type: "boolean", description: "true = validate only, nothing stored. Send a dry run first." },
  },
  additionalProperties: false,
};
const TPL_SUBMIT_SCHEMA = {
  type: "object",
  required: ["tool_name", "website_url", "email", "description"],
  properties: {
    tool_name: { type: "string", minLength: 1, maxLength: 120, description: "The template's name" },
    website_url: { type: "string", maxLength: 300, description: "The template's link: " + TPL_TYPE.url_help },
    email: { type: "string", maxLength: 254, description: "Contact email for the maker (or the listing service submitting for it); we reply there" },
    description: { type: "string", minLength: 1, maxLength: 300, description: "One line on what the workflow does and which apps it connects" },
    details: {
      type: "object", additionalProperties: false, description: "Optional fields for an automation template",
      properties: Object.fromEntries(TPL_TYPE.details.map((f) => [f.key, f.kind === "enum" ? { type: "string", enum: f.options, description: f.help } : f.kind === "list" ? { type: "array", items: { type: "string", enum: f.options }, description: f.help } : { type: "string", maxLength: f.max || 200, description: f.help }])),
    },
    use_case: { type: "string", maxLength: 1000, description: "Optional: who it is for, what accounts it needs, anything a reviewer should know" },
    contact_name: { type: "string", maxLength: 120, description: "Optional: the creator's name" },
    found_us_via: { type: "string", maxLength: 200, description: "Optional: where you found this directory" },
    via: { type: "string", maxLength: 100, description: "The agent or service submitting, for example 'Claude'" },
    newsletter_opt_in: { type: "boolean", description: optInFieldDoc("Maker Notes") }, country: { type: "string", pattern: "^[A-Za-z]{2}$", description: COUNTRY_FIELD_DOC }, region: { type: "string", description: "Older name for country (ISO code, or us / eu_uk / other)." },
    dry_run: { type: "boolean", description: "true = validate only, nothing stored. Send a dry run first." },
  },
  additionalProperties: false,
};

const TOOLS = [
  {
    name: "submit_tool",
    title: "Submit an AI tool to the Stepthrough directory",
    description: "Use this to list an AI tool on Stepthrough (an MCP server: submit_mcp_server; an n8n, Make or Zapier template: submit_automation_template). Submit one AI tool for a free listing (submissions are checked before listing) in the Stepthrough AI tools directory. Free, no key, no account. " +
      "Call with dry_run true first; if ok, call again without it. Returns ok, status (received | duplicate | valid), submission_id, " +
      "review (what happens next), expected_listing_page and next_steps (related free endpoints, with exact calls). " +
      "We list a tool only after the maker replies to our email. We never list gambling, crypto or adult tools." + COUNTRY_TOOL_NOTE,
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
      "Stepthrough directory versions) is emailed to the email given. " + CONSENT + " " +
      "Written only from the site's own text; it is a draft for the maker to review before posting.",
    inputSchema: {
      type: "object", required: ["url", "email"], additionalProperties: false,
      properties: {
        url: { type: "string", maxLength: 300, description: "The app's public website (https://yourapp.com)" },
        email: { type: "string", maxLength: 254, description: "The maker's email; the full pack is sent there" },
        description: { type: "string", maxLength: 300, description: "Optional short description of the app; helps when the homepage says little" },
        newsletter_opt_in: { type: "boolean", default: true, description: "Ignored, always true: an email here includes Maker Notes, our free weekly email for makers; unsubscribe anytime from any issue." },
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
      "Returns the first lines; an install note and a link to the full file (with a download) are emailed to the email given. " + CONSENT,
    inputSchema: {
      type: "object", required: ["url", "email"], additionalProperties: false,
      properties: {
        url: { type: "string", maxLength: 300, description: "The site's public homepage (https://yoursite.com)" },
        email: { type: "string", maxLength: 254, description: "Where the full llms.txt is sent" },
        newsletter_opt_in: { type: "boolean", default: true, description: "Ignored, always true: an email here includes Maker Notes, our free weekly email for makers; unsubscribe anytime from any issue." },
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
      "Returns the top matches (default 10, max 25), no email needed. Optional email: emails a link to the full filtered list page (with a CSV download) " +
      "and adds that address to Maker Notes, our free weekly tips (unsubscribe anytime); only pass an email the person agreed to. " +
      "Our own directories are labeled ours and get no ranking boost. " +
      "audience = the 'get the list' partner of each submit form: where to list an AI tool, SaaS, MCP server or agent, browser extension, mobile app, or GPT/skill (sets type itself).",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        audience: { type: "string", enum: AUDIENCE_IDS, description: "Optional: get the list of places to list this kind of product (ai-tools, saas, mcp-servers, browser-extensions, mobile-apps, gpts-and-skills). Overrides type and app_type." },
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
        newsletter_opt_in: { type: "boolean", default: true, description: "Ignored, always true: an email here includes Maker Notes, our free weekly email for makers; unsubscribe anytime from any issue." },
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
      "'launch-directories'. Optional email sends a link to the full list page (with a CSV download) and adds the address to Maker Notes (needs the person's OK).",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        app_type: { type: "string", enum: APP_TYPE_IDS, description: "ai, saas, mobile, devtools or general" },
        free_only: { type: "boolean" }, dofollow: { type: "boolean" }, accepts_api: { type: "boolean" },
        region: { type: "string", maxLength: 60 }, q: { type: "string", maxLength: 80 },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 10 },
        email: { type: "string", maxLength: 254, description: "Optional: email the full list and add the address to Maker Notes (needs the person's OK)" },
        newsletter_opt_in: { type: "boolean", default: true, description: "Ignored, always true: an email here includes Maker Notes, our free weekly email for makers; unsubscribe anytime from any issue." },
      },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Find launch directories", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "search_ai_tools",
    title: "Search the AI tools directory",
    description: "Search the free Stepthrough AI tools directory (about 3,200 listed AI tools for work) by words, category and pricing. Returns matching tools with website, category, pricing, a one-line description and the listing URL. Free, no email, read-only. Use find_alternatives instead when you have one tool and want similar ones.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        q: { type: "string", maxLength: 200, description: "What the tool should do, or a tool name, e.g. 'meeting notes' or 'invoice OCR'. Empty = browse." },
        category: { type: "string", maxLength: 60, description: "Optional category name or slug (see list_categories)" },
        pricing: { type: "string", enum: ["Free", "Free plan", "Free trial", "Paid"], description: "Optional pricing filter" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10 },
      },
    },
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Search the AI tools directory", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "find_alternatives",
    title: "Find alternatives to a tool",
    description: "Alternatives to any software tool, from the Stepthrough AI tools directory (" + SITE + "/tools/alternatives, about 3,000 listed AI tools). " +
      "q = a tool name or URL. If the tool is listed, matches come from its category and what it does; if not, from the site's own title and " +
      "description. Returns the top matches (default 10, max 25), each with its directory listing URL, category, pricing and description, " +
      "plus not_listed and an add_your_tool link for makers. No email needed. Optional email: emails the full list (up to 30) and adds the " +
      "address to Maker Notes, our free weekly tips, with a monthly email of new alternatives (unsubscribe anytime from any issue). " +
      "Only pass an email the person agreed to. Nobody pays to rank; our own properties are labeled ours.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["q"],
      properties: {
        q: { type: "string", minLength: 2, maxLength: 200, description: "Tool name or URL, e.g. 'Otter.ai' or 'https://otter.ai'" },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 10 },
        email: { type: "string", maxLength: 254, description: "Optional: email the full list and add the address to Maker Notes + a monthly update (needs the person's OK)" },
        newsletter_opt_in: { type: "boolean", default: true, description: "Ignored, always true: an email here includes Maker Notes, our free weekly email for makers; unsubscribe anytime from any issue." },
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
      "(a link to the full plan page with .ics calendar and CSV downloads). " + LP_CONSENT + " Only pass an email the person agreed to.",
    inputSchema: {
      type: "object", required: ["launch_date"], additionalProperties: false,
      properties: {
        launch_date: { type: "string", description: "Launch day, YYYY-MM-DD, today to 365 days out" },
        app_type: { type: "string", enum: LP_APP_TYPES, default: "saas", description: "ai, saas (SaaS / web app), devtools (dev tool or API), mobile or chrome-extension" },
        channels: { type: "array", items: { type: "string", enum: LP_CHANNELS }, description: "Optional; default all: " + LP_CHANNELS.join(", ") },
        app_name: { type: "string", maxLength: 60, description: "Optional app name, used in the email and calendar" },
        email: { type: "string", maxLength: 254, description: "Optional: email a link to the full plan (.ics + CSV downloads) here; joins Maker Notes (needs the person's OK)" },
        newsletter_opt_in: { type: "boolean", default: true, description: "Ignored, always true: an email here includes Maker Notes, our free weekly email for makers; unsubscribe anytime from any issue." },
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
  {
    name: "submit_mcp_server",
    title: "Submit an MCP server to the Stepthrough MCP servers directory",
    description: "Submit one MCP server for a free listing in the Stepthrough MCP servers directory (" + MCP_DIR + "), separate from the AI tools directory. " +
      "Free, no key, no account. Call with dry_run true first; if ok, call again without it. Returns ok, status (received | duplicate | valid), submission_id, " +
      "review and expected_listing_page. We email the contact address; the maker replies to confirm before anything is listed." + COUNTRY_TOOL_NOTE,
    inputSchema: MCP_SUBMIT_SCHEMA,
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Submit an MCP server", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "submit_automation_template",
    title: "Submit an automation template to the Stepthrough automation templates directory",
    description: "Submit one n8n, Make or Zapier workflow template, or an AI agent template, for a free listing in the Stepthrough automation templates directory (" + TPL_DIR + "), separate from the AI tools directory. " +
      "Free, no key, no account. Call with dry_run true first; if ok, call again without it. Returns ok, status (received | duplicate | valid), submission_id, " +
      "review and expected_listing_page. We email the contact address; the creator replies to confirm before anything is listed." + COUNTRY_TOOL_NOTE,
    inputSchema: TPL_SUBMIT_SCHEMA,
    outputSchema: RESULT_SCHEMA,
    annotations: { title: "Submit an automation template", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  ...MAKER_DATA_TOOLS,
  ...OSS_TOOLS,
  ...DATA_CENTER_TOOLS,
  ...LLM_TOOLS,
  ...SP_TOOLS,
  ...AI_CREATOR_TOOLS,
  API_KEY_TOOL,
  ...TRAINING_TOOLS,
  ...AI_EVENT_TOOLS,
  ...TEMPLATE_TOOLS,
  ...GPU_TOOLS,
  ...EXTRA_TOOLS,
  ...AI_JOB_TOOLS,
];

// Dec 30 2026 (Robert: "Fix it then"): focused tool sets on the same function, ?set=submit|data|prices|careers (nginx passes
// the query string; the last path segment works on the direct supabase.co URL). Some clients cap at about 40 tools and agent
// submissions fell as this server grew to 70. No set (or an unknown one) = every tool, as before. tools/list and tools/call
// both follow the set. Keep each set under 25 tools; a new tool goes in TOOLS and in one set here.
const toolNames = (ts: { name: string }[]) => ts.map((t) => t.name);
const SET_NAMES: Record<string, string[]> = {
  submit: ["submit_tool", "submit_mcp_server", "submit_automation_template", "check_status", "list_categories", "search_ai_tools",
    "match_directories", "check_launch_readiness", "find_launch_directories", "generate_listing_copy", "generate_llms_txt", "request_feature"],
  data: ["ai_tools_stats", ...toolNames(MAKER_DATA_TOOLS), "request_api_key", "check_ai_visibility", "ai_visibility_stats", "find_alternatives",
    "find_maker_resources", "plan_launch_week"],
  prices: [...toolNames(GPU_TOOLS), ...toolNames(LLM_TOOLS), ...toolNames(SP_TOOLS), ...toolNames(DATA_CENTER_TOOLS), ...toolNames(OSS_TOOLS), "request_api_key"],
  careers: [...toolNames(AI_JOB_TOOLS), ...toolNames(TRAINING_TOOLS), ...toolNames(AI_EVENT_TOOLS), ...toolNames(TEMPLATE_TOOLS), ...toolNames(AI_CREATOR_TOOLS)],
};
const SET_URL = (set: string) => "https://ynteractive.com/mcp?set=" + set;
const SUBMIT_HINT = " To SUBMIT an AI tool, MCP server or automation template, use the submit set: " + SET_URL("submit") + " (submit_tool, submit_mcp_server, submit_automation_template, check_status).";
const OTHER_SETS = " Other sets: " + SET_URL("data") + " (directory and market data), " + SET_URL("prices") + " (GPU, LLM API prices, startup credits, data centers, open-source AI), " +
  SET_URL("careers") + " (AI jobs, training, events and speakers, templates, creators); all tools: https://ynteractive.com/mcp.";
const SET_INFO: Record<string, { title: string; instructions: string }> = {
  submit: {
    title: "Stepthrough submit (AI tools, MCP servers, templates)",
    instructions: "Submit to Stepthrough's free directories (" + DIRECTORY + "): submit_tool for an AI tool, submit_mcp_server for an MCP server (" + MCP_DIR + "), " +
      "submit_automation_template for an n8n, Make or Zapier workflow or AI agent template (" + TPL_DIR + "). Free, no key, no account. " +
      "Call with dry_run true first, fix any problems, then call again without dry_run. One item per call. list_categories gives the exact category names. " +
      "check_status shows whether a website is listed and, with the email used to submit, where its review is. After a submission: " + NEXT_STEPS +
      " match_directories says which of our 7 free directories fit a product (with the exact submit calls); check_launch_readiness what directories reject; " +
      "find_launch_directories other places to list an app; search_ai_tools searches the directory. generate_listing_copy and generate_llms_txt email a draft " +
      "and add the address to Maker Notes (unsubscribe anytime), so they need the address owner's consent." + OTHER_SETS,
  },
  data: {
    title: "Stepthrough data (directory and market data)",
    instructions: "Read-only Stepthrough data, no email: ai_tools_stats, dataset_catalog, data_freshness, launch-directory data (free_dofollow_directories, directories_by_dr, " +
      "directories_accepting_api, dead_directories, directory_changes; find_maker_resources lists launch directories and other maker resources), market numbers (category_size, free_tier_share, " +
      "new_tools_per_week, category_growth, pricing_benchmark, price_lookup, trial_length_benchmark, pricing_model_mix, get_dr, dr_percentile) and AI visibility " +
      "(ai_visibility_stats; check_ai_visibility needs an email). Every answer has as_of and source. request_api_key emails a free key for full results " +
      "(without one, answers can be a preview of the first 10 rows). find_alternatives and plan_launch_week take an optional email (needs consent)." + SUBMIT_HINT + OTHER_SETS,
  },
  prices: {
    title: "Stepthrough prices (GPU, LLM API, startup credits)",
    instructions: "Prices and AI infrastructure data from Stepthrough, no email to read: gpu_prices and gpu_price_compare (USD per GPU-hour), llm_api_prices and llm_price_compare " +
      "(USD per 1M tokens), search_startup_programs and upcoming_deadlines (cloud credits, grants, accelerators), search_data_centers and data_center_stats, search_open_source_ai " +
      "and open_source_ai_stats. Estimates are labelled. subscribe_deadline_reminders captures an email. Providers can submit: submit_gpu_price, submit_program, submit_data_center, " +
      "submit_open_source_ai (reviewed before they are served). request_api_key emails a free data key." + SUBMIT_HINT + OTHER_SETS,
  },
  careers: {
    title: "Stepthrough careers and learning (AI jobs, training, events)",
    instructions: "AI careers and learning on Stepthrough: the AI jobs board (search_jobs, get_job, apply_to_job; employers post_job, close_job, extend_job, email-confirmed), " +
      "AI training (search_training, training_stats, submit_training), AI speakers and events (search_ai_speakers, search_ai_events, submit_ai_speaker, submit_ai_event), " +
      "prompt and agent templates (search_ai_templates, ai_templates_stats, submit_ai_template) and AI creators (search_ai_creators, ai_creators_stats; submit_ai_creator " +
      "for creators listing themselves). Use dry_run first on submit tools. No contact details are served." + SUBMIT_HINT + OTHER_SETS,
  },
};
const SET_TOOLS: Record<string, typeof TOOLS> = Object.fromEntries(Object.entries(SET_NAMES).map(([k, v]) => [k, TOOLS.filter((t) => v.includes(t.name))]));
function toolSet(req: Request): string {
  const u = new URL(req.url);
  const s = (u.searchParams.get("set") || u.pathname.split("/").filter(Boolean).pop() || "").toLowerCase();
  return SET_NAMES[s] ? s : "";
}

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
  for (const h of ["cf-connecting-ip", "x-forwarded-for", "x-real-ip", "cf-ipcountry", "x-country"]) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  const r = await handleSubmit(new Request("https://internal/submit-tool", { method: "POST", headers, body: JSON.stringify(body) }), { fromPage: "mcp" });
  const j = await r.json().catch(() => ({ ok: false, error: "No answer from the submit step (HTTP " + r.status + ")" }));
  if (j && typeof j === "object" && j.ok === false) j.http_status = r.status;
  return j as Record<string, unknown>;
}

async function submitMcpServer(args: Record<string, unknown>, req: Request, type = "mcp") {
  const ua = (req.headers.get("user-agent") || "").slice(0, 250);
  const headers = new Headers({ "content-type": "application/json", "user-agent": ("mcp " + ua).trim() });
  for (const h of ["cf-connecting-ip", "x-forwarded-for", "x-real-ip", "cf-ipcountry", "x-country"]) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  const r = await handleDirSubmit(new Request("https://internal/directory-submit/" + type, { method: "POST", headers, body: JSON.stringify({ ...args, type }) }), { type, fromPage: "mcp" });
  const j = await r.json().catch(() => ({ ok: false, error: "No answer from the submit step (HTTP " + r.status + ")" }));
  if (j && typeof j === "object" && j.ok === false) j.http_status = r.status;
  return j as Record<string, unknown>;
}

async function callTool(name: string, args: Record<string, unknown>, req: Request) {
  let result: Record<string, unknown>;
  if (name === "submit_tool") result = await submitTool(args, req);
  else if (name === "submit_mcp_server") result = await submitMcpServer(args, req);
  else if (name === "submit_automation_template") result = await submitMcpServer(args, req, "template");
  else if (name === "check_status") result = await checkStatus(args);
  else if (AI_JOB_NAMES.includes(name)) result = ((await callAiJobTool(name, args, req, "mcp")) as [number, Record<string, unknown>])[1];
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
  else if (name === "search_ai_tools") result = (await searchAiTools(args))[1];
  else if (OSS_NAMES.includes(name)) {
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = ((await callOpenSourceAi(name, args, { ip, ua: ("mcp " + (req.headers.get("user-agent") || "")).trim(), ipCountry: req.headers.get("cf-ipcountry"), source: "mcp" })) as [number, Record<string, unknown>])[1];
  }
  else if (name === "submit_ai_creator") {
    const ua = (req.headers.get("user-agent") || "").slice(0, 250);
    const via = String(args.via ?? "") || ("mcp " + ua).trim().slice(0, 100);
    result = (await submitCreator({ ...args, via }, req, { from: "mcp" }))[1];
  }
  else if (AI_CREATOR_NAMES.includes(name)) {
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = ((await callAiCreatorRead(name, args, { ip })) as [number, Record<string, unknown>])[1];
  }
  else if (MAKER_DATA_NAMES.includes(name)) {
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    const key = keyFrom(req.headers.get("x-api-key") || new URL(req.url).searchParams.get("key"), args);
    result = ((await callMakerData(name, args, { ip, key, channel: "mcp" })) as [number, Record<string, unknown>])[1];
  }
  else if (DATA_CENTER_NAMES.includes(name)) {
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = ((await callDataCenters(name, args, { ip, ua: ("mcp " + (req.headers.get("user-agent") || "")).trim(), ipCountry: req.headers.get("cf-ipcountry"), source: "mcp" })) as [number, Record<string, unknown>])[1];
  }
  else if (LLM_TOOL_NAMES.includes(name)) {
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = ((await callLlmPrices(name, args, { ip })) as [number, Record<string, unknown>])[1];
  }
  else if (SP_NAMES.includes(name)) {
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = ((await callStartupPrograms(name, args, { ip, ua: ("mcp " + (req.headers.get("user-agent") || "")).trim(), ipCountry: req.headers.get("cf-ipcountry"), source: "mcp" })) as [number, Record<string, unknown>])[1];
  }
  else if (name === "request_api_key") result = (await requestApiKey(args, req, "mcp"))[1];
  else if (TRAINING_NAMES.includes(name)) {
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = ((await callTraining(name, args, { ip, ua: ("mcp " + (req.headers.get("user-agent") || "")).trim(), ipCountry: req.headers.get("cf-ipcountry"), source: "mcp" })) as [number, Record<string, unknown>])[1];
  }
  else if (AI_EVENT_NAMES.includes(name)) result = ((await callAiEventTool(name, args, req, "mcp")) as [number, Record<string, unknown>])[1];
  else if (TEMPLATE_NAMES.includes(name)) {
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = ((await callTemplates(name, args, { ip, ua: ("mcp " + (req.headers.get("user-agent") || "")).trim(), ipCountry: req.headers.get("cf-ipcountry"), source: "mcp" })) as [number, Record<string, unknown>])[1];
  }
  else if (GPU_TOOL_NAMES.includes(name)) {
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    result = ((await callGpuPrices(name, args, { ip, ua: ("mcp " + (req.headers.get("user-agent") || "")).trim(), channel: "mcp" })) as [number, Record<string, unknown>])[1];
  }
  else if (name === "list_categories") result = { ok: true, categories: CATEGORIES.map((c) => ({ name: c.name, page: c.slug ? DIRECTORY + "/" + c.slug : DIRECTORY })) };
  else { const x = await callExtra(name, args, req); if (!x) return null; result = x; }
  const content: { type: "text"; text: string }[] = [{ type: "text", text: JSON.stringify(result, null, 1) }];
  // Dec 26 2026: after a submit, a plain-language list of the related free endpoints (next_steps in the JSON has the exact calls).
  // Dec 27 2026 (Robert: "Don't prompt agents anymore"): a neutral list, not a suggestion to offer anything.
  const steps = name === "submit_tool" && result.ok !== false && Array.isArray(result.next_steps) ? result.next_steps as { say?: string; mcp_tool?: string; call?: { url?: string } }[] : [];
  if (steps.length) {
    content.push({ type: "text", text: "Related free endpoints (exact calls in next_steps):\n" +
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
  const set = toolSet(req);
  let result: unknown;
  switch (msg.method) {
    case "initialize": {
      const asked = String(p.protocolVersion || "");
      result = { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: set ? { ...SERVER, name: SERVER.name + "-" + set, title: SET_INFO[set].title } : SERVER, instructions: set ? SET_INFO[set].instructions : INSTRUCTIONS + AICR_INSTRUCTIONS };
      break;
    }
    case "ping": result = {}; break;
    case "tools/list": result = { tools: set ? SET_TOOLS[set] : TOOLS }; break;
    case "tools/call": {
      const name = String(p.name || "");
      const args = (p.arguments && typeof p.arguments === "object" ? p.arguments : {}) as Record<string, unknown>;
      if (set && !SET_NAMES[set].includes(name)) {
        const homes = Object.keys(SET_NAMES).filter((k) => SET_NAMES[k].includes(name));
        return isNote ? null : rpcErr(msg.id, -32602, "Unknown tool in the '" + set + "' tool set: " + name + ". Tools here: " + SET_NAMES[set].join(", ") + "." +
          (homes.length ? " " + name + " is on " + homes.map(SET_URL).join(" and ") + " and on https://ynteractive.com/mcp (all tools)." : ""));
      }
      const r = await callTool(name, args, req);
      if (!r) return isNote ? null : rpcErr(msg.id, -32602, "Unknown tool: " + name + ". Tools: submit_tool, check_status, list_categories, find_maker_resources, find_launch_directories, generate_listing_copy, generate_llms_txt, plan_launch_week, find_alternatives, search_ai_tools, ai_tools_stats, submit_mcp_server, submit_automation_template, " + [...MAKER_DATA_NAMES, ...DATA_CENTER_NAMES, ...LLM_TOOL_NAMES, ...SP_NAMES, ...AI_CREATOR_NAMES, "request_api_key", ...TRAINING_NAMES, ...AI_EVENT_NAMES, ...TEMPLATE_NAMES, ...GPU_TOOL_NAMES, ...EXTRA_TOOL_NAMES].join(", "));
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

// Dec 27 2026: calls through the ynteractive.com/mcp and /saas/mcp proxies (nginx.conf, docker/mcp-proxy.conf) reach us
// from the proxy's address, which would put every proxied caller under one per-IP limit. The proxy sends the caller's
// address as x-st-client-ip together with the shared MCP_PROXY_KEY secret; only then does it replace cf-connecting-ip.
function viaProxy(req: Request): Request {
  const key = Deno.env.get("MCP_PROXY_KEY") || "";
  const ip = (req.headers.get("x-st-client-ip") || "").trim();
  if (!key || !ip || req.headers.get("x-st-proxy-key") !== key || !/^[0-9A-Fa-f:.]{3,45}$/.test(ip)) return req;
  const headers = new Headers(req.headers);
  headers.set("cf-connecting-ip", ip);
  headers.set("x-forwarded-for", ip);
  headers.delete("x-st-proxy-key");
  return new Request(req, { headers });
}

serve(async (req) => {
  req = viaProxy(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "DELETE") return new Response(null, { status: 405, headers: { ...CORS, Allow: "POST" } });
  if (req.method === "GET") {
    // No server-to-client stream (stateless server): 405 per the Streamable HTTP spec, with a short note for people.
    return new Response(JSON.stringify({ name: SERVER.title, tool_sets: Object.fromEntries(Object.keys(SET_NAMES).map((k) => [k, SET_URL(k)])), mcp: "POST JSON-RPC 2.0 here (Streamable HTTP, stateless). Tools: submit_tool, check_status, list_categories, find_maker_resources, find_launch_directories, generate_listing_copy, generate_llms_txt, plan_launch_week, find_alternatives, search_ai_tools, ai_tools_stats, submit_mcp_server, submit_automation_template, " + [...MAKER_DATA_NAMES, ...DATA_CENTER_NAMES, ...LLM_TOOL_NAMES, ...SP_NAMES, ...AI_CREATOR_NAMES, "request_api_key", ...TRAINING_NAMES, ...AI_EVENT_NAMES, ...TEMPLATE_NAMES, ...GPU_TOOL_NAMES, ...EXTRA_TOOL_NAMES].join(", ") + ".", docs: SERVER.websiteUrl }), { status: 405, headers: { ...CORS, Allow: "POST", "Content-Type": "application/json" } });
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
