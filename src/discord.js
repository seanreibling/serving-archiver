// Tiny Discord REST client. No gateway connection: each GitHub Actions run
// does its work over HTTPS and exits.
const { DateTime } = require('luxon');

const env = (name, fallback = '') => (process.env[name] ?? '').trim() || fallback;

const cfg = {
  token: env('DISCORD_TOKEN'),
  guildId: env('GUILD_ID'),
  committeeChannelId: env('COMMITTEE_CHANNEL_ID'),
  archiveCategoryName: env('ARCHIVE_CATEGORY_NAME', 'archive').toLowerCase(),
  watchCategoryIds: env('WATCH_CATEGORY_IDS').split(',').map((s) => s.trim()).filter(Boolean),
  nameMustInclude: env('NAME_MUST_INCLUDE').toLowerCase(),
  zone: env('TIMEZONE', 'America/Toronto'),
  committeeRoleId: env('COMMITTEE_ROLE_ID'),
  warnAfterDays: Number(env('WARN_AFTER_DAYS', '5')), // dated channels: warn this many days after the date
  inactiveDays: Number(env('INACTIVE_DAYS', '14')),   // undated channels: warn after this long with no messages
  warnHour: Number(env('WARN_HOUR', '9')),            // hour of day dated warnings go out
  dryRun: env('DRY_RUN') === 'true',
};

const VIEW_CHANNEL = String(1 << 10);
const TYPE = { TEXT: 0, CATEGORY: 4 };

function requireConfig(...names) {
  const missing = names.filter((n) => !process.env[n] || !process.env[n].trim());
  if (missing.length) {
    console.error(`Missing settings: ${missing.join(', ')}. Add them in GitHub under Settings > Secrets and variables > Actions.`);
    process.exit(1);
  }
}

const log = (...a) => console.log(`[${DateTime.now().setZone(cfg.zone).toFormat('yyyy-LL-dd HH:mm')}]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`https://discord.com/api/v10${path}`, {
      method,
      headers: {
        Authorization: `Bot ${cfg.token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'CGFBot (github-actions, 2.0)',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      await sleep(((data.retry_after ?? 1) * 1000) + 250);
      continue;
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(`${method} ${path} -> ${res.status} ${data?.message ?? ''}`.trim());
      err.status = res.status;
      throw err;
    }
    return data;
  }
  throw new Error(`${method} ${path} -> rate limited too many times`);
}

// Discord message IDs encode a timestamp, so we can ask for "messages after time X".
const DISCORD_EPOCH = 1420070400000n;
const snowflakeAt = (ms) => String((BigInt(Math.floor(ms)) - DISCORD_EPOCH) << 22n);
const snowflakeTime = (id) => Number((BigInt(id) >> 22n) + DISCORD_EPOCH);

module.exports = { cfg, api, log, sleep, requireConfig, snowflakeAt, snowflakeTime, VIEW_CHANNEL, TYPE };
