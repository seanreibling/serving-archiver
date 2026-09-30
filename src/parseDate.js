const { DateTime } = require('luxon');

const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

// "oct", "october", "sept", "sep" -> 10 / 9. Returns null for non-month words.
function monthFromWord(word) {
  const w = word.toLowerCase();
  if (w.length < 3) return null;
  if (w === 'sept') return 9;
  const idx = MONTH_NAMES.findIndex((full) => full.startsWith(w));
  return idx === -1 ? null : idx + 1;
}

// The channel name has no year, so pick the year that puts the date closest to now.
// (A "dec-29" channel seen in January resolves to last December, "jan-5" seen in
// late December resolves to next January.)
function closestYear(month, day, now, zone) {
  let best = null;
  for (const year of [now.year - 1, now.year, now.year + 1]) {
    const d = DateTime.fromObject({ year, month, day }, { zone });
    if (!d.isValid) continue;
    if (!best || Math.abs(d.diff(now).milliseconds) < Math.abs(best.diff(now).milliseconds)) best = d;
  }
  return best;
}

/**
 * Finds a date in a channel name. Supported shapes:
 *   oct-2-serving-team, october-2nd-serving, serving-sept-14, oct-2-2026-serving
 *   2026-10-02-serving, 10-2-serving-team (numeric month-day at the start)
 * Returns a Luxon DateTime at 00:00 in `zone`, or null.
 */
function parseChannelDate(name, now = DateTime.now(), zone = 'America/Toronto') {
  const n = name.toLowerCase();
  now = now.setZone(zone);

  // 1) ISO: 2026-10-02
  let m = n.match(/(?<!\d)(20\d{2})[-_](\d{1,2})[-_](\d{1,2})(?!\d)/);
  if (m) {
    const d = DateTime.fromObject({ year: +m[1], month: +m[2], day: +m[3] }, { zone });
    if (d.isValid) return d;
  }

  // 2) Month name + day, optionally followed by a year: oct-2, october-2nd, oct-2-2026
  const re = /(?<![a-z])([a-z]+)[-_ ]?(\d{1,2})(?:st|nd|rd|th)?(?!\d)(?:[-_ ](20\d{2})(?!\d))?/g;
  for (const match of n.matchAll(re)) {
    const month = monthFromWord(match[1]);
    if (!month) continue;
    const day = +match[2];
    if (match[3]) {
      const d = DateTime.fromObject({ year: +match[3], month, day }, { zone });
      if (d.isValid) return d;
    } else {
      const d = closestYear(month, day, now, zone);
      if (d) return d;
    }
  }

  // 3) Numeric month-day at the very start: 10-2-serving-team
  m = n.match(/^(\d{1,2})[-_](\d{1,2})(?!\d)/);
  if (m) {
    const d = closestYear(+m[1], +m[2], now, zone);
    if (d) return d;
  }

  return null;
}

module.exports = { parseChannelDate };
