const { DateTime } = require('luxon');
const { cfg, api, log, snowflakeAt, snowflakeTime, VIEW_CHANNEL, TYPE } = require('./discord');

const MAX_CHANNELS_PER_CATEGORY = 50; // Discord limit
const WARNING_PHRASE = 'this channel will be archived';

function archiveCategoryIds(channels) {
  const re = new RegExp(`^${cfg.archiveCategoryName}(-\\d+)?$`);
  return new Set(channels.filter((c) => c.type === TYPE.CATEGORY && re.test(c.name.toLowerCase())).map((c) => c.id));
}

function managedChannels(channels) {
  const archived = archiveCategoryIds(channels);
  return channels.filter((ch) => {
    if (ch.type !== TYPE.TEXT) return false;
    if (archived.has(ch.parent_id)) return false;
    if (cfg.watchCategoryIds.length && !cfg.watchCategoryIds.includes(ch.parent_id)) return false;
    if (cfg.nameMustInclude && !ch.name.includes(cfg.nameMustInclude)) return false;
    return true;
  });
}

// Finds the bot's own warning message. Returns its time in ms, or null.
async function findWarning(channelId, botId, sinceMs) {
  const isWarning = (m) => m.author?.id === botId && m.content.includes(WARNING_PHRASE);
  const recent = await api('GET', `/channels/${channelId}/messages?limit=100`);
  let hit = recent.find(isWarning);
  if (!hit && sinceMs) {
    const near = await api('GET', `/channels/${channelId}/messages?limit=100&after=${snowflakeAt(sinceMs)}`);
    hit = near.find(isWarning);
  }
  return hit ? snowflakeTime(hit.id) : null;
}

async function sendWarning(channel) {
  const archiveAt = DateTime.now().plus({ hours: 24 });
  const unix = Math.floor(archiveAt.toSeconds());
  const content =
    `**Heads up:** ${WARNING_PHRASE} in 24 hours (<t:${unix}:F>, <t:${unix}:R>). ` +
    'After that it will be hidden. Save anything you need before then.';
  if (cfg.dryRun) return log(`[dry run] would warn #${channel.name}`);
  await api('POST', `/channels/${channel.id}/messages`, { content });
  log(`Warned #${channel.name}`);
}

async function getArchiveCategory(channels, ownerId) {
  const base = cfg.archiveCategoryName;
  const re = new RegExp(`^${base}(-\\d+)?$`);
  const cats = channels
    .filter((c) => c.type === TYPE.CATEGORY && re.test(c.name.toLowerCase()))
    .sort((a, b) => a.position - b.position);
  const count = (cat) => channels.filter((c) => c.parent_id === cat.id).length;
  const open = cats.find((c) => count(c) < MAX_CHANNELS_PER_CATEGORY);
  if (open) return open;

  const name = cats.length === 0 ? base : `${base}-${cats.length + 1}`;
  if (cfg.dryRun) {
    log(`[dry run] would create category "${name}"`);
    return null;
  }
  log(`Creating category "${name}"`);
  const created = await api('POST', `/guilds/${cfg.guildId}/channels`, {
    name,
    type: TYPE.CATEGORY,
    permission_overwrites: [
      { id: cfg.guildId, type: 0, deny: VIEW_CHANNEL, allow: '0' },
      { id: ownerId, type: 1, allow: VIEW_CHANNEL, deny: '0' },
    ],
  });
  channels.push(created);
  return created;
}

async function archiveChannel(channel, category, ownerId) {
  if (cfg.dryRun) return log(`[dry run] would archive #${channel.name}`);
  // 1) Lock it down: remove every override, hide from @everyone (its ID = server ID), allow the owner.
  await api('PATCH', `/channels/${channel.id}`, {
    permission_overwrites: [
      { id: cfg.guildId, type: 0, deny: VIEW_CHANNEL, allow: '0' },
      { id: ownerId, type: 1, allow: VIEW_CHANNEL, deny: '0' },
    ],
  });
  // 2) Move it, keeping those permissions.
  await api('PATCH', `/channels/${channel.id}`, { parent_id: category.id, lock_permissions: false });
  channel.parent_id = category.id;
  log(`Archived #${channel.name} -> ${category.name}`);
}

module.exports = { managedChannels, findWarning, sendWarning, getArchiveCategory, archiveChannel };
