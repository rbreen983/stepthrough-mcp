// The AI tools directory categories an agent may send (Dec 23 2026). Mirrors AI_TOOL_CATEGORIES in scripts/ai-tools.mjs
// (the non-tag categories, plus the default 'Other'); slug = the category page /content/ai-tools/<slug>.
// Keep in step when a category is added or renamed (scripts/build-llms.mjs uses the .mjs list for the docs).
export const SITE = "https://ynteractive.com";
export const DIRECTORY = SITE + "/content/ai-tools";
export const CATEGORIES: { name: string; slug: string | null }[] = [
  { name: "LLMs & chat assistants", slug: "llms-chat-assistants" },
  { name: "AI agents & agent builders", slug: "ai-agents" },
  { name: "Automation & workflows", slug: "automation-workflows" },
  { name: "Email & inbox", slug: "email-inbox" },
  { name: "Writing & content", slug: "writing-content" },
  { name: "Meetings & notes", slug: "meetings-notes" },
  { name: "Sales & CRM", slug: "sales-crm" },
  { name: "Marketing & social", slug: "marketing-social" },
  { name: "Customer support & chatbots", slug: "customer-support-chatbots" },
  { name: "Image generation", slug: "image-generation" },
  { name: "Video & avatars", slug: "video-avatars" },
  { name: "Voice & audio", slug: "voice-audio" },
  { name: "Presentations & docs", slug: "presentations-docs" },
  { name: "Research & search", slug: "research-search" },
  { name: "Data & spreadsheets", slug: "data-spreadsheets" },
  { name: "Coding & developer", slug: "coding-developer" },
  { name: "Design & UI", slug: "design-ui" },
  { name: "Productivity & tasks", slug: "productivity-tasks" },
  { name: "HR & recruiting", slug: "hr-recruiting" },
  { name: "Finance & accounting", slug: "finance-accounting" },
  { name: "Legal & contracts", slug: "legal-contracts" },
  { name: "Website & no-code builders", slug: "website-no-code" },
  { name: "Other", slug: null },
];
export const CATEGORY_NAMES = CATEGORIES.map((c) => c.name);
/** The page a tool in this category is listed on (the directory home for Other or an unknown category). */
export function categoryPage(name: string): string {
  const c = CATEGORIES.find((x) => x.name.toLowerCase() === String(name || "").trim().toLowerCase());
  return c?.slug ? DIRECTORY + "/" + c.slug : DIRECTORY;
}
