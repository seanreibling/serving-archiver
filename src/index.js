require('dotenv').config({ quiet: true });
const {
  Client, GatewayIntentBits, ChannelType, PermissionFlagsBits, SnowflakeUtil,
  SlashCommandBuilder, MessageFlags,
} = require('discord.js');
const { DateTime } = require('luxon');
const { parseChannelDate } = require('./parseDate');

// ---------- Config (set these as environment variables) ----------
const cfg = {
  token: process.env.DISCORD_TOKEN,
  guildId: process.env.GUILD_ID,
  archiveCategoryName: (process.env.ARCHIVE_CATEGORY_NAME || 'archive').toLowerCase(),
  // Optional: only look at channels inside these category IDs (comma-separated).
  watchCategoryIds: (process.env.WATCH_CATEGORY_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  // Optional: only look at channels whose name contains this text, e.g. "serving".
  nameMustInclude: (process.env.NAME_MUST_INCLUDE || '').toLowerCase(),
  zone: process.env.TIMEZONE || 'America/Toronto',
  archiveAfterDays: Number(process.env.ARCHIVE_AFTER_DAYS || 7),
  archiveHour: Number(process.env.ARCHIVE_HOUR || 9), // local hour of day the archive happens
  checkMinutes: Number(process.env.CHECK_INTERVAL_MINUTES || 15),
  dryRun: process.env.DRY_RUN === 'true',
};

const MAX_CHANNELS_PER_CATEGORY = 50; // Discord limit
const WARNING_PHRASE = 'this channel will be archived';

if (!cfg.token || !cfg.guildId) {
  console.error('Missing DISCORD_TOKEN or GUILD_ID. See .env.example.');
  process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const log = (...a) => console.log(`[${DateTime.now().setZone(cfg.zone).toFormat('yyyy-LL-dd HH:mm')}]`, ...a);

// ---------- Archive category (auto-creates "archive-2", "archive-3"... when one fills up) ----------
async function getArchiveCategory(guild, channels) {
  const base = cfg.archiveCategoryName;
  const cats = channels
    .filter((c) => c && c.type === ChannelType.GuildCategory)
    .filter((c) => {
      const name = c.name.toLowerCase();
      return name === base || new RegExp(`^${base}-\\d+$`).test(name);
    })
    .sort((a, b) => a.position - b.position);

  const childCount = (cat) => channels.filter((c) => c && c.parentId === cat.id).size;
  const open = cats.find((c) => childCount(c) < MAX_CHANNELS_PER_CATEGORY);
  if (open) return open;

  const name = cats.size === 0 ? base : `${base}-${cats.size + 1}`;
  if (cfg.dryRun) {
    log(`[dry run] would create category "${name}"`);
    return null;
  }
  log(`Creating category "${name}"`);
  return guild.channels.create({
    name,
    type: ChannelType.GuildCategory,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: guild.ownerId, allow: [PermissionFlagsBits.ViewChannel] },
    ],
    reason: 'Archive category for old serving channels',
  });
}

// ---------- Find the bot's own warning message in a channel (no database needed) ----------
async function findWarning(channel, warnAt) {
  const isWarning = (m) => m.author.id === client.user.id && m.content.includes(WARNING_PHRASE);
  const recent = await channel.messages.fetch({ limit: 100 });
  const hit = recent.find(isWarning);
  if (hit || !warnAt) return hit || null;
  // Busy channel: also look at the messages right after the warning window opened.
  const after = SnowflakeUtil.generate({ timestamp: warnAt.minus({ hours: 1 }).toMillis() }).toString();
  const nearWindow = await channel.messages.fetch({ after, limit: 100 });
  return nearWindow.find(isWarning) || null;
}

async function sendWarning(channel, archiveAt) {
  const unix = Math.floor(archiveAt.toSeconds());
  const text =
    `**Heads up:** ${WARNING_PHRASE} in 24 hours (<t:${unix}:F>, <t:${unix}:R>). ` +
    'After that it will be hidden. Save anything you need before then.';
  if (cfg.dryRun) return log(`[dry run] would warn #${channel.name}: archive at ${archiveAt.toISO()}`);
  await channel.send(text);
  log(`Warned #${channel.name}`);
}

async function archive(channel, archiveCat) {
  if (cfg.dryRun) return log(`[dry run] would archive #${channel.name}`);
  const guild = channel.guild;
  // 1) Lock it down first: hide from @everyone, remove every role/member override, allow the owner.
  await channel.permissionOverwrites.set(
    [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: guild.ownerId, allow: [PermissionFlagsBits.ViewChannel] },
    ],
    'Serving channel archived',
  );
  // 2) Move it, keeping the locked-down permissions.
  await channel.setParent(archiveCat.id, { lockPermissions: false, reason: 'Serving channel archived' });
  log(`Archived #${channel.name} -> ${archiveCat.name}`);
}

// ---------- Which channels the bot manages ----------
function isManaged(ch, archiveIds) {
  if (!ch || ch.type !== ChannelType.GuildText) return false;
  if (archiveIds.has(ch.parentId)) return false;
  if (cfg.watchCategoryIds.length && !cfg.watchCategoryIds.includes(ch.parentId)) return false;
  if (cfg.nameMustInclude && !ch.name.includes(cfg.nameMustInclude)) return false;
  return true;
}

function archiveCategoryIds(channels) {
  const re = new RegExp(`^${cfg.archiveCategoryName}(-\\d+)?$`);
  return new Set(
    channels
      .filter((c) => c && c.type === ChannelType.GuildCategory && re.test(c.name.toLowerCase()))
      .map((c) => c.id),
  );
}

// ---------- Main loop ----------
// Rule: once a warning message exists in a channel, the channel is archived 24h after it.
// Warnings come from the date in the name (automatic) or from /archive-warning (manual).
// Deleting the warning message cancels that archive.
let running = false;
async function scan() {
  if (running) return;
  running = true;
  try {
    const guild = await client.guilds.fetch(cfg.guildId);
    const channels = await guild.channels.fetch();
    const now = DateTime.now().setZone(cfg.zone);
    const archiveIds = archiveCategoryIds(channels);

    for (const ch of channels.values()) {
      if (!isManaged(ch, archiveIds)) continue;

      const date = parseChannelDate(ch.name, now, cfg.zone);
      const archiveAt = date
        ? date.plus({ days: cfg.archiveAfterDays }).set({ hour: cfg.archiveHour })
        : null;
      const warnAt = archiveAt ? archiveAt.minus({ hours: 24 }) : null;
      const dueForWarning = warnAt && now >= warnAt;

      try {
        const warning = await findWarning(ch, dueForWarning ? warnAt : null);
        if (warning) {
          const dueAt = DateTime.fromJSDate(warning.createdAt).plus({ hours: 24 });
          if (now >= dueAt) {
            const archiveCat = await getArchiveCategory(guild, await guild.channels.fetch());
            if (archiveCat) await archive(ch, archiveCat);
          }
        } else if (dueForWarning) {
          await sendWarning(ch, now.plus({ hours: 24 }));
        }
      } catch (err) {
        console.error(`Failed on #${ch.name}:`, err.message);
      }
    }
  } catch (err) {
    console.error('Scan failed:', err);
  } finally {
    running = false;
  }
}

// ---------- /archive-warning (manual) ----------
const command = new SlashCommandBuilder()
  .setName('archive-warning')
  .setDescription('Post the 24-hour archive warning in this channel; it gets archived 24h later.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels) // leaders only
  .setDMPermission(false);

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'archive-warning') return;
  const reply = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  try {
    const ch = interaction.channel;
    const channels = await interaction.guild.channels.fetch();
    if (!isManaged(ch, archiveCategoryIds(channels))) {
      return reply("This channel isn't one the bot manages (check WATCH_CATEGORY_IDS / NAME_MUST_INCLUDE).");
    }
    const existing = await findWarning(ch, null);
    if (existing) {
      const unix = Math.floor(existing.createdTimestamp / 1000) + 24 * 3600;
      return reply(`Already scheduled: archives <t:${unix}:F>. Delete the warning message to cancel.`);
    }
    await sendWarning(ch, DateTime.now().setZone(cfg.zone).plus({ hours: 24 }));
    return reply(cfg.dryRun ? 'Dry run: nothing was posted.' : 'Warning posted. Archiving in 24 hours.');
  } catch (err) {
    console.error('/archive-warning failed:', err);
    if (!interaction.replied) reply('Something went wrong. Check the bot has permission to post here.');
  }
});

client.once('clientReady', async () => {
  log(`Logged in as ${client.user.tag}${cfg.dryRun ? ' (DRY RUN — no changes will be made)' : ''}`);
  try {
    const guild = await client.guilds.fetch(cfg.guildId);
    await guild.commands.set([command.toJSON()]);
    log('Registered /archive-warning');
  } catch (err) {
    console.error('Could not register /archive-warning:', err.message);
  }
  scan();
  setInterval(scan, cfg.checkMinutes * 60 * 1000);
});

client.login(cfg.token);
