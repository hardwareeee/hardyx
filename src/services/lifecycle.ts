import { Client, TextChannel } from "discord.js";
import mongoose from "mongoose";
import { getKV, setKV } from "./data";
import { findStatusChannel } from "./status";
import { computeBoardState, refreshStatusBoards, markBoardsOffline } from "./statusboard";
import { stopScheduler, isMaintenanceMode } from "./scheduler";
import { techLog } from "./techlog";
import { audit } from "./audit";
import { findBotChannel } from "./channels";
import { createEmbed, HARDYX_COLORS } from "../utils/embeds";
import { isBotOnline, lastHeartbeatAt } from "./status";

// ---------------------------------------------------------------------------
// Persisted lifecycle state (survives restarts via MongoDB / KV)
// ---------------------------------------------------------------------------

const K = {
  state: "lifecycle:state", // "running" | "stopping"
  startupAt: "lifecycle:startupAt",
  shutdownAt: "lifecycle:shutdownAt",
  shutdownReason: "lifecycle:shutdownReason",
  session: "lifecycle:session",
};

export type RestartKind = "none" | "planned" | "graceful" | "unexpected" | "unknown";

export interface LifecycleInfo {
  sessionId: string;
  startupAt: number;
  restartKind: RestartKind;
  previousStartupAt: number;
  previousShutdownAt: number;
  previousShutdownReason: string;
}

let botVersion = "unknown";
for (const p of ["../../../package.json", "../../package.json", "../../../../package.json"]) {
  try {
    botVersion = require(p).version ?? "unknown";
    break;
  } catch { /* try next */ }
}

/**
 * Deletes all previous HARDYX messages in a status channel (old lifecycle
 * notifications AND superseded status boards). Keeps every ID in `keepIds`
 * plus the current status board message.
 */
async function cleanupStatusChannel(client: Client, guild: import("discord.js").Guild, channel: TextChannel, keepIds: Set<string>): Promise<void> {
  try {
    const boardId = await getKV<string>(`statusmsg:${guild.id}`).catch((): null => null);
    if (boardId) keepIds.add(boardId);
    const messages = await channel.messages.fetch({ limit: 50 });
    const toDelete = messages.filter(
      (m) => m.author.id === client.user!.id && !keepIds.has(m.id),
    );
    for (const m of toDelete.values()) {
      await m.delete().catch((): null => null);
    }
    if (toDelete.size > 0) {
      techLog("INFO", "lifecycle.cleanup", `Removed ${toDelete.size} old status message(s) in guild ${guild.id}`, { channel: channel.id });
    }
  } catch (err) {
    techLog("WARNING", "lifecycle.cleanup_failed", `Guild ${guild.id}: ${String(err).slice(0, 200)}`);
  }
}

/** Runs cleanupStatusChannel for every guild that has a status channel. */
async function cleanupAllStatusChannels(client: Client, keepIds: Set<string>): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    try {
      const channel = await findStatusChannel(guild);
      if (channel) await cleanupStatusChannel(client, guild, channel, keepIds);
    } catch { /* per-guild */ }
  }
}

/**
 * Runs once per successful startup, AFTER MongoDB and Discord are connected.
 * Persists lifecycle state, classifies the restart, sends RESTART (if any)
 * then ONLINE notifications, and creates a NEW status board message.
 */
// Guard: lifecycle initialization must run exactly once per process, even if
// the gateway emits 'ready' more than once.
let lifecyclePromise: Promise<LifecycleInfo> | null = null;

export function initLifecycle(client: Client): Promise<LifecycleInfo> {
  if (!lifecyclePromise) {
    lifecyclePromise = initLifecycleInner(client).catch((err) => {
      lifecyclePromise = null; // allow retry on a subsequent ready
      throw err;
    });
  }
  return lifecyclePromise;
}

async function initLifecycleInner(client: Client): Promise<LifecycleInfo> {
  const sessionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const startupAt = Date.now();

  const prevState = await getKV<string>(K.state).catch((): null => null);
  const prevStartupAt = Number(await getKV<number>(K.startupAt).catch((): number => 0)) || 0;
  const prevShutdownAt = Number(await getKV<number>(K.shutdownAt).catch((): number => 0)) || 0;
  const prevReason = (await getKV<string>(K.shutdownReason).catch((): null => null)) ?? "";

  // Classification — "unexpected" ONLY when the previous run never recorded a
  // shutdown (state stayed "running"). A recorded "stopping" state means the
  // shutdown handler ran → planned or graceful.
  let restartKind: RestartKind = "none";
  if (prevState === "stopping") {
    restartKind = prevReason.startsWith("signal:") || prevReason === "planned" ? "planned" : "graceful";
  } else if (prevState === "running" && prevStartupAt > 0) {
    restartKind = "unexpected";
  } else if (prevState) {
    restartKind = "unknown";
  }

  await setKV(K.state, "running").catch((): null => null);
  await setKV(K.startupAt, startupAt).catch((): null => null);
  await setKV(K.session, sessionId).catch((): null => null);
  if (restartKind !== "none") {
    // Persisted so the public status board can display "Last Restart".
    await setKV("lifecycle:lastRestart", { kind: restartKind, at: startupAt }).catch((): null => null);
  }

  const info: LifecycleInfo = { sessionId, startupAt, restartKind, previousStartupAt: prevStartupAt, previousShutdownAt: prevShutdownAt, previousShutdownReason: prevReason };

  // All messages sent during THIS startup are kept; everything older is
  // deleted once, after the new status board exists.
  const keepIds = new Set<string>();

  // Notification messages (restart/online/stopped) are disabled — the public
  // #status channel shows ONLY the persistent HARDYX Status board. Lifecycle
  // events are still logged to #hardyx-logs and the owner audit channel.

  // 1) Restart classification — logged internally, not posted publicly.
  if (restartKind !== "none") {
    const kindLabel: Record<Exclude<RestartKind, "none">, string> = {
      planned: "Planned restart",
      graceful: "Graceful restart",
      unexpected: "Unexpected restart",
      unknown: "Restart (reason unknown)",
    };
    techLog("INFO", "lifecycle.restart", `Restart detected (${restartKind})`, { sessionId, previousShutdownAt: prevShutdownAt || undefined });
    await audit(client, { action: "lifecycle.restart", ownerId: "system", details: kindLabel[restartKind] });
  }

  // 2) Log the computed public state (board shows it; nothing extra is posted).
  const { state: boardState, reasons } = await computeBoardState(client);
  techLog(boardState === "ONLINE" ? "SUCCESS" : "WARNING", "lifecycle.status", `Startup state: ${boardState}`, { sessionId, reasons: reasons.join(",") || "none", mongo: mongoose.connection.readyState === 1 });
  await audit(client, { action: "lifecycle.online", ownerId: "system", details: `session=${sessionId} state=${boardState}` });

  // 3) New status board message for this session, then remove every older
  //    HARDYX message in the status channel (old boards + old notifications).
  await refreshStatusBoards(client, true, sessionId).catch((): number => 0);
  await cleanupAllStatusChannels(client, keepIds);

  // Detailed internal status → private owner-log channel only.
  await postStartupOwnerStatus(client, info).catch((): null => null);

  return info;
}

const MONGO_STATES: Record<number, string> = { 0: "disconnected", 1: "connected", 2: "connecting", 3: "disconnecting" };

function mongoStateLabel(): string {
  const rs = mongoose.connection.readyState;
  return `${MONGO_STATES[rs] ?? rs}${process.env.MONGODB_TOKEN ? "" : " (not configured)"}`;
}

/**
 * Sends a DETAILED internal status embed to the private owner-log channel.
 * Contains sensitive diagnostics (session IDs, DB state, heartbeat internals)
 * that must never appear in public channels. Never throws.
 */
async function postOwnerStatus(client: Client, title: string, fields: { name: string; value: string; inline?: boolean }[]): Promise<void> {
  try {
    const channel = await findBotChannel(client, "ownerlog", "owner-logs");
    if (!channel) return;
    const me = channel.guild.members.me;
    const perms = me ? channel.permissionsFor(me) : null;
    if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) return;
    await channel.send({
      embeds: [createEmbed({ color: HARDYX_COLORS.info, title: `🔒 ${title}`, fields, footer: `HARDYX v${botVersion} • Node ${process.version}` })],
    });
  } catch (err) {
    techLog("WARNING", "ownerstatus.failed", String(err));
  }
}

async function postStartupOwnerStatus(client: Client, info: LifecycleInfo): Promise<void> {
  const { state: boardState, reasons } = await computeBoardState(client);
  const hbAt = lastHeartbeatAt();
  const restartLabel = info.restartKind === "none" ? "No restart (first boot)" : info.restartKind;
  await postOwnerStatus(client, "HARDYX startup — internal status", [
    { name: "Session", value: `\`${info.sessionId}\``, inline: true },
    { name: "Version", value: `v${botVersion}`, inline: true },
    { name: "Startup", value: `<t:${Math.floor(info.startupAt / 1000)}:F>`, inline: true },
    { name: "Restart", value: restartLabel, inline: true },
    ...(info.previousStartupAt ? [{ name: "Prev Startup", value: `<t:${Math.floor(info.previousStartupAt / 1000)}:F>`, inline: true }] : []),
    ...(info.previousShutdownAt ? [{ name: "Prev Shutdown", value: `<t:${Math.floor(info.previousShutdownAt / 1000)}:F>`, inline: true }] : []),
    ...(info.previousShutdownReason ? [{ name: "Prev Reason", value: info.previousShutdownReason.slice(0, 100), inline: true }] : []),
    { name: "Public State", value: boardState, inline: true },
    { name: "Reasons", value: reasons.join(", ") || "none", inline: true },
    { name: "Discord Gateway", value: `status=${client.ws.status} ping=${Math.round(client.ws.ping)}ms`, inline: true },
    { name: "Guilds", value: String(client.guilds.cache.size), inline: true },
    { name: "MongoDB", value: mongoStateLabel(), inline: true },
    { name: "Heartbeat", value: hbAt ? `last <t:${Math.floor(hbAt / 1000)}:R> online=${isBotOnline()}` : "not started", inline: true },
    { name: "Maintenance", value: (await isMaintenanceMode().catch((): boolean => false)) ? "Yes" : "No", inline: true },
    { name: "Process Uptime", value: `${Math.floor(process.uptime())}s`, inline: true },
  ]);
}

let shutdownStarted = false;

/**
 * Graceful shutdown: persists state FIRST (so the next boot can classify the
 * restart), stops the scheduler, sends a STOPPED notification, then closes
 * MongoDB and destroys the Discord client.
 */
export async function gracefulShutdown(client: Client, signal: string): Promise<void> {
  if (shutdownStarted) return;
  shutdownStarted = true;

  const shutdownAt = Date.now();
  const reason = `signal:${signal}`;
  const sessionId = (await getKV<string>(K.session).catch((): null => null)) ?? "unknown";

  // Persist shutdown state BEFORE anything else — this is what lets the next
  // boot distinguish planned/graceful restarts from crashes.
  await setKV(K.state, "stopping").catch((): null => null);
  await setKV(K.shutdownAt, shutdownAt).catch((): null => null);
  await setKV(K.shutdownReason, reason).catch((): null => null);

  techLog("WARNING", "lifecycle.shutdown", `Graceful shutdown initiated (${signal})`, { sessionId });
  stopScheduler();

  // Flip the public status board to OFFLINE while Discord is still connected —
  // after client.destroy() nothing could update it anymore.
  await markBoardsOffline(client).catch((): void => undefined);

  // Public STOPPED post disabled — #status shows only the status board.
  // The shutdown is still recorded in lifecycle state, tech logs and audit.
  await audit(client, { action: "lifecycle.shutdown", ownerId: "system", details: signal });
  await postOwnerStatus(client, "HARDYX shutdown — internal status", [
    { name: "Session", value: `\`${sessionId}\``, inline: true },
    { name: "Signal", value: signal, inline: true },
    { name: "Shutdown", value: `<t:${Math.floor(shutdownAt / 1000)}:F>`, inline: true },
    { name: "Process Uptime", value: `${Math.floor(process.uptime())}s`, inline: true },
    { name: "MongoDB", value: mongoStateLabel(), inline: true },
    { name: "Discord Gateway", value: `status=${client.ws.status} ping=${Math.round(client.ws.ping)}ms`, inline: true },
  ]).catch((): null => null);

  try {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  } catch { /* ignore */ }
  try {
    client.destroy();
  } catch { /* ignore */ }
  process.exit(0);
}
