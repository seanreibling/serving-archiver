# CGF Discord Bot (free version)

Runs for free on GitHub Actions. Instead of staying online, GitHub starts the bot on a timer, it does its job in a few seconds, and stops. That's why it always shows as **offline** in Discord. That's normal.

**What it does**

1. **Archives Weekly Teams channels.** Every 30 minutes it checks the Weekly Teams category:
   - **Name has a date** (`jan8`, `jan-8`, `january8`, `january-8th`, any month, short or spelled out): warning at 9 AM, 5 days after the date. Archived 24 hours later (day 6).
   - **No date in the name:** warning once nobody has posted for 14 days. Archived 24 hours later.
   - Once the warning is posted, new messages don't stop it. Archiving removes all permissions except the server owner's and moves the channel into `archive`. Only deleting the warning message cancels it.
2. **Committee reminder.** Every Wednesday at 5:00 PM Toronto time, it pings @committee in #committee to send the topic announcement with the event link at the bottom.
3. **Manual warning.** On GitHub: **Actions > Archive warning (manual) > Run workflow**, type the channel name. It gets the warning and is archived 24 hours later.

To change the reminder's wording, edit `TEMPLATE` near the top of `src/reminder.js`.

---

## Setup

### 1. Shut down Railway

In Railway, open the project, go to **Settings**, and delete it, so nothing else tries to run the bot.

### 2. Put the new code in your GitHub repo

1. In Finder, open your old `serving-archiver` folder. Press **Cmd + Shift + .** (period) to show hidden files.
2. Delete everything in it **except** the hidden `.git` folder.
3. Unzip `cgf-bot.zip` and copy everything inside the `cgf-bot` folder into `serving-archiver`, including the hidden `.github` folder. Don't copy `node_modules` if it's there.
4. In GitHub Desktop, write a summary like "Free version" and click **Commit to main**, then **Push origin**.

### 3. Make the repo public

On github.com, open the repo and go to **Settings > General > Danger Zone > Change visibility > Public**.

This is needed because GitHub doesn't reliably run timed jobs on private repos for free accounts. It's safe: the bot token lives in GitHub's encrypted Secrets, never in the code. People could see the code and the run logs, which only show channel names.

### 4. Add your settings

On the repo, go to **Settings > Secrets and variables > Actions**.

**Secrets** tab, then **New repository secret**:

| Name | Value |
|---|---|
| `DISCORD_TOKEN` | the bot token (reset it in the Discord Developer Portal if you don't have it) |

**Variables** tab, then **New repository variable** for each:

| Name | Value |
|---|---|
| `GUILD_ID` | server ID |
| `WATCH_CATEGORY_IDS` | category ID of Weekly Teams |
| `COMMITTEE_CHANNEL_ID` | right-click #committee > **Copy Channel ID** |
| `COMMITTEE_ROLE_ID` | Server Settings > Roles > right-click committee > **Copy Role ID** |
| `DRY_RUN` | `true` for now |

Optional: `ARCHIVE_CATEGORY_NAME` (default `archive`), `WARN_AFTER_DAYS` (default `5`), `INACTIVE_DAYS` (default `14`), `WARN_HOUR` (default `9`).

Make sure the bot can see #committee. If #committee is private, add the bot's role to it, or give the bot Administrator.

### 5. Turn on Actions and test

1. Open the **Actions** tab. If GitHub asks, click **I understand my workflows, go ahead and enable them**.
2. Click **Archive serving channels > Run workflow > Run workflow**. After about 30 seconds, click the run and open the **archive** step. You should see `Running as ...` followed by `[dry run] would ...` lines.
3. When it looks right, change the `DRY_RUN` variable to `false`.
4. Test the reminder: **Committee reminder > Run workflow**. It posts in #committee right away.

That's it. It runs on its own from here.

---

## Good to know

- **Timing:** GitHub can start timed runs a few minutes late, so archiving can happen a little after 9 AM. The reminder starts at 4:45 and waits until exactly 5:00, so it's usually on time.
- **The old `/archive-warning` command** is removed automatically on the first run, since nothing online can answer it anymore. Use the manual workflow instead (works from a phone browser too).
- **Anything that replies to commands in Discord** can't run on this free setup, because that needs a bot that's online all the time.
- **60-day rule:** GitHub pauses timed jobs in public repos after 60 days without changes. The weekly reminder job re-enables them every week to prevent this. If you ever get an email from GitHub saying a workflow was disabled, open Actions and click **Enable workflow**.
- **Failed runs:** if Discord returns an error, the run shows a red X in the Actions tab and GitHub emails you. Open the run to see why (usually a permission the bot doesn't have).
- **Cost:** public repos get GitHub Actions for free.
