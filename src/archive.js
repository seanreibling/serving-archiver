// Runs every 30 minutes on GitHub Actions. Rules, for text channels in the watched category:
//
//   Channel name has a date (jan8, jan-8, january-8 ...):
//     warning at 9 AM, 5 days after the date; archived 24 hours after the warning (day 6).
//   No date in the name:
//     warning once nobody has posted for 14 days; archived 24 hours after the warning.
//
// Once the warning is posted, new activity doesn't matter: the channel is archived 24h later.
// Only deleting the warning message cancels it.
const { DateTime } = require('luxon');
const { cfg, api, log, requireConfig, snowflakeTime } = require('./discord');
const { parseChannelDate } = require('./parseDate');
const { managedChannels, findWarning, sendWarning, getArchiveCategory, archiveChannel } = require('./archiver');

const DAY = 24 * 3600 * 1000;

// When should this channel get its warning? Returns ms, or null if not yet decided.
function warningDueAt(ch, now) {
  const date = parseChannelDate(ch.name, now, cfg.zone);
  if (date) {
    return { rule: `dated ${date.toFormat('LLL d')}`, at: date.plus({ days: cfg.warnAfterDays }).set({ hour: cfg.warnHour }).toMillis() };
  }
  // No date: last message time, or when the channel was made if it has no messages.
  const lastActivity = snowflakeTime(ch.last_message_id || ch.id);
  return { rule: 'no date, inactive', at: lastActivity + cfg.inactiveDays * DAY };
}

async function main() {
  requireConfig('DISCORD_TOKEN', 'GUILD_ID');
  const [me, guild, channels] = await Promise.all([
    api('GET', '/users/@me'),
    api('GET', `/guilds/${cfg.guildId}`),
    api('GET', `/guilds/${cfg.guildId}/channels`),
  ]);
  log(`Running as ${me.username}${cfg.dryRun ? ' (DRY RUN, no changes)' : ''}`);
  if (!cfg.watchCategoryIds.length) log('Note: WATCH_CATEGORY_IDS is empty, so every category is being checked.');
  await removeOldSlashCommands(me.id);

  const now = DateTime.now().setZone(cfg.zone);
  let failures = 0;

  for (const ch of managedChannels(channels)) {
    try {
      const { rule, at } = warningDueAt(ch, now);
      const due = Date.now() >= at;
      const warnedAt = await findWarning(ch.id, me.id, due ? at - 3600 * 1000 : null);

      if (warnedAt) {
        if (Date.now() >= warnedAt + DAY) {
          const category = await getArchiveCategory(channels, guild.owner_id);
          if (category) await archiveChannel(ch, category, guild.owner_id);
        }
      } else if (due) {
        log(`#${ch.name}: ${rule}, warning is due`);
        await sendWarning(ch);
      }
    } catch (err) {
      failures++;
      console.error(`Failed on #${ch.name}: ${err.message}`);
    }
  }
  log('Done');
  if (failures) process.exitCode = 1; // shows as a failed run in GitHub so you notice
}

// The old always-online version registered /archive-warning. Nothing answers it now, so remove it.
async function removeOldSlashCommands(appId) {
  try {
    const cmds = await api('GET', `/applications/${appId}/guilds/${cfg.guildId}/commands`);
    if (cmds.length && !cfg.dryRun) {
      await api('PUT', `/applications/${appId}/guilds/${cfg.guildId}/commands`, []);
      log(`Removed old slash commands: ${cmds.map((c) => '/' + c.name).join(', ')}`);
    }
  } catch (err) {
    console.error('Could not check slash commands:', err.message);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
