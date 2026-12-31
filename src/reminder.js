// Weekly reminder in #committee, Wednesdays at 5:00 PM Toronto time.
//
// GitHub schedules run in UTC, and can start a few minutes late. So the workflow starts
// at 4:45 PM in both winter and summer time; this script waits until exactly 5:00 PM,
// skips the run that lands at the wrong hour, and never posts twice in one day.
const { DateTime } = require('luxon');
const { cfg, api, log, sleep, requireConfig } = require('./discord');

// ---- Edit the message here ----
// {committee} becomes a ping for the committee role (set COMMITTEE_ROLE_ID in GitHub).
const TEMPLATE =
  '{committee} this is an automated reminder to send the topic announcement in the Discord. ' +
  'You can grab the event link from the Discord events tab and include it at the bottom of your announcement. Thanks!';
// --------------------------------

const MESSAGE = TEMPLATE.replace('{committee}', cfg.committeeRoleId ? `<@&${cfg.committeeRoleId}>` : '@committee');

const POST_HOUR = 17; // 5 PM

async function main() {
  requireConfig('DISCORD_TOKEN', 'COMMITTEE_CHANNEL_ID', 'COMMITTEE_ROLE_ID');
  const force = process.env.FORCE === 'true'; // manual "Run workflow" posts right away
  let now = DateTime.now().setZone(cfg.zone);

  if (!force) {
    if (now.weekday !== 3) return log('Not Wednesday in Toronto, skipping.');
    if (now.hour === POST_HOUR - 1 && now.minute >= 30) {
      const target = now.set({ hour: POST_HOUR, minute: 0, second: 0, millisecond: 0 });
      log(`Early, waiting until ${target.toFormat('h:mm a')}`);
      await sleep(target.diff(now).milliseconds);
      now = DateTime.now().setZone(cfg.zone);
    }
    if (now.hour !== POST_HOUR) return log(`It's ${now.toFormat('h:mm a')} in Toronto, not the 5 PM slot. Skipping (the other scheduled run handles it).`);
  }

  const me = await api('GET', '/users/@me');
  const recent = await api('GET', `/channels/${cfg.committeeChannelId}/messages?limit=50`);
  const startOfDay = now.startOf('day').toMillis();
  const alreadyPosted = recent.some(
    (m) => m.author?.id === me.id && m.content === MESSAGE && Date.parse(m.timestamp) >= startOfDay,
  );
  if (alreadyPosted && !force) return log('Already posted today, skipping.');

  if (cfg.dryRun) return log(`[dry run] would post in #committee: ${MESSAGE}`);
  await api('POST', `/channels/${cfg.committeeChannelId}/messages`, {
    content: MESSAGE,
    allowed_mentions: { roles: cfg.committeeRoleId ? [cfg.committeeRoleId] : [] },
  });
  log('Posted the committee reminder.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
