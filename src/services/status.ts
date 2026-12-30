import { Client, Guild, GuildBasedChannel, TextChannel } from "discord.js";
import { getGuildConfig, updateGuildConfig, getKV, setKV, createAnnouncement, findAnnouncement, getAnnouncements, AnnouncementData } from "./data";
import { techLog } from "./techlog";
import { createEmbed, HARDYX_COLORS } from "../utils/embeds";

export type StatusState =
  | "operational"
  | "restart"
  | "maintenance_scheduled"
  | "maintenance"
  | "maintenance_completed"
  | "degraded"
  | "outage"
  | "incident"
  | "restored"
  | "info";

export const STATUS_STATES: StatusState[] = [
  "operational",
  "restart",
  "maintenance_scheduled",
  "maintenance",
  "maintenance_completed",
  "degraded",
  "outage",
  "incident",
  "restored",
  "info",
];

export const STATUS_META: Record<StatusState, { label: string; color: number; emoji: string }> = {
  operational: { label: "Operational", color: HARDYX_COLORS.success, emoji: "🟢" },
  restart: { label: "Restart", color: HARDYX_COLORS.info, emoji: "🔄" },
  maintenance_scheduled: { label: "Maintenance Scheduled", color: HARDYX_COLORS.warning, emoji: "🛠️" },
  maintenance: { label: "Maintenance", color: HARDYX_COLORS.warning, emoji: "🛠️" },
  maintenance_completed: { label: "Maintenance Completed", color: HARDYX_COLORS.success, emoji: "✅" },
  degraded: { label: "Degraded Performance", color: HARDYX_COLORS.warning, emoji: "🟡" },
  outage: { label: "Service Outage", color: HARDYX_COLORS.error, emoji: "🔴" },
  incident: { label: "Critical Incident", color: HARDYX_COLORS.error, emoji: "🚨" },
  restored: { label: "Service Restored", color: HARDYX_COLORS.success, emoji: "✅" },
  info: { label: "Information", color: HARDYX_COLORS.info, emoji: "ℹ️" },
};

// ---------------------------------------------------------------------------
// Heartbeat — only verified heartbeats may report the bot as online
// ---------------------------------------------------------------------------

const HEARTBEAT_INTERVAL_MS = 30_000;
const HEARTBEAT_STALE_MS = 90_000;
const HEARTBEAT_KEY = "hardyx:heartbeat";
const HEARTBEAT_PERSIST_TICKS = 2; // ~60s

let lastHeartbeat = 0;
let lastTickAt = 0;
let heartbeatTimer: NodeJS.Timeout | null = null;
let heartbeatAlerted = false;
let heartbeatTicks = 0;

export function isBotOnline(): boolean {
  return lastHeartbeat > 0 && Date.now() - lastHeartbeat < HEARTBEAT_STALE_MS;
}

/** Timestamp of the last confirmed heartbeat (0 if none). */
export function lastHeartbeatAt(): number {
  return lastHeartbeat;
}

/**
 * Timestamp of the heartbeat persisted by the previous process, used to
 * distinguish a clean start from an unexpected restart.
 */
export async function getPersistedHeartbeat(): Promise<number> {
  try {
    const v = await getKV<number | string>(HEARTBEAT_KEY);
    return typeof v === "number" ? v : Number(v ?? 0) || 0;
  } catch {
    return 0;
  }
}

export async function clearPersistedHeartbeat(): Promise<void> {
  try {
    await setKV(HEARTBEAT_KEY, 0);
  } catch {
    // non-fatal
  }
}

/**
 * Starts the heartbeat loop. Call once on client ready.
 * Publishes degraded/restored notices if the heartbeat stalls.
 */
export function startStatusHeartbeat(client: Client): void {
  if (heartbeatTimer) return;
  lastHeartbeat = Date.now();
  lastTickAt = Date.now();
  heartbeatTimer = setInterval(() => {
    const now = Date.now();
    // A gap larger than the stale window means the event loop was stalled.
    const stalled = now - lastTickAt > HEARTBEAT_STALE_MS;
    lastTickAt = now;
    lastHeartbeat = now;
    heartbeatTicks++;
    void (async () => {
      if (heartbeatTicks % HEARTBEAT_PERSIST_TICKS === 0) {
        try {
          await setKV(HEARTBEAT_KEY, lastHeartbeat);
        } catch {
          // non-fatal
        }
      }
      if (stalled !== heartbeatAlerted) {
        heartbeatAlerted = stalled;
        // #status shows only the board — force-refresh it on stall/restore.
        const { refreshStatusBoards } = await import("./statusboard");
        await refreshStatusBoards(client, true).catch((): number => 0);
        techLog(stalled ? "WARNING" : "SUCCESS", stalled ? "heartbeat.stalled" : "heartbeat.restored",
          stalled ? "HARDYX heartbeat stalled — event loop may be blocked." : "HARDYX heartbeat restored.");
      }
    })();
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref?.();
}

// ---------------------------------------------------------------------------
// Channel resolution — configured IDs take priority, name lookup is fallback
// ---------------------------------------------------------------------------

function isTextChannel(ch: GuildBasedChannel | null | undefined): ch is TextChannel {
  return !!ch && ch.isTextBased() && "send" in ch;
}

export async function findStatusChannel(guild: Guild): Promise<TextChannel | null> {
  return findChannelForKind(guild, "status");
}

export async function findChangelogChannel(guild: Guild): Promise<TextChannel | null> {
  return findChannelForKind(guild, "changelogs");
}

async function findChannelForKind(guild: Guild, kind: "status" | "changelogs"): Promise<TextChannel | null> {
  try {
    const cfg = await getGuildConfig(guild.id);
    const id = kind === "status" ? cfg.announcements?.statusChannelId : cfg.announcements?.changelogChannelId;
    if (id) {
      const ch = guild.channels.cache.get(id);
      if (isTextChannel(ch)) return ch;
    }
  } catch {
    // fall through to name lookup
  }
  const name = kind === "status" ? "status" : "changelogs";
  const lower = name.toLowerCase();
  const found = guild.channels.cache.find((c) => c.name.toLowerCase() === lower && isTextChannel(c));
  if (found) return found as TextChannel;
  // Bot-wide env override (e.g. HARDYX_STATUS_CHANNEL_ID) as a last resort.
  const envId = kind === "status" ? process.env.HARDYX_STATUS_CHANNEL_ID : process.env.HARDYX_CHANGELOG_CHANNEL_ID;
  if (envId) {
    const envCh = guild.channels.cache.get(envId);
    if (isTextChannel(envCh)) return envCh;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Publishing
// ---------------------------------------------------------------------------

export interface PublishStatusOptions {
  title?: string;
  description?: string;
  scheduledFor?: string;
  publishedBy?: string;
  dedupKey?: string;
  force?: boolean;
}

/**
 * Publishes a status announcement to a guild's status channel.
 * Deduplicates on (guildId, type, dedupKey) so repeated heartbeats or retries
 * cannot create duplicate messages.
 */
export async function publishStatus(
  client: Client,
  guild: Guild,
  state: StatusState,
  opts: PublishStatusOptions = {},
): Promise<AnnouncementData | null> {
  const meta = STATUS_META[state];
  const title = opts.title ?? meta.label;
  const dedupKey = (opts.dedupKey ?? `${state}:${title}`).slice(0, 200);

  try {
    const channel = await findStatusChannel(guild);
    if (!channel) return null;

    if (!opts.force) {
      const existing = await findAnnouncement(guild.id, "status", dedupKey);
      if (existing && existing.publishStatus === "published") {
        return existing; // duplicate suppressed
      }
    }

    const embed = createEmbed({
      title: `${meta.emoji} ${title}`,
      description: opts.description ?? `HARDYX status: **${meta.label}**.`,
      color: meta.color,
      fields: [
        { name: "Status", value: meta.label, inline: true },
        { name: "State", value: state, inline: true },
        ...(opts.scheduledFor ? [{ name: "Scheduled", value: opts.scheduledFor, inline: true }] : []),
      ],
    });

    // Verify bot permissions before publishing
    const me = guild.members.me;
    const perms = me ? channel.permissionsFor(me) : null;
    if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) {
      throw new Error("Missing SendMessages/EmbedLinks permission in the status channel");
    }

    const msg = await channel.send({ embeds: [embed] });

    const record = await createAnnouncement({
      guildId: guild.id,
      type: "status",
      dedupKey,
      title,
      state,
      channelId: channel.id,
      messageId: msg.id,
      publishedBy: opts.publishedBy ?? "system",
      publishStatus: "published",
      error: "",
    });

    await updateGuildConfigAnnounce(guild.id, state);
    return record;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await createAnnouncement({
      guildId: guild.id,
      type: "status",
      dedupKey: `${dedupKey}:failed:${Date.now()}`,
      title,
      state,
      channelId: "",
      messageId: "",
      publishedBy: opts.publishedBy ?? "system",
      publishStatus: "failed",
      error: message.slice(0, 500),
    }).catch((): undefined => undefined);
    techLog("ERROR", "status.publish_failed", `Failed to publish "${title}" in guild ${guild.id}: ${message}`);
    return null;
  }
}

/** Broadcasts a status to every guild that has a resolvable status channel. */
export async function announceToStatusChannels(
  client: Client,
  state: StatusState,
  opts: PublishStatusOptions = {},
): Promise<number> {
  let count = 0;
  for (const guild of client.guilds.cache.values()) {
    try {
      const result = await publishStatus(client, guild, state, opts);
      if (result?.publishStatus === "published") count++;
    } catch {
      // per-guild failure is already logged inside publishStatus
    }
  }
  return count;
}

async function updateGuildConfigAnnounce(guildId: string, state: StatusState): Promise<void> {
  await updateGuildConfig(guildId, (cfg) => {
    cfg.announcements = { ...(cfg.announcements ?? {}), statusState: state };
  });
}

/** Recent status announcements for a guild (dashboard-ready listing). */
export async function listStatusAnnouncements(guildId: string, limit = 10): Promise<AnnouncementData[]> {
  return getAnnouncements(guildId, "status", limit);
}
