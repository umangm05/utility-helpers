// site.config.json is the single source of truth. Everything here is a typed
// view over it plus the small helpers the pages share.
import raw from "../../site.config.json";

export interface Faq { q: string; a: string }
export interface Tool {
  slug: string;
  name: string;
  section: string;
  icon: string;
  preview: string;
  /** Content kinds the home "drop anything" zone can hand to this tool. */
  accepts: string[];
  summary: string;
  title: string;
  description: string;
  intro?: string;
  faq?: Faq[];
  body_html?: string;
  /** Name of a component in src/tools/ that renders this tool instead of body_html. */
  island?: string;
  /** Slugs of retired pages this tool took over; they 301 here (scripts/gen-tool-slugs.mjs). */
  replaces?: string[];
}
export interface Section { id: string; name: string; blurb: string }
export interface Site {
  name: string;
  baseUrl: string;
  tagline: string;
  description: string;
  author: string;
  github: string;
  locale: string;
  themeColor: string;
  /** Home <title>; must fit TITLE_MAX (check_dist enforces it). */
  homeTitle?: string;
  adsenseClient?: string;
  /** Cloudflare Web Analytics site token (public). Cookieless page-view counts; empty = off. */
  cfBeaconToken?: string;
}
export interface Sibling { name: string; url: string; blurb: string }

export const site = raw.site as Site;
export const tools = raw.tools as Tool[];
export const sections = raw.sections as Section[];
export const moreFromUs = raw.moreFromUs as Sibling[];

/** Home "Popular tools" row (UH-D4): short labels so the row fits the first phone screen.
 *  A slug that is not a live tool fails the build instead of shipping a dead link. */
export interface QuickLink { slug: string; label: string }
export const quickLinks = ((raw as { quickLinks?: QuickLink[] }).quickLinks ?? []).map((q) => {
  if (!tools.some((t) => t.slug === q.slug)) throw new Error(`site.config.json: quickLinks names unknown tool ${q.slug}`);
  return q;
});

// SEO field budgets (Google truncates around these widths).
export const TITLE_MAX = 60;
export const DESC_MAX = 155;

export const pageUrl = (path: string) => site.baseUrl.replace(/\/$/, "") + path;

/**
 * Fit a <title> into TITLE_MAX at a word boundary. A hard slice cut the home title to
 * "... entirely on yo" in production (UH-D1); write titles that fit, this is only the safety net.
 */
export const clampTitle = (s: string) => {
  if (s.length <= TITLE_MAX) return s;
  const cut = s.slice(0, TITLE_MAX + 1);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s—–\-,:;&|·]+$/u, "");
};

export const homeTitle = clampTitle(site.homeTitle ?? `${site.name} — ${site.tagline}`);

/** accepts values that mean "the user hands this page a file". Pages for such tools never load
 *  Cloudflare Web Analytics, so the "files never leave your device" pages make no off-device
 *  request at all (scripts/test_file_tools.py + check_dist.py enforce it). */
export const FILE_ACCEPTS = ["image", "pdf", "heic"];
export const handlesFiles = (slug?: string) =>
  !!slug && !!tools.find((t) => t.slug === slug)?.accepts.some((a) => FILE_ACCEPTS.includes(a));

/** Compact list shipped to the client for the Ctrl+K bar, recents and drop zone. */
export const clientTools = tools.map((t) => ({
  slug: t.slug,
  name: t.name,
  icon: t.icon,
  section: sections.find((s) => s.id === t.section)?.name ?? "",
  accepts: t.accepts,
}));
