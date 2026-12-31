// Manual warning: started from GitHub (Actions > Archive warning > Run workflow).
// Posts the 24-hour warning; the regular archive run archives the channel 24h later.
const { cfg, api, log, requireConfig } = require('./discord');
const { managedChannels, findWarning, sendWarning } = require('./archiver');

async function main() {
  requireConfig('DISCORD_TOKEN', 'GUILD_ID');
  const wanted = (process.env.CHANNEL_NAME || '').trim().replace(/^#/, '').toLowerCase();
  if (!wanted) throw new Error('Type the channel name when you run the workflow, e.g. oct-2-serving-team');

  const [me, channels] = await Promise.all([
    api('GET', '/users/@me'),
    api('GET', `/guilds/${cfg.guildId}/channels`),
  ]);
  const ch = managedChannels(channels).find((c) => c.name.toLowerCase() === wanted);
  if (!ch) {
    throw new Error(`No channel named "${wanted}" that the bot manages. Check the spelling, and that it's in the watched category and not already archived.`);
  }
  const warnedAt = await findWarning(ch.id, me.id, null);
  if (warnedAt) {
    const when = new Date(warnedAt + 24 * 3600 * 1000).toLocaleString('en-CA', { timeZone: cfg.zone });
    log(`#${ch.name} already has a warning. It will be archived around ${when}. Delete the warning message in Discord to cancel.`);
    return;
  }
  await sendWarning(ch);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
