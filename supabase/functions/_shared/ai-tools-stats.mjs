// AI Tools Directory Stats (Dec 26 2026): settings and the directory math shared by the page
// (scripts/ai-tools-stats-page.mjs, built by scripts/build-content.mjs), the loader (scripts/ai-tools-stats-load.mjs)
// and the ai-tools-stats edge function / MCP tool ai_tools_stats. Pure JS, no imports (Node and Deno).
// Aggregates only: counts and medians. No emails, names or per-submitter rows; listed tools are public cards already.

export const STATS_PATH = '/tools/ai-tools-stats';
export const STATS_JSON_PATH = '/tools/ai-tools-stats.json'; // written next to the page at build time (full aggregates)
export const STATS_SOURCE = 'tool:ai-tools-stats'; // newsletter_subscribers.source for the page's email form
export const STATS_CONSENT = "We'll email the monthly AI tools report and add you to Maker Notes, our free weekly tips for makers. Unsubscribe anytime.";
export const STATS_TITLE = 'AI Tools Directory Stats: What Makers Are Launching';
export const STATS_NAME = 'Stepthrough AI Tools Directory Stats';
export const FN_NAME = 'ai-tools-stats';

// Directory pricing labels (content/ai-tools.json "pricing") grouped as free / freemium / paid. A free trial is a paid plan.
export const PRICING_GROUPS = [
  { key: 'free', label: 'Free', labels: ['Free'], note: 'free to use' },
  { key: 'freemium', label: 'Freemium', labels: ['Free plan'], note: 'free plan plus paid plans' },
  { key: 'paid_trial', label: 'Paid, with a free trial', labels: ['Free trial'], note: 'paid, trial first' },
  { key: 'paid', label: 'Paid, no free plan or trial', labels: ['Paid'], note: 'paid only' },
];
// Ahrefs Domain Rating bands (content/ai-tools-dr.json). Same cut points as the directory's New / Growing / Established groups.
export const DR_BANDS = [
  { key: 'dr0', label: 'DR 0', min: 0, max: 0 },
  { key: 'dr1_29', label: 'DR 1-29', min: 1, max: 29 },
  { key: 'dr30', label: 'DR 30+', min: 30, max: Infinity },
];

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mondayOf = (d) => { const t = new Date(`${d}T00:00:00Z`); if (Number.isNaN(+t)) return null; const w = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - w); return t.toISOString().slice(0, 10); };

/**
 * Directory aggregates from the public cards (content/ai-tools.json) and DR by host (content/ai-tools-dr.json "hosts").
 * Returns { listed, pricing[], dr_bands[], dr_unknown, categories[], added_by_week[] }.
 */
export function directoryStats(cards, drHosts = {}, { since = '2026-11-15' } = {}) {
  const drOf = (t) => { const v = drHosts[hostOf(t.url)]; return v === undefined || v === null || !Number.isFinite(Number(v)) ? null : Number(v); };
  const groupOf = (p) => PRICING_GROUPS.find((g) => g.labels.includes(p))?.key ?? null;
  const bandOf = (d) => (d === null ? null : DR_BANDS.find((b) => d >= b.min && d <= b.max)?.key ?? null);
  const listed = cards.length;
  const pricing = PRICING_GROUPS.map((g) => ({ key: g.key, label: g.label, tools: cards.filter((t) => groupOf(t.pricing) === g.key).length }));
  const drs = cards.map(drOf);
  const dr_bands = DR_BANDS.map((b) => ({ key: b.key, label: b.label, tools: drs.filter((d) => bandOf(d) === b.key).length }));
  const dr_unknown = drs.filter((d) => d === null).length;
  const byCat = new Map();
  for (const t of cards) {
    const c = byCat.get(t.category) ?? { category: t.category, tools: 0, free: 0, freemium: 0, paid_trial: 0, paid: 0, dr0: 0, dr1_29: 0, dr30: 0, drs: [] };
    c.tools++;
    const g = groupOf(t.pricing); if (g) c[g]++;
    const d = drOf(t); const b = bandOf(d); if (b) c[b]++; if (d !== null) c.drs.push(d);
    byCat.set(t.category, c);
  }
  const categories = [...byCat.values()].map(({ drs: ds, ...c }) => ({ ...c, median_dr: median(ds) })).sort((a, b) => b.tools - a.tools || a.category.localeCompare(b.category));
  const wk = new Map();
  for (const t of cards) { if (!t.addedDate || t.addedDate < since) continue; const m = mondayOf(t.addedDate); if (m) wk.set(m, (wk.get(m) ?? 0) + 1); }
  const added_by_week = [...wk.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([week_start, added]) => ({ week_start, added }));
  const added_since = added_by_week.reduce((s, w) => s + w.added, 0);
  return { listed, pricing, dr_bands, dr_unknown, categories, added_by_week, added_since, since };
}

/**
 * Days from submission to listing: counted submissions (first entry per domain) matched to a card by web domain, where the
 * card was added on or after the submission day. subs: [{ domain, day }] (local only, never published). Day resolution.
 */
export function listingTime(subs, cards) {
  const added = new Map();
  for (const t of cards) { const h = hostOf(t.url); if (h && t.addedDate && (!added.has(h) || t.addedDate < added.get(h))) added.set(h, t.addedDate); }
  const days = [];
  for (const s of subs) {
    const a = added.get(s.domain);
    if (!a || a < s.day) continue;
    days.push(Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${s.day}T00:00:00Z`)) / 86400000));
  }
  const within = (n) => days.filter((d) => d <= n).length;
  return { matched: days.length, submissions: subs.length, median_days: median(days), listed_same_day: within(0), listed_within_3_days: within(3), listed_within_7_days: within(7) };
}

/** The public JSON (page download, edge function, MCP). sub = ai_tools_submission_stats() output; dir = directoryStats(). */
export function statsPayload({ dir, sub, listing, dataAsOf, site }) {
  return {
    ok: true,
    name: STATS_NAME,
    page: site + STATS_PATH,
    data_as_of: dataAsOf,
    license: 'Free to cite with a link to ' + site + STATS_PATH,
    cite: `${STATS_NAME}, Stepthrough (ynteractive.com), data as of ${dataAsOf}: ${site}${STATS_PATH}`,
    directory: dir,
    submissions: sub,
    listing_time: listing,
    methods: [
      'Directory numbers count every card listed in the Stepthrough AI tools directory on the data date (content/ai-tools.json). Pricing is the directory label: Free, Free plan (freemium), Free trial (paid with a trial) or Paid.',
      'Domain Rating is the Ahrefs DR of the tool\'s web domain (free Ahrefs DR API); tools with no value yet are counted as unknown.',
      'Submission numbers start Nov 15, 2026, when the form opened. Removed before counting: test entries, entries we skipped or declined (spam, not software, undeliverable address, already listed), entries without a website, and repeat entries for the same web domain (the first one is kept).',
      'Channel: API (REST), MCP, relay email or the web form. "By an AI agent or the API" = API, MCP or relay email, plus web-form entries whose "via" field names an AI agent, a headless browser or a script. Agent names are grouped into families; nothing a submitter typed is published.',
      'Weeks start on Monday (UTC). "How did you hear about us" is optional and was added on Dec 16, 2026, so its shares cover only the submitters who answered.',
      'Time to listing matches each counted submission to a directory card by web domain, at day resolution, counting only cards added on or after the submission day.',
    ],
  };
}
