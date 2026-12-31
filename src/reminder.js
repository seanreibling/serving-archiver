// Weekly reminder in #committee, Wednesdays at 5:00 PM Toronto time.
//
// GitHub schedules run in UTC, and can start a few minutes late. So the workflow starts
// at 4:45 PM in both winter and summer time; this script waits until exactly 5:00 PM,
// skips the run that lands at the wrong hour, and never posts twice in one day.
const { DateTime } = require('luxon');
const { cfg, api, log, sleep, requireConfig } = require('./discord');

// ---- Edit the message here ----
const MESSAGE =
  "**Reminder for this week's discussion leader:** please post this week's announcement, " +
  'and include the event link at the bottom of the post. Thank you!';
// --------------------------------

const POST_HOUR = 17; // 5 PM

async function main() {
  requireConfig('DISCORD_TOKEN', 'COMMITTEE_CHANNEL_ID');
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
  await api('POST', `/channels/${cfg.committeeChannelId}/messages`, { content: MESSAGE });
  log('Posted the committee reminder.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
