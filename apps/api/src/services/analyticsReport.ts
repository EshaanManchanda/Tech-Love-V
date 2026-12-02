import { Activation } from "../models/Activation.js";
import { DownloadStat } from "../models/DownloadStat.js";
import { SiteInstall } from "../models/SiteInstall.js";

const DAY = 86_400_000;
// The Free plugin pings weekly; two missed pings and a site no longer counts as active.
const ACTIVE_WINDOW_DAYS = 14;

type Daily = { date: string; count: number }[];
type Breakdown = { key: string; count: number }[];

/** The last `days` UTC dates, oldest first, ending today. */
function lastDays(days: number): string[] {
  return Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * DAY).toISOString().slice(0, 10));
}

function zeroFill(dates: string[], rows: { _id: string; count: number }[]): Daily {
  const byDate = new Map(rows.map((r) => [r._id, r.count]));
  return dates.map((date) => ({ date, count: byDate.get(date) ?? 0 }));
}

const perDay = (field: string) => ({ $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: `$${field}` } }, count: { $sum: 1 } } });

async function topValues(match: object, field: string): Promise<Breakdown> {
  const rows = await SiteInstall.aggregate<{ _id: string; count: number }>([
    { $match: { ...match, [field]: { $nin: [null, ""] } } },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: 10 },
  ]);
  return rows.map((r) => ({ key: r._id, count: r.count }));
}

export async function buildAnalyticsReport(days: number) {
  const dates = lastDays(days);
  const from = new Date(`${dates[0]}T00:00:00.000Z`);
  const activeMatch = { status: "active", last_seen: { $gte: new Date(Date.now() - ACTIVE_WINDOW_DAYS * DAY) } };

  const [stats, newInstalls, deactivated, activeNow, totalOptedIn, byPluginVersion, byWpVersion, byPhpVersion, proRows, integrationRows, newActivations, activeTotal] =
    await Promise.all([
      DownloadStat.find({ date: { $gte: dates[0] } }).lean(),
      SiteInstall.aggregate([{ $match: { first_seen: { $gte: from } } }, perDay("first_seen")]),
      // No deactivation date is stored; last_seen of a deactivated site is when its "deactivated" ping arrived.
      SiteInstall.aggregate([{ $match: { status: "deactivated", last_seen: { $gte: from } } }, perDay("last_seen")]),
      SiteInstall.countDocuments(activeMatch),
      SiteInstall.countDocuments(),
      topValues(activeMatch, "plugin_version"),
      topValues(activeMatch, "wp_version"),
      topValues(activeMatch, "php_version"),
      SiteInstall.aggregate<{ _id: boolean; count: number }>([
        { $match: { ...activeMatch, pro_active: { $in: [true, false] } } },
        { $group: { _id: "$pro_active", count: { $sum: 1 } } },
      ]),
      SiteInstall.aggregate<{ _id: string; count: number }>([
        { $match: activeMatch },
        { $project: { i: { $objectToArray: { $ifNull: ["$integrations", {}] } } } },
        { $unwind: "$i" },
        { $match: { "i.v": true } },
        { $group: { _id: "$i.k", count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ]),
      Activation.aggregate([{ $match: { activated_at: { $gte: from } } }, perDay("activated_at")]),
      Activation.countDocuments(),
    ]);

  const dailyDownloads = new Map(dates.map((date) => [date, { date, free: 0, pro: 0, autoUpdate: 0 }]));
  const versions = new Map<string, { product: string; edition: string; version: string; count: number }>();
  for (const s of stats) {
    const day = dailyDownloads.get(s.date);
    if (!day) continue;
    if (s.source === "auto-update") day.autoUpdate += s.count;
    else day[s.edition] += s.count;
    const key = `${s.product}|${s.edition}|${s.version}`;
    const v = versions.get(key) ?? { product: s.product, edition: s.edition, version: s.version, count: 0 };
    v.count += s.count;
    versions.set(key, v);
  }
  const daily = [...dailyDownloads.values()];
  const totals = daily.reduce((t, d) => ({ free: t.free + d.free, pro: t.pro + d.pro, autoUpdate: t.autoUpdate + d.autoUpdate }), { free: 0, pro: 0, autoUpdate: 0 });

  return {
    range: { days, from: dates[0], to: dates[dates.length - 1] },
    downloads: {
      daily,
      totals: { ...totals, all: totals.free + totals.pro + totals.autoUpdate },
      byVersion: [...versions.values()].sort((a, b) => b.count - a.count).slice(0, 10),
    },
    installs: {
      activeNow,
      totalOptedIn,
      newDaily: zeroFill(dates, newInstalls),
      deactivatedDaily: zeroFill(dates, deactivated),
      byPluginVersion,
      byWpVersion,
      byPhpVersion,
      proActive: { yes: proRows.find((r) => r._id === true)?.count ?? 0, no: proRows.find((r) => r._id === false)?.count ?? 0 },
      integrations: integrationRows.map((r) => ({ key: r._id, count: r.count })),
    },
    activations: {
      activeTotal,
      newDaily: zeroFill(dates, newActivations),
    },
  };
}
