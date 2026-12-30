import { Client } from "discord.js";
import { createEmbed, HARDYX_COLORS, truncate } from "../utils/embeds";
import { findBotChannel } from "./channels";

export type TechSeverity = "INFO" | "SUCCESS" | "WARNING" | "ERROR" | "CRITICAL";

const SEVERITY_COLOR: Record<TechSeverity, number> = {
  INFO: HARDYX_COLORS.info,
  SUCCESS: HARDYX_COLORS.success,
  WARNING: HARDYX_COLORS.warning,
  ERROR: HARDYX_COLORS.error,
  CRITICAL: 0x6d1a1a,
};

const SEVERITY_RANK: Record<TechSeverity, number> = { INFO: 0, SUCCESS: 1, WARNING: 2, ERROR: 3, CRITICAL: 4 };

// Rate limiting / deduplication: identical events are suppressed for 60s and
// the channel receives at most one message per second.
const DEDUP_WINDOW_MS = 60_000;
const MIN_INTERVAL_MS = 1_000;
const recentEvents = new Map<string, number>();
let lastSentAt = 0;
let sendQueue: Promise<void> = Promise.resolve();

const SECRET_PATTERNS = [/mongodb(\+srv)?:\/\/[^\s"']+/gi, /[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{20,}/g, /(token|secret|password|authorization)["'\s:=]+[^\s"',}]+/gi];

function sanitize(text: string): string {
  let out = String(text ?? "");
  for (const secret of [process.env.TOKEN, process.env.MONGODB_TOKEN, process.env.HARDYX_GITHUB_TOKEN,
    process.env.HARDYX_HEARTBEAT_SECRET, process.env.HARDYX_GITHUB_WEBHOOK_SECRET]) {
    if (secret) out = out.split(secret).join("[redacted]");
  }
  out = out.replace(/Bearer\s+[^\s"',}]+/gi, "[redacted]");
  for (const p of SECRET_PATTERNS) out = out.replace(p, "[redacted]");
  return truncate(out, 1000);
}

/**
 * Writes a technical log entry. Always logs to the console; additionally posts
 * a branded embed to the configured #hardyx-logs channel. Never throws.
 */
export function techLog(severity: TechSeverity, event: string, description = "", meta?: Record<string, unknown>): void {
  description = sanitize(description);
  const line = `[HARDYX][${severity}] ${event}${description ? ` — ${description}` : ""}`;
  if (SEVERITY_RANK[severity] >= SEVERITY_RANK.WARNING) console.error(line);
  else console.log(line);

  const key = `${severity}:${event}:${description}`;
  const now = Date.now();
  if ((recentEvents.get(key) ?? 0) > now - DEDUP_WINDOW_MS) return;
  recentEvents.set(key, now);
  if (recentEvents.size > 500) {
    for (const [k, t] of recentEvents) if (t < now - DEDUP_WINDOW_MS) recentEvents.delete(k);
  }

  sendQueue = sendQueue.then(() => sendTechEmbed(severity, event, description, meta)).catch((): null => null);
}

async function sendTechEmbed(severity: TechSeverity, event: string, description: string, meta?: Record<string, unknown>): Promise<void> {
  try {
    const wait = MIN_INTERVAL_MS - (Date.now() - lastSentAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastSentAt = Date.now();

    const client = (globalThis as any).__hardyxClient as Client | undefined;
    if (!client) return;
    const channel = await findBotChannel(client, "log", "hardyx-logs");
    if (!channel) return;

    const fields = meta
      ? Object.entries(meta).slice(0, 5).map(([k, v]) => ({ name: truncate(k, 100), value: sanitize(String(v)).slice(0, 100) || "-", inline: true }))
      : [];

    const embed = createEmbed({
      color: SEVERITY_COLOR[severity],
      title: `${severity === "CRITICAL" ? "🔥 " : ""}[${severity}] ${truncate(event, 200)}`,
      description: sanitize(description) || undefined,
      fields,
    });
    const me = channel.guild.members.me;
    const perms = me ? channel.permissionsFor(me) : null;
    if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) return;
    await channel.send({ embeds: [embed] });
  } catch {
    // Logging must never break the bot.
  }
}

/** Registers the client reference used by techLog (called once on ready). */
export function bindTechLogClient(client: Client): void {
  (globalThis as any).__hardyxClient = client;
}
