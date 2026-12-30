<p align="center">
  <a href="https://hardwarewtf.dev/hardyx/"><img src="assets/readme/banner.png" width="100%" alt="HARDYX Discord bot — visit hardwarewtf.dev"></a>
</p>

<p align="center">
  <a href="https://hardwarewtf.dev"><img src="assets/readme/website.svg" alt="Website" height="40"></a>
  &nbsp;
  <a href="https://github.com/hardwareeee/hardyx"><img src="assets/readme/star.svg" alt="Star on GitHub" height="40"></a>
  &nbsp;
  <a href="https://github.com/hardwareeee/hardyx/issues/new?title=Feedback%3A%20"><img src="assets/readme/feedback.svg" alt="Feedback" height="40"></a>
</p>

<p align="center">
  <a href="#setup">Setup</a> · <a href="SECURITY.md">Security</a>
</p>

HARDYX is a Discord bot for moderation, tickets, automation and community events, built with **Discord.js v14** and **TypeScript**.

> This is a test build. Read [Security and deployment](SECURITY.md) before installation.

## Features

- **Moderation** — `/warn` `/warnings` `/unwarn` `/kick` `/ban` `/unban` `/softban` `/timeout` `/untimeout` `/purge` `/slowmode` `/lock` `/unlock` `/nick` `/role add|remove` `/history` `/modlogs` with persistent cases, unique case IDs, warning thresholds and automatic punishments.
- **Security & Automod** — anti-spam, anti-raid (join-spike detection + temporary lockdown), anti-link/domain filtering, anti-mass-mention, anti-caps, anti-repeat, anti-webhook. Configurable per server.
- **Tickets** — panel + buttons, private channels, claiming, transcripts, `/ticket setup|close|add|remove|rename|claim|transcript`.
- **Verification** — button-based verification with verified/unverified roles.
- **Automation** — welcome/goodbye messages with `{user}` `{username}` `{server}` `{memberCount}` variables, autorole, reaction roles, button roles, scheduled announcements.
- **Community** — XP/levels with cooldowns and leaderboards, giveaways, polls, suggestions with approve/reject review.
- **Logging** — configurable log channels for joins, leaves, message deletes/edits, role & channel changes, moderation, tickets, verification and security events.
- **Status & lifecycle** — persistent `#status` board (ONLINE/OFFLINE/DEGRADED/MAINTENANCE), graceful shutdown handling, restart classification, technical log channel, owner audit log, external heartbeat monitoring, auto changelog announcements.
- **Support systems** — bug report panel (staff status workflow, reporter DMs), Trustpilot-style review system (one review per user enforced by MongoDB, pinned live rating overview, staff moderation), ticket-style support panel with private request channels.
- **Rules panel** — `/rules` manages a persistent rules embed with server icon and per-rule emoji.
- **Administration (owner only)** — `/presence` `/maintenance` `/commandstats` `/serverstats` `/status` `/system` `/commands sync` `/panel`.
- **Embeds everywhere** — every bot message uses the centralized HARDYX embed system.
- **Command sync** — on startup HARDYX validates all commands, overwrites the global command set (adding new, updating changed, removing obsolete) and cleans up legacy guild-specific registrations.

## Setup

1. Install Node.js 24 and run `npm ci --ignore-scripts`.
2. Copy `.env.example` to `.env` and fill in `TOKEN`, `OWNER` (and optionally `MONGODB_TOKEN`). See `.env.example` for all optional channel IDs (`HARDYX_STATUS_CHANNEL_ID`, `HARDYX_LOG_CHANNEL_ID`, `HARDYX_OWNER_LOG_CHANNEL_ID`, `HARDYX_BUG_REPORTS_CHANNEL_ID`, `HARDYX_REVIEWS_CHANNEL_ID`, `HARDYX_SUPPORT_CHANNEL_ID`, `HARDYX_BUG_STAFF_CHANNEL_ID`, `HARDYX_SUPPORT_CATEGORY_ID`).
3. `npm run build`
4. `npm start`

Enable Server Members, Presence and Message Content intents in the Discord Developer Portal. Keep secrets in the hosting environment or a local `.env`. For Docker, pass `--env-file .env` at runtime.

## Commands

| Area | Commands |
| --- | --- |
| General | `/ping` `/help` `/avatar` `/userinfo` `/serverinfo` `/botinfo` `/invite` `/say` `/remind` |
| Moderation | `/warn` `/warnings` `/unwarn` `/kick` `/ban` `/unban` `/softban` `/timeout` `/untimeout` `/purge` `/clear` `/slowmode` `/lock` `/unlock` `/nick` `/role` `/history` `/modlogs` |
| Security | `/antispam` `/antiraid` `/antilink` `/automod` `/security` |
| Tickets | `/ticket setup` `/ticket close` `/ticket add` `/ticket remove` `/ticket rename` `/ticket claim` `/ticket transcript` |
| Verification | `/verification setup` `/verification disable` `/verification config` |
| Automation | `/welcome` `/goodbye` `/autorole` `/reactionrole` `/buttonrole` `/schedule` |
| Community | `/rank` `/leaderboard` `/levels` `/xp` `/giveaway` `/poll` `/suggest` `/suggestion` |
| Logging | `/logs setup` `/logs disable` `/logs config` |
| Rules | `/rules channel` `/rules add` `/rules remove` `/rules list` `/rules panel` `/rules clear` |
| Panels | `/panel bug` `/panel review` `/panel support` `/panel all` |
| Admin (owner) | `/presence` `/maintenance` `/commandstats` `/serverstats` `/status` `/system` `/commands sync` |

## Database

HARDYX uses MongoDB via Mongoose/typegoose **when `MONGODB_TOKEN` is set**. Without it, an in-memory store keeps every feature working (data resets on restart). Guild data is isolated by guild ID. Models live in `src/models/`; the data layer in `src/services/data.ts` is the single integration point — this is also the clean interface a future web dashboard can use (all per-guild configuration is exposed through `getGuildConfig`/`saveGuildConfig`).

## Slash command synchronization

On every startup HARDYX:

1. Loads and validates every command in `src/commands/`.
2. Overwrites the **global** application command set — new commands are added, changed commands updated, and commands removed from the source are deleted from Discord.
3. Removes legacy **guild-specific** command registrations left by older versions (only commands owned by this application are touched).
4. Logs the result; `/commands sync` (owner only) re-runs it manually.

## Security notes

- No tokens, credentials or user data are sent anywhere except Discord's API and your configured MongoDB.
- No telemetry, analytics, hidden webhooks or obfuscated code.
- Owner-only commands are restricted to IDs in `OWNER`.
- Hierarchy, self-moderation and owner-protection checks guard every moderation action.

## Scripts

- `npm run build` — compile TypeScript to `dist/`
- `npm start` — run the bot
- `npm test` — run tests
- `npm run dev` — watch mode (tsc + nodemon)

## Feedback

Have an idea or found a bug? [Share feedback on GitHub](https://github.com/hardwareeee/hardyx/issues/new?title=Feedback%3A%20). Include the command, what you expected and what happened. Issues are public. Keep credentials and personal data private and follow [SECURITY.md](SECURITY.md) for security reports.

## License

HARDYX contributions are licensed under [Apache License 2.0](LICENSE).
The project also includes MIT-licensed code from vKxni’s [disco.js v14 template](https://github.com/vKxni/disco.js/blob/e43519595d4e54b292c3ed364bd1e2ff2320e76b/v14/Template/package.json).
Keep both [LICENSE](LICENSE) and [NOTICE](NOTICE) with redistributed copies. The latter includes the MIT terms and attribution.
