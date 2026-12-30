// Maker resources (Dec 26 2026): one config for every dataset type. Read by the build (scripts/maker-resources-pages.mjs:
// /tools hub + one /tools/<slug> page per type), the loader (scripts/maker-resources-load.mjs), the list-maker-resources
// edge function and the MCP tool find_maker_resources. Add a type here, then load its JSON file; its page ships only when
// content/maker-resources-stats.json shows at least MIN_PUBLISH entries with a last_verified date.
// Rules (Robert, Dec 26): no "best"/"#1" claims, no fake counts, ours labeled plainly and never ranked first unfairly,
// every page shows "Last verified <date>" and a "Report an outdated entry" line.

export const MIN_PUBLISH = 15;
export const TOOLS_PATH = '/tools';
export const REPORT_EMAIL = 'rbreen@ynteractive.com';
/** Shown next to every email box; the edge function stores the same words as the consent note. */
export const RESOURCES_CONSENT = "We'll email your full list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.";

export const APP_TYPES = [
  { id: 'ai', label: 'AI tool' },
  { id: 'saas', label: 'SaaS / web app' },
  { id: 'mobile', label: 'Mobile or desktop app' },
  { id: 'devtools', label: 'Dev tool, API, extension or plugin' },
  { id: 'general', label: 'Any other app or startup' },
];
export const APP_TYPE_IDS = APP_TYPES.map((a) => a.id);

// sort: 'fit' = open places before platform-only marketplaces, then free with a verified dofollow link first, then dofollow, then Ahrefs DR (high to low), then name;
//       'deadline' = soonest upcoming deadline first (no deadline / rolling after), then name; 'name' = A-Z.
// source: the newsletter_subscribers.source for a sign-up from this type.
export const RESOURCE_TYPES = [
  {
    type: 'launch-directories', slug: 'where-to-submit', source: 'where-to-submit', sort: 'fit', noun: 'places to submit',
    label: 'Where to submit your app',
    title: 'Where to Submit Your App: Free Launch Directory Finder | Ynteractive',
    h1: 'Where to submit your app',
    description: 'Pick your app type and get the launch directories, listing sites and marketplaces that fit it: free or paid, dofollow or not, Ahrefs DR, and which accept API or agent submissions.',
    intro: 'Launch directories, listing sites, app marketplaces and maker communities, each checked and dated: what it costs, whether the link is dofollow, its Ahrefs Domain Rating and how to submit. Pick your app type and we show the top 10 matches here and email you the full list as a CSV and a checklist.',
    fields: ['cost', 'dofollow', 'dr', 'accepts_api'],
    faq: [
      { q: 'How is the list ordered?', a: 'Places made for your app type alternate with general launch sites that take any app. Within each: free places with a dofollow link we saw on a real listing page first, then other dofollow places, then Ahrefs Domain Rating from high to low. Niche places (one industry, one language or design galleries) come after broad ones, and marketplaces that only take apps built for their platform (Shopify, Slack, VS Code and so on) come last. Nobody pays to rank higher.' },
      { q: 'What does "dofollow" mean here?', a: 'We opened a real listing on the site and checked the link to the tool: no nofollow, ugc or sponsored attribute, and the page was not noindex. Where we could not check, it says unknown.' },
      { q: 'Are any of these yours?', a: 'Yes: the Stepthrough AI Tools Directory and the Stepthrough SaaS Directory are ours, and they are labeled "ours" in every list. They are sorted by the same rules as everything else.' },
      { q: 'Which ones can an AI agent submit to?', a: 'The "accepts API" column marks places with an API, MCP server or pull-request submission. Agents can also call our free list API (no key) to get this list as JSON.' },
      { q: 'Is it really free?', a: 'Yes. No account and no card. We email you the full filtered list and add you to Maker Notes, our free weekly tips for makers. Unsubscribe anytime.' },
    ],
  },
  {
    type: 'grants', slug: 'startup-grants', source: 'tools-grants', sort: 'deadline', noun: 'grants',
    label: 'Grants for makers and startups',
    title: 'Grants for Startups and Indie Makers: Free Finder | Ynteractive',
    h1: 'Grants for startups and indie makers',
    description: 'Non-dilutive grants for software makers and startups: amount, deadline, region and who can apply, checked and dated. Filter by app type and get the full list by email.',
    intro: 'Non-dilutive grants and prizes that software makers and early startups can apply for, with the amount, deadline, region and eligibility we found on each funder\'s own page.',
    fields: ['price', 'deadline', 'region', 'eligibility'],
    faq: [
      { q: 'How is the list ordered?', a: 'Soonest upcoming deadline first; rolling programs after. Nobody pays to be listed.' },
      { q: 'Do I give up equity?', a: 'This list is for non-dilutive grants and prizes. Check each funder\'s terms before you apply.' },
      { q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' },
    ],
  },
  {
    type: 'cloud-credits', slug: 'cloud-credits', source: 'tools-cloud-credits', sort: 'name', noun: 'credit programs',
    label: 'Free cloud and AI credits',
    title: 'Free Cloud and AI API Credits for Startups | Ynteractive',
    h1: 'Free cloud and AI credits for startups',
    description: 'Cloud, AI API and infrastructure credit programs for startups and makers: how much, who qualifies and how to apply, checked and dated.',
    intro: 'Credit programs from cloud, AI model and infrastructure providers, with the amount, who qualifies and the application link from each provider\'s own page.',
    fields: ['price', 'eligibility', 'region'],
    faq: [
      { q: 'Do I need funding to qualify?', a: 'Some programs need an accelerator or investor referral; others are open to anyone. The eligibility column says which.' },
      { q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' },
    ],
  },
  {
    type: 'startup-perks', slug: 'startup-perks', source: 'tools-startup-perks', sort: 'name', noun: 'perks',
    label: 'Startup perks and discounts',
    title: 'Startup Perks and Software Discounts for Makers | Ynteractive',
    h1: 'Startup perks and software discounts',
    description: 'Discounts and free tiers for startups on the software makers use: what you get, who qualifies and where to claim it.',
    intro: 'Startup programs and discounts on the software makers use every day, with what you get and who qualifies, from each vendor\'s own page.',
    fields: ['price', 'eligibility'],
    faq: [{ q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' }],
  },
  {
    type: 'accelerators', slug: 'accelerators', source: 'tools-accelerators', sort: 'deadline', noun: 'programs',
    label: 'Accelerators and incubators',
    title: 'Startup Accelerators Open to Software Makers | Ynteractive',
    h1: 'Accelerators and incubators for software makers',
    description: 'Accelerators and incubators open to software startups: terms, deadline, region and how to apply, checked and dated.',
    intro: 'Accelerators and incubators that take software startups, with their terms, next deadline, region and application link.',
    fields: ['price', 'deadline', 'region', 'eligibility'],
    faq: [{ q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' }],
  },
  {
    type: 'hackathons', slug: 'hackathons', source: 'tools-hackathons', sort: 'deadline', noun: 'hackathons',
    label: 'Hackathons and build challenges',
    title: 'Upcoming Hackathons and Build Challenges for Makers | Ynteractive',
    h1: 'Upcoming hackathons and build challenges',
    description: 'Online and in-person hackathons and build challenges with prizes: dates, prizes, region and how to enter.',
    intro: 'Hackathons and build challenges that software makers can enter, with dates, prizes and the entry link.',
    fields: ['price', 'deadline', 'region'],
    faq: [{ q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' }],
  },
  {
    type: 'newsletters-podcasts', slug: 'newsletters-podcasts', source: 'tools-newsletters-podcasts', sort: 'name', noun: 'newsletters and podcasts',
    label: 'Newsletters and podcasts that feature tools',
    title: 'Newsletters and Podcasts That Feature New Tools | Ynteractive',
    h1: 'Newsletters and podcasts that feature new tools',
    description: 'Newsletters and podcasts that feature new apps and AI tools: free submission or paid sponsorship, audience notes and how to pitch.',
    intro: 'Newsletters and podcasts that cover new apps and tools, with whether they take free submissions or paid sponsorships and how to reach them.',
    fields: ['cost', 'price'],
    faq: [{ q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' }],
  },
  {
    type: 'communities', slug: 'maker-communities', source: 'tools-communities', sort: 'name', noun: 'communities',
    label: 'Maker communities',
    title: 'Communities Where Makers Can Share Their App | Ynteractive',
    h1: 'Communities where makers can share their app',
    description: 'Forums, Slack and Discord groups and subreddits where makers can share an app, with each one\'s self-promotion rules.',
    intro: 'Communities where makers can share what they built, with each one\'s self-promotion rules so you post in the right place the right way.',
    fields: ['cost', 'eligibility'],
    faq: [{ q: 'How current are the subreddit rules?', a: 'Reddit blocks automated checks, so we read each subreddit\'s rules through search results and copies of its sidebar. They are marked "verified via search, check rules before posting". Read the sidebar before you post.' }, { q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' }],
  },
  {
    type: 'awesome-lists', slug: 'awesome-lists', source: 'tools-awesome-lists', sort: 'name', noun: 'lists',
    label: 'GitHub awesome lists',
    title: 'GitHub Awesome Lists That Accept Tool Submissions | Ynteractive',
    h1: 'GitHub awesome lists that accept tool submissions',
    description: 'Active GitHub awesome lists that take pull requests for new tools: topic, activity and contribution rules.',
    intro: 'Active GitHub awesome lists that accept pull requests for new tools, with their topic and contribution rules.',
    fields: ['eligibility', 'accepts_api'],
    faq: [{ q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' }],
  },
  {
    type: 'integration-marketplaces', slug: 'integration-marketplaces', source: 'tools-integration-marketplaces', sort: 'fit', noun: 'marketplaces',
    label: 'Integration and app marketplaces',
    title: 'App and Integration Marketplaces to List Your Software | Ynteractive',
    h1: 'App and integration marketplaces to list your software',
    description: 'Integration and app marketplaces (CRM, collaboration, automation, e-commerce) where software can be listed: requirements, cost and link type.',
    intro: 'Marketplaces where an app with an integration can be listed, with the requirements, cost and link type we found.',
    fields: ['cost', 'dofollow', 'dr', 'eligibility'],
    faq: [{ q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' }],
  },
  {
    type: 'events', slug: 'maker-events', source: 'tools-events', sort: 'deadline', noun: 'events',
    label: 'Events and demo days',
    title: 'Events and Demo Days Where Makers Can Show Their App | Ynteractive',
    h1: 'Events and demo days where makers can show their app',
    description: 'Upcoming events, demo days and expos where makers can present or exhibit: dates, cost, region and how to apply.',
    intro: 'Upcoming events and demo days where makers can present or exhibit, with dates, cost and the application link.',
    fields: ['price', 'deadline', 'region'],
    faq: [{ q: 'Is it free?', a: 'Yes. We email you the full filtered list and add you to Maker Notes, our free weekly tips. Unsubscribe anytime.' }],
  },
];
export const TYPE_BY_ID = Object.fromEntries(RESOURCE_TYPES.map((t) => [t.type, t]));
export const TYPE_IDS = RESOURCE_TYPES.map((t) => t.type);
export const pagePath = (t) => `${TOOLS_PATH}/${t.slug}`;

// ---- Audience lists (Dec 27 2026, Robert: "two types? Get listed, and get the list? All getting email?").
// Every maker audience has two paths: GET LISTED (its /content/<x>/submit form + submit API) and GET THE LIST (a checked,
// dated list of places to list that kind of product; preview without an email, the full list by email + Maker Notes).
// No new data: an audience list is built from the existing maker_resources rows by the rules below, so a reload of the
// JSON datasets (scripts/maker-resources-load.mjs) keeps it current. mode 'app_type' = the /tools/where-to-submit list
// filtered by app type; mode 'match' = rows from AUDIENCE_SOURCE_TYPES whose category or name says they are made for
// that product (deduped), then, when general is true, launch directories that take any app. A 'match' page ships only
// with MIN_PUBLISH+ entries (content/maker-audiences-stats.json, from scripts/maker-audiences-stats.mjs); the API and MCP
// answer for every audience. AI consultants have no list yet: only one checked place in the data (Clutch), so none is
// shown rather than padding it.
export const AUDIENCE_SOURCE_TYPES = ['launch-directories', 'integration-marketplaces', 'awesome-lists', 'communities', 'newsletters-podcasts'];
export const AUDIENCES = [
  { id: 'ai-tools', mode: 'app_type', app_type: 'ai', label: 'AI tools', lower: 'AI tools',  noun: 'places to submit an AI tool', source: 'list-ai-tools',
    submitPath: '/content/ai-tools/submit', listPath: '/tools/where-to-submit?app_type=ai', listLabel: 'Where to submit your AI tool' },
  { id: 'saas', mode: 'app_type', app_type: 'saas', label: 'SaaS and web apps', lower: 'SaaS and web apps',  noun: 'places to submit a SaaS', source: 'list-saas',
    submitPath: '/content/saas/submit', listPath: '/tools/where-to-submit?app_type=saas', listLabel: 'Where to submit your SaaS' },
  { id: 'mcp-servers', mode: 'match', slug: 'where-to-list-mcp-servers', general: false, label: 'MCP servers and AI agents', lower: 'MCP servers and AI agents',  noun: 'places to list an MCP server or agent', source: 'list-mcp-servers',
    submitPath: '/content/mcp-servers/submit', listLabel: 'Where to list your MCP server or AI agent',
    category: /\bmcp\b|model context|ai agents?\b|agent store|assistant connectors/i, name: /\bmcp\b|glama|smithery|pulsemcp|connectors directory/i,
    title: 'Where to List Your MCP Server or AI Agent: Free Checked List | Ynteractive',
    h1: 'Where to list your MCP server or AI agent',
    description: 'MCP registries, MCP directories, AI agent directories and GitHub awesome lists that take MCP servers and agents: cost, link type, Ahrefs DR and how to submit, checked and dated.',
    intro: 'MCP registries and directories, AI agent directories and GitHub awesome lists for MCP servers, each checked and dated: what it costs, how to submit, the link type and Ahrefs Domain Rating where we have it. See the top 10 here and get the full list by email.' },
  { id: 'browser-extensions', mode: 'match', slug: 'where-to-list-browser-extensions', general: true, label: 'Browser extensions', lower: 'browser extensions',  noun: 'places to list a browser extension', source: 'list-browser-extensions',
    submitPath: '/content/browser-extensions/submit', listLabel: 'Where to list your browser extension',
    category: /browser extension|extension store|add-?ons/i, name: /chrome web store|add-?ons|browser extension|safari extension/i,
    title: 'Where to List Your Browser Extension: Free Checked List | Ynteractive',
    h1: 'Where to list your browser extension',
    description: 'The browser extension stores (Chrome, Edge, Firefox) first, then launch directories that take any product: cost, link type, Ahrefs DR and how to submit, checked and dated.',
    intro: 'The extension stores come first, then launch directories and listing sites that take any product, extensions included. Each one is checked and dated: cost, how to submit, link type and Ahrefs Domain Rating. See the top 10 here and get the full list by email.' },
  { id: 'mobile-apps', mode: 'match', slug: 'where-to-list-mobile-apps', general: false, app_type: 'mobile', label: 'Mobile and desktop apps', lower: 'mobile and desktop apps',  noun: 'places to list a mobile or desktop app', source: 'list-mobile-apps',
    submitPath: '/content/mobile-apps/submit', listLabel: 'Where to list your mobile app',
    category: /mobile|desktop app|\bios\b|android|mac app/i, name: /^(apple app store|mac app store|google play|microsoft store)/i,
    title: 'Where to List Your Mobile or Desktop App: Free Checked List | Ynteractive',
    h1: 'Where to list your mobile or desktop app',
    description: 'App stores, software download sites, GitHub awesome lists, communities and newsletters for iOS, Android, Mac and Windows apps: cost and how to submit, checked and dated.',
    intro: 'App stores, software download sites, GitHub awesome lists, maker threads and newsletters that take iOS, Android, Mac and Windows apps, each checked and dated. See the top 10 here and get the full list by email.' },
  { id: 'gpts-and-skills', mode: 'match', slug: 'where-to-list-gpts-and-skills', general: false, label: 'Custom GPTs and agent skills', lower: 'custom GPTs and agent skills',  noun: 'places to list a GPT or skill', source: 'list-gpts-and-skills',
    submitPath: '/content/gpts-and-skills/submit', listLabel: 'Where to list your GPT or skill',
    category: /gpt|skill|agent store|ai plugin/i, name: /gpt|skill|coze|dify|chatgpt apps/i,
    title: 'Where to List Your Custom GPT or Agent Skill: Free Checked List | Ynteractive',
    h1: 'Where to list your custom GPT or agent skill',
    description: 'GPT directories, agent stores and GitHub awesome lists for custom GPTs and Claude or agent skills: cost and how to submit, checked and dated.',
    intro: 'GPT directories, agent stores and GitHub awesome lists that take custom GPTs and agent skills, each checked and dated. See the top matches here and get the full list by email.' },
];
export const AUDIENCE_BY_ID = Object.fromEntries(AUDIENCES.map((a) => [a.id, a]));
export const AUDIENCE_IDS = AUDIENCES.map((a) => a.id);
/** Where an audience's list lives on the site (mode 'match': its own /tools page; 'app_type': where-to-submit preset). */
export const audiencePath = (a) => a.listPath || `${TOOLS_PATH}/${a.slug}`;

const audKey = (r) => { try { const u = new URL(r.action_url || r.url); return (u.host.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '')).toLowerCase(); } catch { return String(r.url).toLowerCase(); } };
const audName = (r) => String(r.name).toLowerCase().replace(/\s*\(.*?\)\s*/g, ' ').trim();
/** Is this row made for the audience? */
export function audienceMatch(a, r) {
  if (a.app_type && (r.app_types || []).includes(a.app_type)) return true;
  return (!!a.category && a.category.test(r.category || '')) || (!!a.name && a.name.test(r.name || ''));
}
/** rowsByType: { [resource_type]: rows[] }. Returns { specific, general } for a 'match' audience, deduped by submit URL and
 * name (launch-directories first: it carries Ahrefs DR and the checked link type). general = launch directories that take
 * any app, only when the audience has general: true. */
export function audienceRows(a, rowsByType) {
  const seenK = new Set(), seenN = new Set(), specific = [], general = [];
  const add = (list, r) => { const k = audKey(r), n = audName(r); if (seenK.has(k) || seenN.has(n)) return; seenK.add(k); seenN.add(n); list.push(r); };
  for (const t of AUDIENCE_SOURCE_TYPES) for (const r of rowsByType[t] || []) if (audienceMatch(a, r)) add(specific, r);
  if (a.general) for (const r of rowsByType['launch-directories'] || []) if ((r.app_types || []).includes('general')) add(general, r);
  return { specific, general };
}
