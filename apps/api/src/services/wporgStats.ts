// Public stats for plugins listed on WordPress.org (no auth; nothing about our users is sent).
const INFO_URL = "https://api.wordpress.org/plugins/info/1.2/";
const STATS_URL = "https://api.wordpress.org/stats/plugin/1.0/downloads.php";
const TIMEOUT_MS = 8_000;
const CACHE_MS = 60 * 60 * 1000;

export interface WporgStats {
  slug: string;
  version: string;
  active_installs: number; // WordPress.org rounds this into buckets (10+, 100+, ...)
  downloaded: number;
  rating: number;
  num_ratings: number;
  daily: { date: string; count: number }[];
}

// ponytail: per-process cache, reset on restart; fine for one instance. Errors aren't cached, so the next load retries.
const cache = new Map<string, { at: number; value: WporgStats }>();
export const clearWporgCache = () => cache.clear();

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Stats for one slug, or `{ error }` when WordPress.org doesn't know it or can't be reached. */
export async function fetchWporgStats(slug: string, days: number): Promise<WporgStats | { slug: string; error: string }> {
  const key = `${slug}:${days}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const infoParams = new URLSearchParams({
    action: "plugin_information",
    "request[slug]": slug,
    "request[fields][sections]": "0",
    "request[fields][active_installs]": "1",
    "request[fields][downloaded]": "1",
  });
  let info: Record<string, unknown>;
  let downloads: Record<string, unknown>;
  try {
    [info, downloads] = (await Promise.all([
      getJson(`${INFO_URL}?${infoParams}`),
      getJson(`${STATS_URL}?${new URLSearchParams({ slug, limit: String(days) })}`),
    ])) as [Record<string, unknown>, Record<string, unknown>];
  } catch (err) {
    return { slug, error: `WordPress.org could not be reached (${err instanceof Error ? err.message : "unknown error"}). Try again later.` };
  }
  if (typeof info.error === "string") return { slug, error: info.error };

  const value: WporgStats = {
    slug,
    version: String(info.version ?? ""),
    active_installs: Number(info.active_installs ?? 0),
    downloaded: Number(info.downloaded ?? 0),
    rating: Number(info.rating ?? 0),
    num_ratings: Number(info.num_ratings ?? 0),
    daily: Object.entries(downloads ?? {})
      .filter(([date]) => /^\d{4}-\d{2}-\d{2}$/.test(date))
      .map(([date, count]) => ({ date, count: Number(count) || 0 }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
  cache.set(key, { at: Date.now(), value });
  return value;
}
