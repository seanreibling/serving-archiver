// Runs every 30 minutes on GitHub Actions.
// Rule: once the bot's warning message is in a channel, the channel is archived 24h later.
// Warnings come from the date in the name (automatic) or the "Archive warning" workflow (manual).
// Deleting the warning message cancels that archive.
const { DateTime } = require('luxon');
const { cfg, api, log, requireConfig } = require('./discord');
const { parseChannelDate } = require('./parseDate');
const { managedChannels, findWarning, sendWarning, getArchiveCategory, archiveChannel } = require('./archiver');

async function main() {
  requireConfig('DISCORD_TOKEN', 'GUILD_ID');
  const [me, guild, channels] = await Promise.all([
    api('GET', '/users/@me'),
    api('GET', `/guilds/${cfg.guildId}`),
    api('GET', `/guilds/${cfg.guildId}/channels`),
  ]);
  log(`Running as ${me.username}${cfg.dryRun ? ' (DRY RUN, no changes)' : ''}`);
  await removeOldSlashCommands(me.id);

  const now = DateTime.now().setZone(cfg.zone);
  let failures = 0;

  for (const ch of managedChannels(channels)) {
    const date = parseChannelDate(ch.name, now, cfg.zone);
    const archiveAt = date ? date.plus({ days: cfg.archiveAfterDays }).set({ hour: cfg.archiveHour }) : null;
    const warnAt = archiveAt ? archiveAt.minus({ hours: 24 }) : null;
    const dueForWarning = warnAt && now >= warnAt;

    try {
      const warnedAt = await findWarning(ch.id, me.id, dueForWarning ? warnAt.minus({ hours: 1 }).toMillis() : null);
      if (warnedAt) {
        if (Date.now() >= warnedAt + 24 * 3600 * 1000) {
          const category = await getArchiveCategory(channels, guild.owner_id);
          if (category) await archiveChannel(ch, category, guild.owner_id);
        }
      } else if (dueForWarning) {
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
