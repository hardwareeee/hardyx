import { ActivityType, Client } from "discord.js";
import { getGuildConfig, getKV, setKV } from "./data";
import { createEmbed, HARDYX_COLORS, sanitizeContent } from "../utils/embeds";
import { processEndedGiveaways } from "./giveaways";
import { processEndedPolls } from "./polls";
import { formatDuration } from "../utils/helpers";
import Logger from "../logger";

const logger = new Logger();
let timer: NodeJS.Timeout | null = null;

const VARIABLES: Record<string, (guild: import("discord.js").Guild, user?: import("discord.js").User) => string> = {
  "{user}": (_g, u) => (u ? `<@${u.id}>` : "@user"),
  "{username}": (_g, u) => u?.username ?? "user",
  "{server}": (g) => g.name,
  "{memberCount}": (g) => String(g.memberCount),
};

export function applyVariables(template: string, guild: import("discord.js").Guild, user?: import("discord.js").User): string {
  let out = template;
  for (const [key, fn] of Object.entries(VARIABLES)) out = out.split(key).join(fn(guild, user));
  return out;
}

/** Periodic maintenance: ended giveaways, ended polls, scheduled messages. */
async function tick(client: Client): Promise<void> {
  try {
    await processEndedGiveaways(client);
    await processEndedPolls(client);

    for (const guild of client.guilds.cache.values()) {
      const config = await getGuildConfig(guild.id);
      const schedules = config.schedules ?? [];
      if (!schedules.length) continue;
      const now = Date.now();
      let changed = false;
      for (const s of schedules) {
        if (now - s.lastRun >= s.intervalMinutes * 60_000) {
          s.lastRun = now;
          changed = true;
          const channel = guild.channels.cache.get(s.channelId);
          if (channel?.isTextBased()) {
            const embed = createEmbed({
              color: HARDYX_COLORS.general,
              title: "📢 Scheduled Announcement",
              description: sanitizeContent(applyVariables(s.content, guild)),
            });
            await (channel as any).send({ embeds: [embed] }).catch((): null => null);
          }
        }
      }
      if (changed) {
        const { saveGuildConfig } = await import("./data");
        await saveGuildConfig(guild.id, config);
      }
    }
  } catch (error) {
    logger.error(`[HARDYX] Scheduler tick failed: ${String(error)}`);
  }
}

export function startScheduler(client: Client): void {
  if (timer) return;
  timer = setInterval(() => void tick(client), 30_000);
  timer.unref?.();
}

export function stopScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Presence config helpers (persisted bot-wide). */
export interface PresenceConfig {
  status: "online" | "idle" | "dnd" | "invisible";
  activity?: string;
  activityType?: string;
}

export async function getPresenceConfig(): Promise<PresenceConfig> {
  // No custom activity → the rotating auto-presence is used instead.
  return (await getKV<PresenceConfig>("presence")) ?? { status: "online" };
}

export async function savePresenceConfig(config: PresenceConfig): Promise<void> {
  await setKV("presence", config);
}

export async function isMaintenanceMode(): Promise<boolean> {
  return (await getKV<boolean>("maintenance")) === true;
}

export async function getMaintenanceMessage(): Promise<string> {
  return (await getKV<string>("maintenance:message")) ?? "";
}

export async function setMaintenanceMessage(message: string): Promise<void> {
  await setKV("maintenance:message", message.slice(0, 500));
}

export async function setMaintenanceMode(enabled: boolean): Promise<void> {
  await setKV("maintenance", enabled);
}

const ACTIVITY_TYPES: Record<string, Exclude<ActivityType, ActivityType.Custom>> = {
  playing: ActivityType.Playing,
  watching: ActivityType.Watching,
  listening: ActivityType.Listening,
  competing: ActivityType.Competing,
};

const PRESENCE_ROTATION_MS = 10_000;
let presenceTimer: NodeJS.Timeout | null = null;
let presenceStep = 0;

// Review stats for presence — cached for 60s so the 10s rotation doesn't
// hammer MongoDB with per-guild queries.
let ratingCache: { total: number; avg: number | null; at: number } = { total: 0, avg: null, at: 0 };

async function reviewStats(client: Client): Promise<{ total: number; avg: number | null }> {
  if (Date.now() - ratingCache.at < 60_000) return ratingCache;
  try {
    const { getRatingStats } = await import("./data");
    const guilds = [...client.guilds.cache.keys()];
    const stats = await Promise.all(guilds.map((id) => getRatingStats(id).catch((): null => null)));
    const total = stats.reduce((n, s) => n + (s?.total ?? 0), 0);
    const sum = stats.reduce((n, s) => n + (s?.sum ?? 0), 0);
    ratingCache = { total, avg: total > 0 ? Math.round((sum / total) * 10) / 10 : null, at: Date.now() };
  } catch {
    ratingCache.at = Date.now(); // keep stale values on failure
  }
  return ratingCache;
}

/** Live rotating presence entries — all values computed at apply time.
 *  The first entry is the customizable command (set via /presence or
 *  HARDYX_PRESENCE_COMMAND); the rest are locked and always rotate. */
async function presenceRotation(client: Client, custom?: { name: string; type: Exclude<ActivityType, ActivityType.Custom> }): Promise<{ name: string; type: Exclude<ActivityType, ActivityType.Custom> }[]> {
  const guilds = client.guilds?.cache?.size ?? 0;
  const cmds = Array.isArray((client as any).slashCommands) ? (client as any).slashCommands.length : 0;
  const reviews = await reviewStats(client);
  const reviewText = reviews.total === 0
    ? "0 reviews yet"
    : `${reviews.total} review${reviews.total === 1 ? "" : "s"} • ${reviews.avg}★ avg`;
  return [
    custom ?? { name: "/help", type: ActivityType.Playing },
    { name: `${guilds} server${guilds === 1 ? "" : "s"}`, type: ActivityType.Watching },
    { name: `${cmds} slash command${cmds === 1 ? "" : "s"}`, type: ActivityType.Watching },
    { name: reviewText, type: ActivityType.Watching },
    { name: "Moderation, tickets, reviews & more", type: ActivityType.Playing },
  ];
}

/**
 * Applies the bot presence. Priority:
 *  1. Maintenance mode → DND "Maintenance Mode"
 *  2. Otherwise → rotating presence: custom command (via /presence),
 *     server count, slash-command count, role — every 10s.
 */
export async function applyPresence(client: Client): Promise<void> {
  try {
    if (await isMaintenanceMode()) {
      client.user?.setPresence({
        status: "dnd",
        activities: [{ name: "Maintenance Mode", type: ActivityType.Playing }],
      });
      return;
    }
    const presence = await getPresenceConfig();
    const customName = (presence.activity ?? process.env.HARDYX_PRESENCE_COMMAND ?? "/help").slice(0, 32);
    const customType = ACTIVITY_TYPES[presence.activityType ?? "playing"] ?? ActivityType.Playing;
    const rotation = await presenceRotation(client, { name: customName, type: customType });
    const entry = rotation[presenceStep % rotation.length];
    presenceStep += 1;
    client.user?.setPresence({
      status: presence.status,
      activities: [{ name: entry.name.slice(0, 128), type: entry.type }],
    });
  } catch {
    // Presence failures must never crash the bot.
  }
}

/** Starts the 10-second presence rotation (no-op if already running). */
export function startPresenceRotation(client: Client): void {
  if (presenceTimer) return;
  presenceTimer = setInterval(() => void applyPresence(client), PRESENCE_ROTATION_MS);
  presenceTimer.unref?.();
}

export { formatDuration };
