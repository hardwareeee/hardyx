import { Guild, GuildMember, Message } from "discord.js";
import { addXp, getGuildConfig, getLeaderboard, getXp } from "./data";
import { createEmbed, HARDYX_COLORS } from "../utils/embeds";
import { sendLog } from "./logging";

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** Award XP for a message if levels are enabled and the user is eligible. */
export async function awardMessageXp(message: Message): Promise<{ leveledUp: boolean; newLevel: number } | null> {
  const guild = message.guild;
  if (!guild || message.author.bot) return null;
  const config = await getGuildConfig(guild.id);
  const levels = config.levels;
  if (!levels?.enabled) return null;

  if (levels.excludedChannels.includes(message.channelId)) return null;
  const member = message.member ?? (await guild.members.fetch(message.author.id).catch((): null => null));
  if (member && levels.excludedRoles.some((r) => member.roles.cache.has(r))) return null;

  const now = Date.now();
  const current = await getXp(guild.id, message.author.id);
  const cooldownMs = (levels.cooldownSec ?? 60) * 1000;
  if (current.lastMessageAt && now - current.lastMessageAt < cooldownMs) return null;

  const base = randomInt(levels.minXp ?? 15, levels.maxXp ?? 25);
  const amount = Math.round(base * (levels.xpMultiplier ?? 1));
  const result = await addXp(guild.id, message.author.id, amount);

  if (result.leveledUp) {
    const embed = createEmbed({
      color: HARDYX_COLORS.success,
      title: "Level Up!",
      description: `**${message.author.tag}** reached level **${result.newLevel}**!`,
    });
    embed.setThumbnail(message.author.displayAvatarURL());
    const targetId = levels.levelUpChannelId || message.channelId;
    const channel = guild.channels.cache.get(targetId);
    if (channel?.isTextBased()) {
      await (channel as { send: (p: unknown) => Promise<unknown> }).send({ embeds: [embed] }).catch((): null => null);
    } else {
      await message.author.send({ embeds: [embed] }).catch((): null => null);
    }
  }
  return result;
}

export async function xpProgress(xp: number, level: number): Promise<{ current: number; needed: number; percent: number }> {
  const { xpForLevel } = await import("./data");
  const floor = xpForLevel(level);
  const ceil = xpForLevel(level + 1);
  const current = xp - floor;
  const needed = ceil - floor;
  return { current, needed, percent: Math.min(100, Math.round((current / needed) * 100)) };
}

export { getLeaderboard, getXp, getGuildConfig };
export type { Guild, GuildMember };
