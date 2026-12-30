# HARDYX Logging System

HARDYX has three logging surfaces, all embed-based:

| Surface | Channel | Audience | Content |
|---|---|---|---|
| Technical logs | `#hardyx-logs` | Operators | Lifecycle, gateway, DB, system events |
| Owner audit log | private owner channel | Bot owner | Owner actions only |
| Guild logs | per-server channels (`/logs`) | Server staff | Moderation, joins, tickets, etc. |

## Technical logging (`#hardyx-logs`)

`techLog(severity, event, description, meta)` writes to the console always and
posts a branded embed to the resolved log channel. Severities:
`INFO`, `SUCCESS`, `WARNING`, `ERROR`, `CRITICAL` (color-coded).

Logged categories:

- **Lifecycle** — `bot.ready` (user, uptime, node version, guild count)
- **Gateway** — `gateway.disconnect`, `gateway.resume`, `client.error`
- **Database** — `mongodb.disconnected`, `mongodb.reconnected`,
  `audit.db_write_failed`, `statusboard.update_failed`
- **Commands** — `commands.sync`
- **Releases** — `release.baseline`, `release.announced`, `release.fetch_failed`,
  `release.no_channel`, `release.check_failed`, `release.disabled`
- **Status** — `status.announced`, `status.announced_manual`,
  `status.no_heartbeat`, `statusboard.created`
- **Maintenance** — `maintenance.enabled`, `maintenance.disabled`
- **Changelog** — `changelog.published`
- **Uptime** — `uptime.enabled`, `uptime.disabled`, `uptime.heartbeat_failed`

### Rate limiting & dedup

- Identical `(severity, event, description)` entries are suppressed for 60 s.
- The Discord channel receives at most one embed per second (queued).
- Heartbeat failures log on the 1st and every 10th consecutive failure.
- All secret-looking strings (Mongo URIs, JWT-shaped tokens, `token=…`
  patterns) are redacted before posting.

### Channel resolution

Technical logs require a KV channel ID or `HARDYX_LOG_CHANNEL_ID`. If unavailable, logs stay in the console.

## Owner audit logging

`audit(client, { action, ownerId, guildId, details, success })` does two things:

1. Persists an `AuditEvent` document in MongoDB (indexed on `createdAt`,
   retention ~1000 events).
2. Posts an embed to the private owner-log channel (resolved via KV →
   `HARDYX_OWNER_LOG_CHANNEL_ID`).

Audited actions include: `maintenance.enable/disable`, `presence.update`,
`commands.sync`, `changelog.publish`, `status.announce`, `status.channel_set`,
and every owner-only command invocation (via `interactionCreate`, recorded as
`command:<name>` with success/duration — **no arguments are stored**).

If the owner-log channel is unavailable the bot keeps running; failures are
written to technical logs only.

### Privacy rules enforced in code

- Bot tokens, Mongo URIs, passwords, authorization headers and JWT-shaped
  strings are regex-redacted before Discord or DB storage.
- Command arguments and message contents are never recorded.
- Audit entries contain: action, timestamp, owner ID, guild ID (if any),
  short sanitized details, success flag.

## Command statistics

Every command execution records a `CommandStat` document: command name, user
ID, guild ID, success flag, duration (ms), timestamp. **Arguments are never
stored.** View aggregated stats (uses, failures, average duration, last used)
via owner-only `/commandstats`. Retention: documents older than 30 days are
trimmed hourly by the status-board loop.

## Persistence (MongoDB)

New collections:

- `auditevents` — `{ action, ownerId, guildId, details, success, createdAt }`,
  index `createdAt:-1`
- `commandstats` — `{ command, userId, guildId, success, durationMs, createdAt }`,
  indexes `{command:1, createdAt:-1}` and `{createdAt:-1}`

Existing collections reused: `botkvs` (status message IDs, release tags,
heartbeat, channel overrides, maintenance), `announcements` (status/changelog
history), `guildconfigs` (per-server settings).

## Configuration

| Variable | Purpose |
|---|---|
| `HARDYX_LOG_CHANNEL_ID` | Technical log channel override |
| `HARDYX_OWNER_LOG_CHANNEL_ID` | Private owner audit channel |
| `HARDYX_STATUS_CHANNEL_ID` | Bot-wide status channel |
| `HARDYX_CHANGELOG_CHANNEL_ID` | Bot-wide changelog channel |
| `HARDYX_SUPPORT_GUILD_ID` | Preferred guild for name-based channel lookup |
| `HARDYX_HEARTBEAT_URL` / `_SECRET` / `_INTERVAL_SEC` | External uptime monitor |
| `HARDYX_RELEASE_REPO` / `HARDYX_RELEASE_FEED_URL` | Automatic changelog source |

All are optional; without them the bot uses per-guild channel names/config or
console-only logging.
