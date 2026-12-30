# HARDYX Status System

## Architecture

HARDYX maintains two complementary status surfaces:

1. **Persistent status board** — a single embed message per server in the
   `#status` channel that is created once, edited on every update, and
   automatically recreated if deleted. Its message ID is stored in MongoDB
   (`statusmsg:<guildId>` KV), so restarts reuse the same message.
2. **Status announcements** — one-off event posts (restarts, outages,
   maintenance notices) published via `publishStatus()` and deduplicated on
   `(guildId, type, dedupKey)` so repeated heartbeats cannot spam the channel.

## Status states

| State | Meaning | Color |
|---|---|---|
| `ONLINE` / `operational` | Bot connected, all monitored services healthy | Green |
| `DEGRADED` / `degraded` | Bot online but MongoDB, gateway or heartbeat impaired | Yellow |
| `MAINTENANCE` / `maintenance` | Intentional maintenance mode (via `/maintenance`) | Yellow |
| `restart`, `outage`, `incident`, `restored`, `info`, `maintenance_scheduled`, `maintenance_completed` | Announcement states | Green/Yellow/Red/Blue |

Note: the bot cannot report its own crash — **OFFLINE detection requires an
external monitor** (see below).

## Health computation

`computeBoardState()` evaluates, in order:

- Maintenance mode flag (KV `maintenance`) → `MAINTENANCE`
- `MONGODB_TOKEN` set but `readyState !== 1` → `DEGRADED`
- Discord gateway `ws.status !== READY` → `DEGRADED`
- Heartbeat older than 90 s → `DEGRADED`
- Otherwise → `ONLINE`

The board embed shows: overall status, uptime, Discord API latency, MongoDB
state, maintenance state (+reason), last heartbeat, affected components.
Edits are throttled to one per 5 minutes per guild unless the state signature
changes; state transitions force an immediate refresh.

## Triggers

Status boards refresh on: startup, every 60 s (throttled), gateway
`shardDisconnect`/`shardResume`, MongoDB `disconnected`/`reconnected`,
`/maintenance enable|disable`, `/status board`, `/status announce`,
`/status channel`.

## Commands

- `/status health` — computed state + reasons (owner)
- `/status board` — force refresh (owner)
- `/status announce <state> [title] [message]` — manual announcement (owner)
- `/status channel <channel>` — set bot-wide status channel override (owner)
- `/status list` — recent announcements (owner)

## Channel resolution

Priority: KV override (`/status channel`) → `HARDYX_STATUS_CHANNEL_ID` env →
per-guild `announcements.statusChannelId` config → channel named `status`.
No channels are created; existing `#status` channels are reused.

## External uptime monitoring

OFFLINE detection cannot be done by the bot itself. HARDYX supports **outbound
heartbeats**: it POSTs an authenticated JSON payload to a configurable endpoint
on an interval. Your external monitor alerts when heartbeats stop and recovers
when they resume.

Configuration (`.env`):

```
HARDYX_HEARTBEAT_URL=https://your-monitor.example/heartbeat
HARDYX_HEARTBEAT_SECRET=change-me-long-random-string
HARDYX_HEARTBEAT_INTERVAL_SEC=60
```

Payload: `{ bot, status, ts, uptimeSec, pingMs, mongo, maintenance }` with
`Authorization: Bearer <secret>`. The secret is never logged or posted to
Discord. Recommended external services: UptimeRobot (heartbeat monitor),
Healthchecks.io, Better Stack, or a tiny Cloudflare Worker. If you do not
configure a URL, the feature stays off and nothing is sent anywhere.

## Troubleshooting

- **Board not updating** — check `#hardyx-logs` for `statusboard.update_failed`
  (missing channel/permissions) and verify the bot can send embeds.
- **Duplicate boards** — the message ID is stored per guild; if duplicates
  appear, delete extras and run `/status board`.
- **Always DEGRADED** — `/status health` shows the affected component
  (mongodb/gateway/heartbeat/maintenance).
