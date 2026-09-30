# Serving Archiver

A Discord bot that archives weekly serving-team channels (e.g. `oct-2-serving-team`) one week after the date in their name.

**What it does**

1. Every 15 minutes it checks each text channel for a date in the name.
2. 24 hours before the archive time, it posts one warning message in the channel.
3. At the archive time (default: 9:00 AM Toronto time, 7 days after the channel's date), it:
   - removes every role/member permission override,
   - denies View Channel to `@everyone` and allows it for the server owner,
   - moves the channel into the `archive` category.

Example: `oct-2-serving-team` → warning Oct 8 at 9 AM → archived Oct 9 at 9 AM.

It recognizes `oct-2`, `october-2nd`, `sept-14`, `serving-oct-9`, `oct-2-2026`, `2026-10-02`, and `10-2-...` (numeric only at the start of the name). Channels without a date are ignored.

No database is needed: the bot finds its own warning message in the channel, and archives the channel 24 hours after that message. If it was offline and posts the warning late, it still waits the full 24 hours. **Deleting the warning message cancels the archive.**

**Manual warning:** type `/archive-warning` in any channel the bot manages. It posts the same warning and archives the channel 24 hours later. Only people with Manage Channels can use it, and the confirmation is visible only to you.

---

## 1. Create the bot (Discord Developer Portal)

1. Go to https://discord.com/developers/applications → **New Application** → name it.
2. **Bot** tab → **Reset Token** → copy the token (this is `DISCORD_TOKEN`). No privileged intents are needed.
3. **OAuth2** tab → copy the **Client ID**, then open this URL (swap in your ID) to invite it:

   ```
   https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&scope=bot+applications.commands&permissions=268504080
   ```

   That grants View Channels, Send Messages, Read Message History, Manage Channels, and Manage Roles.

4. In Discord: **User Settings → Advanced → Developer Mode** on. Right-click your server → **Copy Server ID** (`GUILD_ID`). Right-click the category your serving channels live in → **Copy Category ID** (`WATCH_CATEGORY_IDS`).

**Important:** if serving channels are private, the bot's role must be able to see them (add the bot role to the category, or it won't find them).

### Name it "Administrator" with the CGF logo

In the Developer Portal for your app:

- **Bot** tab → **Username**: `Administrator`; **Icon**: upload `cgf-logo.png` → **Save Changes**.
- **General Information** tab → set the **App Icon** to the same logo too (shows on the invite screen and app profile).

Messages will show as **Administrator** with the logo and a small **APP** tag, which Discord always adds for bots.

## 2. Try it locally first (dry run)

```bash
npm install
cp .env.example .env     # fill in DISCORD_TOKEN, GUILD_ID, WATCH_CATEGORY_IDS
npm run dry-run
```

It logs what it *would* warn/archive without changing anything. When the log looks right, set `DRY_RUN=false`.

## 3. Deploy to Railway (always on)

1. Push this folder to a **private** GitHub repo (`.env` is git-ignored — never commit your token).
2. https://railway.com → **New Project → Deploy from GitHub repo** → pick the repo.
3. In the service's **Variables** tab, add everything from `.env.example` with your real values (`DRY_RUN=false`).
4. Railway runs `npm start` automatically. Check **Deployments → Logs** for `Logged in as ...`.

It's a worker with no web server, so don't add a domain or health check.

*Alternative:* any small VPS works — `npm install`, create `.env`, then `npx pm2 start src/index.js --name archiver && npx pm2 save`.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `ARCHIVE_CATEGORY_NAME` | `archive` | Target category. Created if missing. |
| `WATCH_CATEGORY_IDS` | *(all)* | Only check channels in these categories (comma-separated). |
| `NAME_MUST_INCLUDE` | *(none)* | Only check channels whose name contains this, e.g. `serving`. |
| `TIMEZONE` | `America/Toronto` | Time zone for the dates. |
| `ARCHIVE_AFTER_DAYS` | `7` | Days after the channel date to archive. |
| `ARCHIVE_HOUR` | `9` | Hour of day (24h) the archive happens. |
| `CHECK_INTERVAL_MINUTES` | `15` | How often it checks. |
| `DRY_RUN` | `false` | `true` = log only. |

## Things to know

- **Owner + admins:** Discord always lets the server owner and anyone with the Administrator permission see every channel, no matter what. So "only the owner can see it" really means "owner and admins."
- **50-channel limit:** a Discord category holds at most 50 channels. When `archive` fills up (about a year of weekly channels), the bot creates `archive-2`, then `archive-3`, and so on. Servers also cap at 500 channels total, so delete old archives now and then.
- **First run:** any older dated channels already past their date will get a warning on first run, then be archived 24 hours later. Use the dry run to see which ones.
- **Year:** names don't include a year, so the bot picks the one closest to today (`dec-29` seen in January means last December).
- **Undo:** to bring a channel back, move it out of the archive category and re-sync its permissions with the category.
