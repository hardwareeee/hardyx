import { EmbedBuilder, Guild, GuildMember, User } from "discord.js";
import { createCase, countActiveWarnings, getCases, clearWarning, ModCaseData, updateGuildConfig } from "./data";
import { sendModLog } from "./logging";
import { createModerationEmbed, embedWithUser, truncate } from "../utils/embeds";
import { formatDuration } from "../utils/helpers";

export type ModAction =
  | "warn"
  | "kick"
  | "ban"
  | "unban"
  | "softban"
  | "timeout"
  | "untimeout"
  | "purge"
  | "slowmode"
  | "lock"
  | "unlock"
  | "nick"
  | "role add"
  | "role remove"
  | "untimeout-auto";

export interface ModCaseInput {
  guild: Guild;
  moderator: User;
  target?: User | GuildMember | null;
  targetTag?: string;
  action: ModAction;
  reason: string;
  durationMs?: number;
  extraFields?: { name: string; value: string; inline?: boolean }[];
}

/** Create a moderation case record and post the moderation log embed. */
export async function recordModAction(input: ModCaseInput): Promise<ModCaseData> {
  const targetUser = input.target instanceof GuildMember ? input.target.user : (input.target as User | null);
  const targetId = targetUser?.id ?? "unknown";
  const targetTag = input.targetTag ?? targetUser?.tag ?? "Unknown";

  const modCase = await createCase({
    guildId: input.guild.id,
    userId: targetId === "unknown" ? "" : targetId,
    moderatorId: input.moderator.id,
    action: input.action,
    reason: truncate(input.reason, 500),
  });

  const embed = createModerationEmbed(`Case #${modCase.caseId}: ${input.action}`);
  embedWithUser(embed, input.moderator);
  embed.addFields(
    { name: "User", value: targetTag, inline: true },
    { name: "Moderator", value: input.moderator.tag, inline: true },
    { name: "Reason", value: truncate(input.reason, 1024), inline: false },
  );
  if (input.durationMs) embed.addFields({ name: "Duration", value: formatDuration(input.durationMs), inline: true });
  for (const f of input.extraFields ?? []) embed.addFields({ name: f.name, value: truncate(f.value, 1024), inline: f.inline ?? false });

  await sendModLog(input.guild, embed);
  return modCase;
}

/** Build a cases embed for `/warnings` and `/history`. */
export function casesEmbed(cases: ModCaseData[], title: string, userTag?: string): EmbedBuilder {
  const embed = createModerationEmbed(title);
  if (userTag) embedWithUser(embed, { displayAvatarURL: () => "" } as unknown as User);
  if (!cases.length) {
    embed.setDescription("No moderation cases found.");
    return embed;
  }
  const lines = cases.slice(0, 15).map((c) => {
    const status = c.cleared ? " _(cleared)_" : "";
    return `**#${c.caseId}** ${c.action} — <t:${Math.floor(c.createdAt / 1000)}:R> by <@${c.moderatorId}>${status}\n└ ${truncate(c.reason, 200)}`;
  });
  embed.setDescription(truncate(lines.join("\n"), 4000));
  if (cases.length > 15) embed.setFooter({ text: `HARDYX • showing 15 of ${cases.length} cases` });
  return embed;
}

/**
 * Apply configured automatic punishments when a user's active warning count
 * reaches a threshold. Returns a description of actions taken, or null.
 */
export async function applyWarnThresholds(guild: Guild, userId: string, userTag: string): Promise<string[]> {
  const { getGuildConfig } = await import("./data");
  const config = await getGuildConfig(guild.id);
  const actions = config.warnActions ?? [];
  if (!actions.length) return [];

  const warnCount = await countActiveWarnings(guild.id, userId);
  const triggered = actions.filter((a) => warnCount >= a.count);
  if (!triggered.length) return [];

  const member = await guild.members.fetch(userId).catch((): null => null);
  const results: string[] = [];

  for (const action of triggered.sort((a, b) => b.count - a.count)) {
    try {
      if (action.action === "timeout" && member?.moderatable) {
        await member.timeout((action.durationMinutes ?? 10) * 60_000, `Automatic punishment: ${warnCount} warnings`);
        results.push(`timeout (${action.durationMinutes ?? 10}m)`);
        await recordModAction({
          guild, moderator: guild.client.user!, target: member.user, action: "timeout",
          reason: `Automatic: reached ${warnCount} warnings`, durationMs: (action.durationMinutes ?? 10) * 60_000,
          extraFields: [{ name: "Automatic", value: "Yes — warning threshold", inline: true }],
        });
      } else if (action.action === "kick" && member?.kickable) {
        await member.kick(`Automatic punishment: ${warnCount} warnings`);
        results.push("kick");
        await recordModAction({ guild, moderator: guild.client.user!, target: member.user, action: "kick", reason: `Automatic: reached ${warnCount} warnings` });
      } else if (action.action === "ban" && member?.bannable) {
        await member.ban({ reason: `Automatic punishment: ${warnCount} warnings` });
        results.push("ban");
        await recordModAction({ guild, moderator: guild.client.user!, target: member.user, action: "ban", reason: `Automatic: reached ${warnCount} warnings` });
      }
    } catch {
      results.push(`${action.action} (failed)`);
    }
  }
  if (results.length) {
    const { sendLog } = await import("./logging");
    const { createWarningEmbed } = await import("../utils/embeds");
    await sendLog(guild, "security", createWarningEmbed("Automod Action", `${userTag} received automatic punishment: ${results.join(", ")} (${warnCount} warnings)`));
  }
  return results;
}

export { clearWarning, countActiveWarnings, updateGuildConfig };
