# Stepthrough MCP server: AI tools directory + free maker and AI data

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-rbreen983-stepthrough-mcp-2e473206/badge.svg)](https://www.tensorblock.co/mcp/servers/github-rbreen983-stepthrough-mcp-2e473206)

**To submit an AI tool, MCP server or automation template, connect `https://ynteractive.com/mcp?set=submit`** (14 tools).

## Tool sets

Some clients (Cursor, for one) cap the number of tools at about 40, and agents pick tools more reliably from a short list.
The same server serves focused sets by query string. Each is its own MCP Registry entry:

| Set | URL | Tools | Registry name |
| --- | --- | --- | --- |
| submit | `https://ynteractive.com/mcp?set=submit` | 14: `submit_tool`, `submit_mcp_server`, `submit_automation_template`, `submit_ai_newsletter_podcast`, `submit_guest_post_site`, `check_status`, `list_categories`, `search_ai_tools`, `match_directories`, `check_launch_readiness`, `find_launch_directories`, `generate_listing_copy`, `generate_llms_txt`, `request_feature` | `io.github.rbreen983/stepthrough-mcp` (2.0.0+) |
| data | `https://ynteractive.com/mcp?set=data` | 26: directory and market data, launch-directory data, AI newsletters and guest post sites, AI visibility, `request_api_key` | `io.github.rbreen983/stepthrough-data-mcp` |
| prices | `https://ynteractive.com/mcp?set=prices` | 16: GPU and LLM API prices, startup credits and grants, AI data centers, open-source AI | `io.github.rbreen983/stepthrough-prices-mcp` |
| careers | `https://ynteractive.com/mcp?set=careers` | 19: AI jobs, training, events and speakers, prompt and agent templates, AI creators | `io.github.rbreen983/stepthrough-careers-mcp` |
| all | `https://ynteractive.com/mcp` | 74: every tool below (unchanged; existing configs keep working) | |

A tool called on a set it is not in returns a JSON-RPC error (-32602) that names the set it is on. `tools/list` on any
set is the live list.

## All tools

The full server has 70 tools. An AI agent can submit an AI tool to the free
[Stepthrough AI tools directory](https://ynteractive.com/content/ai-tools) (submissions are checked before listing),
search it, find checked and dated places to launch an app, and read the other Stepthrough datasets: startup credits and
grants, GPU cloud and LLM API prices, AI training, prompt and agent templates, AI creators, AI events and speakers, an AI
jobs board, open-source AI projects and AI data centers. Most datasets also take free submissions from the people they
list.

- **Endpoint:** `https://ynteractive.com/mcp?set=submit` for submitting, the other sets above, or `https://ynteractive.com/mcp` for all tools (the older `https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/mcp` URL keeps working; the new one also works with mcp-remote and the TypeScript/Python SDKs)
- **Transport:** Streamable HTTP (stateless JSON answers; no SSE stream, so `GET` returns 405)
- **Auth:** none. Free, no account. Most tools need no key. The directory data tools marked *(key)* below return a preview
  (the first 10 rows, page 1) without a key; a free data API key by email (`request_api_key`, or
  [ynteractive.com/content/data-api-key](https://ynteractive.com/content/data-api-key)) gives full results and paging.
- **Citing the data:** the stats tools return counts only (no personal data), with an as-of date and the counting method,
  so an answer can cite them. Link to [ynteractive.com/tools/ai-tools-stats](https://ynteractive.com/tools/ai-tools-stats)
  for directory numbers; `dataset_catalog` and `data_freshness` give each dataset's record count, source and check dates.
- **Prefer a form?** People can use [ynteractive.com/content/ai-tools/submit](https://ynteractive.com/content/ai-tools/submit).
  The plain HTTP API is documented at [ynteractive.com/content/ai-tools/submit-api](https://ynteractive.com/content/ai-tools/submit-api).

Every AI tool submission is checked (site reachable, an AI tool, not spam or a duplicate). We email the contact address,
usually within a day or two, and a free listing goes live only after the maker replies to that email. We never list
gambling, crypto or adult tools. Submissions to the other lists are reviewed or confirmed by email before they show.

Tools that email a result only do so to an address the person gave. Some of them also add that address to Maker Notes,
our free weekly email (unsubscribe in one click); each tool's description says when, and how to decline.

## What it offers

The live list is always `tools/list`. Grouped by product:

**AI tools directory**
`submit_tool`, `check_status`, `list_categories`, `search_ai_tools`, `find_alternatives`, `submit_mcp_server`,
`submit_automation_template`

**Launch help for any app (AI, SaaS, mobile, dev tools)**
`find_launch_directories`, `find_maker_resources` (11 checked and dated lists: launch directories, grants, cloud credits,
startup perks, accelerators, hackathons, newsletters and podcasts, communities, GitHub awesome lists, integration
marketplaces, events), `match_directories`, `check_launch_readiness`, `plan_launch_week`, `generate_listing_copy`,
`generate_llms_txt`

**Launch directory data** *(key)*
`free_dofollow_directories`, `directories_by_dr`, `directories_accepting_api`, `dead_directories`, `directory_changes`

**AI tools directory stats and pricing data**
`ai_tools_stats`; *(key)*: `category_size`, `free_tier_share`, `new_tools_per_week`, `category_growth`,
`pricing_benchmark`, `price_lookup`, `trial_length_benchmark`, `pricing_model_mix`, `get_dr`, `dr_percentile`

**Dataset info and data API key**
`dataset_catalog`, `data_freshness`, `request_api_key`, `request_feature`

**AI visibility check**
`check_ai_visibility` (reads a site's public homepage, robots.txt and llms.txt), `ai_visibility_stats`

**Startup credits, grants and accelerators**
`search_startup_programs`, `upcoming_deadlines`, `subscribe_deadline_reminders`, `submit_program`

**GPU cloud prices**
`gpu_prices`, `gpu_price_compare`, `submit_gpu_price`

**LLM API prices**
`llm_api_prices`, `llm_price_compare`

**AI training**
`search_training`, `training_stats`, `submit_training`

**Prompt and agent templates**
`search_ai_templates`, `ai_templates_stats`, `submit_ai_template`

**AI creators and educators**
`search_ai_creators`, `ai_creators_stats`, `submit_ai_creator`

**AI events and speakers**
`search_ai_events`, `search_ai_speakers`, `submit_ai_event`, `submit_ai_speaker`

**AI jobs board**
`search_jobs`, `get_job`, `apply_to_job`, `post_job`, `close_job`, `extend_job`

**Open-source AI projects**
`search_open_source_ai`, `open_source_ai_stats`, `submit_open_source_ai`

**AI data centers**
`search_data_centers`, `data_center_stats`, `submit_data_center`

The sections under [Tool details](#tool-details) document the original directory and launch tools in full. For every
other tool, the input schema and description in `tools/list` are the reference.

## Try it on Glama

This server is listed on [Glama](https://glama.ai/mcp/servers/rbreen983/stepthrough-mcp), where you can browse its
tools, check its quality score and test it online with the [MCP Inspector](https://glama.ai/mcp/inspector) before you
connect it.

## Connect

### Claude Code

```bash
claude mcp add --transport http stepthrough-submit "https://ynteractive.com/mcp?set=submit"
```

### Claude Desktop / claude.ai

Settings > Connectors > Add custom connector, then paste the endpoint URL. No OAuth or key is needed.

Or, in `claude_desktop_config.json`, through the `mcp-remote` bridge:

```json
{
  "mcpServers": {
    "stepthrough-submit": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://ynteractive.com/mcp?set=submit"]
    }
  }
}
```

### Cursor

`~/.cursor/mcp.json` (or `.cursor/mcp.json` in a project):

```json
{
  "mcpServers": {
    "stepthrough-submit": {
      "url": "https://ynteractive.com/mcp?set=submit"
    }
  }
}
```

### VS Code (Copilot agent mode)

`.vscode/mcp.json`:

```json
{
  "servers": {
    "stepthrough-submit": {
      "type": "http",
      "url": "https://ynteractive.com/mcp?set=submit"
    }
  }
}
```

### Windsurf

`~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "stepthrough-submit": {
      "serverUrl": "https://ynteractive.com/mcp?set=submit"
    }
  }
}
```

### Any other client

Point any MCP client that supports Streamable HTTP at the endpoint URL. Clients that only speak stdio can use
`npx -y mcp-remote <endpoint>`.

## Tool details

All tools return JSON in `structuredContent` (and the same JSON as text in `content`). `isError` is true when
`ok` is false.

### `submit_tool`

Submit one AI tool for a free listing. Call it with `dry_run: true` first, fix any problems, then call it again without
`dry_run`.

| Input | Type | Required | Notes |
| --- | --- | --- | --- |
| `tool_name` | string | yes | 1-120 characters |
| `website_url` | string | yes | The tool's official site, `https://...` |
| `email` | string | yes | Contact at the maker (or the listing service submitting for them); we reply there |
| `description` | string | yes | 1-300 characters: one line on what the tool does for someone at work |
| `category` | string | no | One of the names from `list_categories`; default `Other` |
| `use_case` | string | no | Up to 1000 characters: a work task you would like the free lesson to teach |
| `contact_name` | string | no | The maker's name |
| `phone` | string | no | Never shared or sold |
| `via` | string | no | The agent or service submitting, for example `Claude` |
| `dry_run` | boolean | no | `true` = validate only; nothing is stored and no email is sent |

Output: `ok`, `status` (`valid` for a dry run, `received`, or `duplicate` if we already have the site from the last 90
days), `message`, `review` (what happens next), `expected_listing_page`, and for a stored submission `submission_id`
and `check_status`. A failed check returns `ok: false`, `error`, `problems` (a list) and `http_status`.

Limits: 3 submissions an hour per email address, 25 a day per company email domain, 20 an hour and 60 a day per IP.

### `check_status`

| Input | Type | Required | Notes |
| --- | --- | --- | --- |
| `website_url` | string | yes | The tool's website |
| `email` | string | no | The email used to submit; needed to see the review stage |

Output: `ok`, `website`, `listed` (true/false), `listing_url` and `listed_as` when listed, and `submission`: either a
note, or `{ submission_id, submitted, stage }` when the email matches a submission. Without the matching email nothing
about a submission is shown.

### `list_categories`

No inputs. Output: `ok` and `categories`, a list of `{ name, page }`, for example
`{ "name": "Sales & CRM", "page": "https://ynteractive.com/content/ai-tools/sales-crm" }`.

### `find_maker_resources`

Checked and dated resources for makers of any app (AI, SaaS, mobile, dev tools). No email needed for the top matches.

| Input | Type | Required | Notes |
| --- | --- | --- | --- |
| `type` | string | no | `launch-directories` (default), `grants`, `cloud-credits`, `startup-perks`, `accelerators`, `hackathons`, `newsletters-podcasts`, `communities`, `awesome-lists`, `integration-marketplaces`, `events` |
| `app_type` | string | no | `ai`, `saas`, `mobile`, `devtools` or `general` |
| `free_only`, `dofollow`, `accepts_api` | boolean | no | Filters |
| `region`, `deadline_after`, `q` | string | no | Region or language; YYYY-MM-DD; text search |
| `limit` | integer | no | 1-25, default 10 |
| `email` | string | no | Emails the full list (CSV + checklist) and adds the address to Maker Notes, our free weekly tips (unsubscribe anytime). Only pass an email the person agreed to. |

Output: `ok`, `total_matches`, `results` (name, submit_url, cost, price, deadline and `deadline_label` ("rolling / check
site" when none is posted), region, eligibility, dofollow, Ahrefs `dr`, `accepts_api`, `ours`, `last_verified`), `sort`,
`page` and `report_outdated`. Launch directories run by us are marked `ours` and get no ranking boost. The same data is a
plain HTTP API: `GET https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/list-maker-resources?type=launch-directories&app_type=ai`
(pages: [ynteractive.com/tools](https://ynteractive.com/tools); live counts per type:
`GET https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/list-maker-resources/types`).

| `type` | What it lists | Order | Page |
| --- | --- | --- | --- |
| `launch-directories` | Places to submit an app: launch directories, listing sites, marketplaces | fit (see below) | [/tools/where-to-submit](https://ynteractive.com/tools/where-to-submit) |
| `grants` | Grants for makers and startups | soonest deadline | [/tools/startup-grants](https://ynteractive.com/tools/startup-grants) |
| `cloud-credits` | Free cloud and AI credits | name | [/tools/cloud-credits](https://ynteractive.com/tools/cloud-credits) |
| `startup-perks` | Startup perks and discounts | name | [/tools/startup-perks](https://ynteractive.com/tools/startup-perks) |
| `accelerators` | Accelerators and incubators | soonest deadline | [/tools/accelerators](https://ynteractive.com/tools/accelerators) |
| `hackathons` | Hackathons and build challenges | soonest deadline | [/tools/hackathons](https://ynteractive.com/tools/hackathons) |
| `newsletters-podcasts` | Newsletters and podcasts that feature tools (free and paid spots) | name | [/tools/newsletters-podcasts](https://ynteractive.com/tools/newsletters-podcasts) |
| `communities` | Maker communities, with what we found about posting rules | name | [/tools/maker-communities](https://ynteractive.com/tools/maker-communities) |
| `awesome-lists` | GitHub awesome lists that take pull requests | name | [/tools/awesome-lists](https://ynteractive.com/tools/awesome-lists) |
| `integration-marketplaces` | Integration and app marketplaces | fit | [/tools/integration-marketplaces](https://ynteractive.com/tools/integration-marketplaces) |
| `events` | Events and demo days | soonest deadline | [/tools/maker-events](https://ynteractive.com/tools/maker-events) |

Launch directories: places made for the app type alternate with general launch sites; within each, free places with a
dofollow link we saw on a real listing come first, then other dofollow places, then Ahrefs DR. Nobody pays to rank.

### `find_launch_directories`

Alias of `find_maker_resources` with `type` fixed to `launch-directories`: where to submit an app.

### `generate_listing_copy`

Reads the app's public homepage and writes directory-ready listing copy, using only what the site says. Returns the
one-liner (max 60 characters) and short description (max 160). The full pack (long description of about 80 words,
3-5 categories, 5 tags, who it's for, and versions for Product Hunt, G2-style review sites and the Stepthrough AI tools
directory) is emailed.

| Input | Type | Required | Notes |
| --- | --- | --- | --- |
| `url` | string | yes | The app's public website |
| `email` | string | yes | Where the full pack is sent. Only pass an email the person agreed to. |
| `description` | string | no | Short description (max 300) when the homepage says little |
| `newsletter_opt_in` | boolean | no | Default `true`: also join Maker Notes, our free weekly tips (unsubscribe anytime). `false` = results only. |
| `via` | string | no | The agent or service calling |

Plain HTTP: `POST https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/listing-copy` (page:
[ynteractive.com/tools/listing-copy](https://ynteractive.com/tools/listing-copy)).

Example:

```json
{"name":"generate_listing_copy","arguments":{"url":"https://example.com","email":"founder@example.com","via":"Claude"}}
```

### `generate_llms_txt`

Reads the site's homepage, robots.txt and sitemap and writes an llms.txt in the [llmstxt.org](https://llmstxt.org)
format. Every link in it is a page found on the site. Returns the first lines (`preview`, `total_lines`); the full file
(attached) and an install note are emailed. Inputs: `url`, `email` (required), `newsletter_opt_in`, `via`, as above.

Plain HTTP: `POST https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/llms-txt-generator` (page:
[ynteractive.com/tools/llms-txt-generator](https://ynteractive.com/tools/llms-txt-generator)).

Example:

```json
{"name":"generate_llms_txt","arguments":{"url":"https://example.com","email":"founder@example.com","newsletter_opt_in":false}}
```

Both generators: only public http(s) sites (private and internal addresses are refused), 5 runs per IP an hour and
4 per email a day.

### `ai_tools_stats`

Aggregate stats from the Stepthrough AI tools directory, read-only, no email: listed AI tools by category, pricing model
(free / freemium / paid) and Ahrefs Domain Rating band; unique tool submissions per week since Nov 15, 2026; the share
submitted by AI agents or the API vs the web form; top agent clients; fastest-growing categories; how makers heard about
the directory; median days from submission to listing; and the counting methods (tests, declined entries and repeat
domains removed). Counts only, no personal data. Input: `part` = `all` (default), `directory` or `submissions`.
Cite with a link to [ynteractive.com/tools/ai-tools-stats](https://ynteractive.com/tools/ai-tools-stats).

Plain HTTP: `GET https://jlofvdsritonrhigsqjf.supabase.co/functions/v1/ai-tools-stats` (no key; static copy at
[ynteractive.com/tools/ai-tools-stats.json](https://ynteractive.com/tools/ai-tools-stats.json)).

Example:

```json
{"name":"ai_tools_stats","arguments":{"part":"submissions"}}
```

## Example call

```bash
# 1. List the tools
curl -s https://ynteractive.com/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# 2. Dry run a submission (nothing is stored)
curl -s https://ynteractive.com/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"submit_tool","arguments":{
        "tool_name":"Example Tool","website_url":"https://example.com","email":"founder@example.com",
        "description":"Drafts follow-up emails from meeting notes","category":"Email & inbox","dry_run":true}}}'
```

The dry run answers:

```json
{ "ok": true, "dry_run": true, "status": "valid",
  "message": "Valid. Nothing was stored and no email was sent. Send the same request without dry_run to submit." }
```

Send the same call without `"dry_run":true` to submit for real.

### Find grants, credits and launch places

```bash
# Grants for an AI startup, skipping deadlines that have passed (top 5, no email)
curl -s https://ynteractive.com/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"find_maker_resources","arguments":{
        "type":"grants","app_type":"ai","deadline_after":"2027-01-01","limit":5}}}'

# Free launch directories for a SaaS app with a verified dofollow link
curl -s https://ynteractive.com/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"find_launch_directories","arguments":{
        "app_type":"saas","free_only":true,"dofollow":true}}}'

# GitHub awesome lists for an MCP server
curl -s https://ynteractive.com/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"find_maker_resources","arguments":{
        "type":"awesome-lists","app_type":"devtools","q":"mcp"}}}'
```

Each answer has `total_matches` and the top `results`. Add `"email"` only when the person asked for the full list: we
email it (CSV + checklist) and add the address to Maker Notes, our free weekly tips (unsubscribe anytime).

### Directory stats

```bash
# Submission numbers: weekly counts, channels, agent clients, growing categories
curl -s https://ynteractive.com/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"ai_tools_stats","arguments":{"part":"submissions"}}}'
```

Ready-made agent skills that use these tools (launch checklist, grants and credits, awesome lists):
[rbreen983/stepthrough-skills](https://github.com/rbreen983/stepthrough-skills).

## Source

`supabase/functions/` holds the Deno source of the live Supabase Edge Functions:

- `mcp/index.ts`: the MCP server (JSON-RPC 2.0 over Streamable HTTP)
- `list-maker-resources/handler.ts`: filters, ranking, the emailed list and the Maker Notes opt-in (also behind the plain HTTP list API)
- `_shared/maker-gen.ts`: the two generators (site reading, URL safety, the model call, the emailed result, the Maker Notes opt-in)
- `ai-tools-stats/handler.ts`: the stats (build snapshot + live `ai_tools_submission_stats()`, see `supabase/ai-tools-stats.sql`) and the report opt-in
- `submit-tool/handler.ts`: the shared validation, dedupe and rate limits (also behind the plain HTTP submit API)
- `_shared/`: category list and small helpers. `_shared/ops/*` are trimmed copies of private helper modules.

`mcp/index.ts` is synced from the live server and imports more `_shared` modules (the newer datasets, jobs, API keys)
that are not mirrored here, so this folder documents the code rather than deploying as is.

To run your own copy, create a `tool_submissions` table, then
`supabase functions deploy mcp --no-verify-jwt`. The service role key comes from the Supabase function environment and
is never stored in this repo.

## Registry

`server.json` follows the official MCP registry format (`io.github.rbreen983/stepthrough-mcp`, the submit set from
2.0.0). `servers/data`, `servers/prices` and `servers/careers` hold the other sets' `server.json`. The
`publish-mcp-registry.yml` workflow publishes every file and skips versions already published.

## License

MIT
