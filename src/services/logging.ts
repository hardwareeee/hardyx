import { EmbedBuilder, Guild, TextChannel } from "discord.js";
import { getGuildConfig } from "./data";
import type { LogEventType } from "./data";
import { createLogEmbed, createModerationEmbed, sanitizeContent, truncate } from "../utils/embeds";

const LOG_EVENT_LABELS: Record<LogEventType, string> = {
  join: "Member Join",
  leave: "Member Leave",
  messageDelete: "Message Delete",
  messageEdit: "Message Edit",
  memberRoleChange: "Member Role Change",
  channelChange: "Channel Change",
  moderation: "Moderation",
  ticket: "Ticket",
  verification: "Verification",
  security: "Security",
};

/** Send a log embed to the channel configured for `eventType` (or the default mod log channel). */
export async function sendLog(guild: Guild | null, eventType: LogEventType, embed?: EmbedBuilder): Promise<void> {
  if (!guild) return;
  try {
    const config = await getGuildConfig(guild.id);
    let channelId = config.logs?.[eventType];
    if (!channelId && (eventType === "moderation" || eventType === "ticket")) channelId = config.modLogChannelId;
    if (!channelId) return;
    const channel = guild.channels.cache.get(channelId) as TextChannel | undefined;
    if (!channel?.isTextBased()) return;
    const logEmbed = embed ?? createLogEmbed(LOG_EVENT_LABELS[eventType]);
    if (!(logEmbed as any).data?.footer?.text) logEmbed.setFooter({ text: "HARDYX" });
    await channel.send({ embeds: [logEmbed] });
  } catch {
    // Logging must never crash the bot.
  }
}

export async function sendModLog(guild: Guild | null, embed: EmbedBuilder): Promise<void> {
  await sendLog(guild, "moderation", embed);
}

export { LOG_EVENT_LABELS };
export { sanitizeContent, truncate };
