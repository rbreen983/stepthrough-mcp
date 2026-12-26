-- ai_tools_submission_stats() (Dec 26 2026): aggregate-only submission stats behind ynteractive.com/tools/ai-tools-stats,
-- the ai-tools-stats edge function and the MCP tool ai_tools_stats. Returns one jsonb object of counts; no emails, names,
-- domains or per-submitter rows ever leave this function.
-- Counting rules (the page's methods note says the same):
--   * source rows: public.tool_submissions since 2026-11-15 (the day the submission form opened)
--   * removed: test entries (test/qa/dummy names, example.com sites, our own addresses), entries we skipped or declined
--     (status 'skipped': spam, AI-gate declines, undeliverable addresses, already-listed or exclude-list tools),
--     then repeat entries for the same web domain (the first counted entry per domain is kept)
--   * channel: 'mcp' (from_page mcp), 'api' (source api or from_page api), 'email' (relay email), else 'form'
--   * agent client: normalized from the free-text "via" field into a few families; rows that name no agent are not agents
--   * weeks start Monday (UTC)
-- Used by: scripts/ai-tools-stats-load.mjs (writes content/ai-tools-stats.json for the build) and
-- supabase/functions/ai-tools-stats (live). Run: bash sq.sh supabase/ai-tools-stats.sql (idempotent). Service role only.
create or replace function public.ai_tools_submission_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
with raw as (
  select id, created_at, status, source, from_page, via, heard_from,
         lower(regexp_replace(regexp_replace(coalesce(website_url, ''), '^\s*https?://(www\.)?', '', 'i'), '[/?#:].*$', '')) as domain,
         replace(coalesce(category, ''), '&amp;', '&') as category,
         (coalesce(tool_name, '') ~* '(^|\W)(test|qa|dummy)(\W|$)'
           or coalesce(email, '') ~* '(@ynteractive\.com|@example\.(com|org)|\+test|rbreen)'
           or coalesce(website_url, '') ~* 'example\.(com|org)') as is_test
  from tool_submissions
  where created_at >= '2026-11-15'
),
kept as (
  select * from raw where not is_test and coalesce(status, '') <> 'skipped' and domain <> ''
),
uniq as (
  select distinct on (domain) * from kept order by domain, created_at, id
),
b as (
  select u.*,
    case when from_page = 'mcp' then 'mcp'
         when source = 'api' or from_page = 'api' then 'api'
         when from_page = 'email' then 'email'
         else 'form' end as channel,
    case when via is null or btrim(via) = '' then null
         when via ~* 'codex' then 'OpenAI Codex'
         when via ~* 'grok' then 'Grok'
         when via ~* 'claude code' then 'Claude Code'
         when via ~* 'claude' then 'Claude (browser agent and other)'
         when via ~* 'chatgpt|openai dot|^\s*dot\s*$' then 'ChatGPT (incl. agent mode)'
         when via ~* 'headless|automated browser' then 'Headless or automated browser'
         when via ~* '^\s*(curl|node|python-requests)\s*$' then 'Scripts (curl, Node, Python)'
         when via ~* 'agentmail' then 'AgentMail'
         when via ~* 'openbot|xiaowai' then 'OpenBot'
         when via ~* 'orca' then 'Orca'
         when via ~* 'cursor' then 'Cursor'
         when via ~* 'backlink pilot' then 'Backlink Pilot'
         when via ~* 'agent|assistant|bot|relay|automated|outreach|publisher|hermes|z\.ai' then 'Other AI agents'
         else null end as agent_family
  from uniq u
),
c as (
  select b.*,
    -- the directory's 22 categories (supabase/functions/_shared/ai-tool-categories.ts); free-text answers count as Other
    case when category = any (array['Marketing & social', 'Video & avatars', 'Productivity & tasks', 'Image generation', 'Voice & audio',
           'AI agents & agent builders', 'Customer support & chatbots', 'Sales & CRM', 'Research & search', 'Writing & content',
           'Coding & developer', 'Finance & accounting', 'HR & recruiting', 'Design & UI', 'Website & no-code builders',
           'Presentations & docs', 'Meetings & notes', 'Data & spreadsheets', 'LLMs & chat assistants', 'Legal & contracts',
           'Automation & workflows', 'Email & inbox']) then category
         when category ~* '^coding & dev' then 'Coding & developer'
         else 'Other' end as cat,
    (channel in ('api', 'mcp', 'email') or agent_family is not null) as by_agent,
    (date_trunc('week', created_at at time zone 'UTC'))::date as wk
  from b
),
weeks as (
  select wk, count(*) n, count(*) filter (where by_agent) agent_n from c group by wk
),
cat_wow as (
  -- rolling windows: the last 7 days vs the 7 days before them
  select cat,
         count(*) filter (where created_at >= now() - interval '7 days') as last_week,
         count(*) filter (where created_at >= now() - interval '14 days' and created_at < now() - interval '7 days') as week_before
  from c where cat <> 'Other' group by cat
)
select jsonb_build_object(
  'generated_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'from', '2026-11-15',
  'to', to_char(now() at time zone 'UTC', 'YYYY-MM-DD'),
  'raw_entries', (select count(*) from raw),
  'removed', jsonb_build_object(
     'tests', (select count(*) from raw where is_test),
     'skipped_or_declined', (select count(*) from raw where not is_test and coalesce(status, '') = 'skipped'),
     'no_website', (select count(*) from raw where not is_test and coalesce(status, '') <> 'skipped' and domain = ''),
     'repeat_domain', (select count(*) from kept) - (select count(*) from uniq)),
  'unique_tools', (select count(*) from c),
  'by_week', (select coalesce(jsonb_agg(jsonb_build_object('week_start', wk, 'submissions', n, 'by_agent_or_api', agent_n) order by wk), '[]') from weeks),
  'current_week_start', (date_trunc('week', now() at time zone 'UTC'))::date,
  'last_7_days', jsonb_build_object(
     'submissions', (select count(*) from c where created_at >= now() - interval '7 days'),
     'by_agent_or_api', (select count(*) from c where by_agent and created_at >= now() - interval '7 days'),
     'previous_7_days', (select count(*) from c where created_at >= now() - interval '14 days' and created_at < now() - interval '7 days')),
  'by_channel', (select jsonb_object_agg(channel, n) from (select channel, count(*) n from c group by channel) x),
  'agent_or_api', (select count(*) from c where by_agent),
  'form_by_agent', (select count(*) from c where channel = 'form' and agent_family is not null),
  'agent_clients', (select coalesce(jsonb_agg(jsonb_build_object('client', f, 'submissions', n) order by n desc, f), '[]') from (
      select coalesce(agent_family, case when channel in ('api', 'mcp') then 'API client, no agent named' else 'Relay email, no agent named' end) f, count(*) n
      from c where by_agent group by 1) x),
  'categories', (select coalesce(jsonb_agg(jsonb_build_object('category', cat, 'submissions', n) order by n desc, cat), '[]') from (select cat, count(*) n from c group by cat) x),
  'category_growth', (select coalesce(jsonb_agg(jsonb_build_object('category', cat, 'last_week', last_week, 'week_before', week_before, 'change', last_week - week_before) order by last_week - week_before desc, last_week desc, cat), '[]')
      from (select * from cat_wow where last_week - week_before > 0 order by last_week - week_before desc, last_week desc, cat limit 6) x),
  'heard_from', jsonb_build_object(
     'answered', (select count(*) from c where heard_from is not null and heard_from not in ('', 'api')),
     'asked_since', (select to_char(min(created_at) at time zone 'UTC', 'YYYY-MM-DD') from raw where heard_from is not null and heard_from not in ('', 'api')),
     'counted_since_asked', (select count(*) from c where created_at >= (select min(created_at) from raw where heard_from is not null and heard_from not in ('', 'api'))),
     'answers', (select coalesce(jsonb_agg(jsonb_build_object('answer', heard_from, 'submissions', n) order by n desc, heard_from), '[]') from (
        select heard_from, count(*) n from c where heard_from is not null and heard_from not in ('', 'api') group by heard_from) x))
);
$$;

revoke all on function public.ai_tools_submission_stats() from public, anon, authenticated;
grant execute on function public.ai_tools_submission_stats() to service_role;
