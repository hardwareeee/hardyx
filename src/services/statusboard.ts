import { Client, Guild } from "discord.js";
import mongoose from "mongoose";
import { getKV, setKV } from "./data";
import { createEmbed, HARDYX_COLORS, truncate } from "../utils/embeds";
import { findStatusChannel, isBotOnline } from "./status";
import { isMaintenanceMode, getMaintenanceMessage } from "./scheduler";
import { techLog } from "./techlog";

export type BoardState = "ONLINE" | "OFFLINE" | "DEGRADED" | "MAINTENANCE";

const STATE_META: Record<BoardState, { label: string; color: number; emoji: string }> = {
  ONLINE: { label: "All Systems Operational", color: HARDYX_COLORS.success, emoji: "🟢" },
  OFFLINE: { label: "Offline — Reconnecting", color: HARDYX_COLORS.error, emoji: "🔴" },
  DEGRADED: { label: "Degraded Performance", color: HARDYX_COLORS.warning, emoji: "🟡" },
  MAINTENANCE: { label: "Maintenance", color: HARDYX_COLORS.warning, emoji: "🛠️" },
};

const MIN_EDIT_INTERVAL_MS = 60 * 1000; // live-ish: refresh at most once per minute
const lastEdit = new Map<string, number>();
const lastSignature = new Map<string, string>();

function uptimeString(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m` : `${m}m ${Math.floor(sec % 60)}s`;
}

/** Computes the current overall health state. */
export async function computeBoardState(client: Client): Promise<{ state: BoardState; reasons: string[] }> {
  const reasons: string[] = [];
  if (await isMaintenanceMode().catch(() => false)) reasons.push("maintenance");
  if (process.env.MONGODB_TOKEN && mongoose.connection.readyState !== 1) reasons.push("mongodb");
  if (client.ws.status !== 0) reasons.push("gateway");
  if (!isBotOnline()) reasons.push("heartbeat");

  // Gateway down = bot cannot reach Discord at all → OFFLINE takes priority.
  if (reasons.includes("gateway")) return { state: "OFFLINE", reasons };
  if (reasons.includes("maintenance")) return { state: "MAINTENANCE", reasons };
  if (reasons.length > 0) return { state: "DEGRADED", reasons };
  return { state: "ONLINE", reasons };
}

async function statusChannelFor(guild: Guild) {
  const ch = await findStatusChannel(guild);
  if (ch) return ch;
  const envId = process.env.HARDYX_STATUS_CHANNEL_ID;
  if (envId) {
    const c = guild.channels.cache.get(envId);
    if (c?.isTextBased() && "send" in c) return c as import("discord.js").TextChannel;
  }
  return null;
}

const RESTART_LABELS: Record<string, string> = {
  planned: "Planned",
  graceful: "Graceful",
  unexpected: "Unexpected",
  unknown: "Unknown",
};

export function buildBoardEmbed(client: Client, state: BoardState, reasons: string[], maintenanceMessage: string, startedAt?: number, lastRestart?: { kind: string; at: number } | null) {
  const meta = STATE_META[state];
  // Public embed — no internal details (session IDs, DB state, heartbeat
  // internals). Technical diagnostics stay in #hardyx-logs / owner log.
  const fields = [
    { name: "Status", value: `${meta.emoji} **${meta.label}**`, inline: true },
    { name: "Uptime", value: uptimeString(Math.floor(process.uptime())), inline: true },
    { name: "Discord API", value: `${Math.round(client.ws.ping)}ms`, inline: true },
    { name: "Maintenance", value: state === "MAINTENANCE" ? `**Yes**${maintenanceMessage ? ` — ${truncate(maintenanceMessage, 80)}` : ""}` : "No", inline: true },
    ...(startedAt ? [{ name: "Started", value: `<t:${Math.floor(startedAt / 1000)}:F>`, inline: true }] : []),
    ...(lastRestart?.at ? [{ name: "Last Restart", value: `<t:${Math.floor(lastRestart.at / 1000)}:R> — ${RESTART_LABELS[lastRestart.kind] ?? "Unknown"}`, inline: true }] : []),
    { name: "Updated", value: `<t:${Math.floor(Date.now() / 1000)}:R>`, inline: true },
  ];
  const embed = createEmbed({
    color: meta.color,
    title: "HARDYX Status",
    description:
      state === "MAINTENANCE"
        ? "HARDYX is currently undergoing scheduled maintenance. Some features may be unavailable."
        : state === "OFFLINE"
          ? "HARDYX is currently offline or shutting down. Service may be interrupted."
          : state === "DEGRADED"
            ? "Some HARDYX services are experiencing issues. Core features may be affected."
            : undefined,
    fields,
  });
  return embed;
}

/**
 * Flips every guild's current status board to OFFLINE. Called during graceful
 * shutdown BEFORE the client is destroyed, so #status visibly shows the bot
 * going down instead of freezing on the last ONLINE state.
 */
export async function markBoardsOffline(client: Client): Promise<void> {
  const startedAt = await getKV<number>("lifecycle:startupAt").catch((): null => null) ?? undefined;
  const lastRestart = await getKV<{ kind: string; at: number }>("lifecycle:lastRestart").catch((): null => null);
  for (const guild of client.guilds.cache.values()) {
    try {
      const channel = await statusChannelFor(guild);
      if (!channel) continue;
      const msgId = await getKV<string>(`statusmsg:${guild.id}`).catch((): null => null);
      if (!msgId) continue;
      const message = await channel.messages.fetch(msgId).catch((): null => null);
      if (!message) continue;
      const embed = buildBoardEmbed(client, "OFFLINE", ["shutdown"], "", startedAt, lastRestart);
      await message.edit({ embeds: [embed] });
      lastSignature.set(guild.id, "OFFLINE|shutdown|");
      lastEdit.set(guild.id, Date.now());
    } catch (err) {
      techLog("WARNING", "statusboard.offline_failed", `Guild ${guild.id}: ${String(err).slice(0, 200)}`);
    }
  }
}

/**
 * Refreshes the persistent status embed in every guild that has a status
 * channel. Creates the message on first run, edits it afterwards, recovers
 * if it was deleted, and throttles edits to respect rate limits.
 */
export async function refreshStatusBoards(client: Client, force = false, sessionId?: string): Promise<number> {
  const { state, reasons } = await computeBoardState(client);
  const maintenanceMessage = state === "MAINTENANCE" ? await getMaintenanceMessage().catch((): string => "") : "";
  const startedAt = await getKV<number>("lifecycle:startupAt").catch((): null => null) ?? undefined;
  const lastRestart = await getKV<{ kind: string; at: number }>("lifecycle:lastRestart").catch((): null => null);
  let updated = 0;

  for (const guild of client.guilds.cache.values()) {
    try {
      const channel = await statusChannelFor(guild);
      if (!channel) continue;

      const signature = `${state}|${reasons.join(",")}|${maintenanceMessage}`;
      const last = lastEdit.get(guild.id) ?? 0;
      const changed = lastSignature.get(guild.id) !== signature;
      // A new startup session always posts a NEW status message; the periodic
      // refresh only edits the current one.
      const isNewSession = Boolean(sessionId);
      if (!force && !changed && Date.now() - last < MIN_EDIT_INTERVAL_MS) continue;
      if (isNewSession) {
        const seen = await getKV<string>(`statusboard:session:${guild.id}`).catch((): null => null);
        if (seen === sessionId) continue; // already created this session
      }

      const embed = buildBoardEmbed(client, state, reasons, maintenanceMessage, startedAt, lastRestart);
      // New session → keep the stored id so we can delete the old board
      // message after posting its replacement (keeps #status clean).
      const storedMsgId = await getKV<string>(`statusmsg:${guild.id}`).catch((): null => null);
      const previousMsgId = isNewSession ? storedMsgId : null;
      const msgId = isNewSession ? null : storedMsgId;
      const me = guild.members.me;
      const perms = me ? channel.permissionsFor(me) : null;
      if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) continue;

      let message = msgId ? await channel.messages.fetch(msgId).catch((): null => null) : null;
      if (message) {
        await message.edit({ embeds: [embed] });
      } else {
        message = await channel.send({ embeds: [embed] });
        await setKV(`statusmsg:${guild.id}`, message.id).catch((): null => null);
        if (isNewSession) {
          // Remove the previous session's board so only one status message exists.
          if (previousMsgId && previousMsgId !== message.id) {
            const old = await channel.messages.fetch(previousMsgId).catch((): null => null);
            await old?.delete().catch((): null => null);
          }
          await setKV(`statusboard:session:${guild.id}`, sessionId!).catch((): null => null);
          techLog("INFO", "statusboard.created", `New status board posted in guild ${guild.id} (session ${sessionId})`, { channel: channel.id });
        } else if (changed) {
          techLog("INFO", "statusboard.created", `Status board created in guild ${guild.id}`, { channel: channel.id });
        }
      }
      lastEdit.set(guild.id, Date.now());
      lastSignature.set(guild.id, signature);
      updated++;
    } catch (err) {
      techLog("WARNING", "statusboard.update_failed", `Guild ${guild.id}: ${String(err).slice(0, 200)}`);
    }
  }
  return updated;
}

let boardTimer: NodeJS.Timeout | null = null;
let lastTrim = 0;

/**
 * Periodic loop: refreshes status boards, trims old command stats and lets
 * the release checker run on its own schedule.
 */
export function startStatusBoard(client: Client): void {
  if (boardTimer) return;
  boardTimer = setInterval(() => {
    void (async () => {
      await refreshStatusBoards(client).catch((): number => 0);
      // Trim command stats roughly once an hour.
      if (Date.now() - lastTrim > 60 * 60 * 1000) {
        lastTrim = Date.now();
        const { trimCommandStats } = await import("./data");
        await trimCommandStats().catch((): null => null);
      }
    })();
  }, 60_000);
  boardTimer.unref?.();
}

/**
 * Attaches MongoDB state listeners that update technical logs and refresh the
 * public status boards on disconnect/reconnect.
 */
export function monitorDatabase(client: Client): void {
  mongoose.connection.on("disconnected", () => {
    techLog("ERROR", "mongodb.disconnected", "MongoDB connection lost — persistence unavailable until reconnect.");
    void refreshStatusBoards(client, true).catch((): number => 0);
  });
  mongoose.connection.on("reconnected", () => {
    techLog("SUCCESS", "mongodb.reconnected", "MongoDB connection restored.");
    void refreshStatusBoards(client, true).catch((): number => 0);
  });
}
