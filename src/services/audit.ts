import { Client } from "discord.js";
import { createEmbed, HARDYX_COLORS, truncate } from "../utils/embeds";
import { findBotChannel } from "./channels";
import { recordAuditEvent } from "./data";
import { techLog } from "./techlog";

export interface AuditEntry {
  action: string;
  ownerId: string;
  guildId?: string;
  details?: string;
  success?: boolean;
}

const SECRET_PATTERNS = [/mongodb(\+srv)?:\/\/[^\s"']+/gi, /[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{20,}/g, /(token|secret|password|authorization)["'\s:=]+[^\s"',}]+/gi];

function sanitize(text: string): string {
  let out = truncate(String(text ?? ""), 500);
  for (const p of SECRET_PATTERNS) out = out.replace(p, "[redacted]");
  return out;
}

/**
 * Records a private owner audit event: persists it to MongoDB (AuditEvent
 * collection) and posts a branded embed to the configured owner-log channel.
 * Never throws — audit failures must not break commands.
 */
export async function audit(client: Client | null, entry: AuditEntry): Promise<void> {
  const success = entry.success !== false;
  const details = sanitize(entry.details ?? "");

  await recordAuditEvent({
    action: truncate(entry.action, 100),
    ownerId: entry.ownerId,
    guildId: entry.guildId ?? "",
    details,
    success,
  }).catch((err) => {
    techLog("WARNING", "audit.db_write_failed", String(err));
  });

  if (!client) return;
  try {
    const channel = await findBotChannel(client, "ownerlog", "owner-logs");
    if (!channel) return; // no owner-log channel configured — continue silently
    const me = channel.guild.members.me;
    const perms = me ? channel.permissionsFor(me) : null;
    if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) return;

    const embed = createEmbed({
      color: success ? HARDYX_COLORS.info : HARDYX_COLORS.error,
      title: `🔒 Owner Audit — ${truncate(entry.action, 150)}`,
      fields: [
        { name: "Owner", value: `<@${entry.ownerId}> (\`${entry.ownerId}\`)`, inline: true },
        { name: "Result", value: success ? "✅ Success" : "❌ Failed", inline: true },
        ...(entry.guildId ? [{ name: "Guild", value: `<#${entry.guildId}>`, inline: true }] : []),
        ...(details ? [{ name: "Details", value: details, inline: false }] : []),
      ],
    });
    await channel.send({ embeds: [embed] });
  } catch (err) {
    techLog("WARNING", "audit.discord_delivery_failed", String(err));
  }
}
