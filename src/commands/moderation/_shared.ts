import { GuildMember, MessageFlags, PermissionFlagsBits, User } from "discord.js";
import { Command } from "../../structures/Command";
import { canModerate } from "../../utils/helpers";
import { createEmbed, createErrorEmbed, createModerationEmbed, embedWithUser, HARDYX_COLORS, sanitizeContent } from "../../utils/embeds";
import { recordModAction, ModAction } from "../../services/moderation";

interface ModOptions {
  permission: bigint;
  botPermission: bigint;
  action: ModAction;
  successTitle: string;
  failureTitle: string;
}

/** Shared executor for member-targeted moderation commands. */
export async function runMemberMod(
  interaction: import("../../typings/Command").ExtendedInteraction,
  opts: ModOptions,
  run: (member: GuildMember) => Promise<void>,
  extraFields?: { name: string; value: string; inline?: boolean }[],
) {
  const guild = interaction.guild;
  if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only", "This command only works in a server.")], flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason") || "No reason provided";
  const member = (await guild.members.fetch(targetUser.id).catch((): null => null)) as GuildMember | null;
  const botMember = guild.members.me;

  // Owner protection: the configured HARDYX owner cannot be moderated.
  const { isBotOwner } = await import("../../guards/owner");
  if (isBotOwner(targetUser.id)) {
    return interaction.reply({ embeds: [createErrorEmbed(opts.failureTitle, "The HARDYX owner cannot be moderated.")], flags: MessageFlags.Ephemeral });
  }

  const check = await canModerate(interaction.member as GuildMember, member, opts.permission, botMember, guild.ownerId);
  if (!check.ok) return interaction.reply({ embeds: [createErrorEmbed(opts.failureTitle, check.error!)], flags: MessageFlags.Ephemeral });

  try {
    await run(member!);
  } catch (error) {
    console.error(`[HARDYX] ${opts.action} failed:`, error);
    return interaction.reply({ embeds: [createErrorEmbed(opts.failureTitle, "Discord rejected this action. Check my permissions and role hierarchy.")], flags: MessageFlags.Ephemeral });
  }

  // Optional DM notification
  await targetUser.send({
    embeds: [createEmbed({ color: HARDYX_COLORS.moderation, title: `Moderation action: ${opts.action}`, description: `Server: **${guild.name}**\nReason: ${sanitizeContent(reason)}` })],
  }).catch((): null => null);

  await recordModAction({
    guild,
    moderator: interaction.user as User,
    target: member!.user,
    action: opts.action,
    reason,
    extraFields,
  });

  const embed = createModerationEmbed(opts.successTitle, `**${member!.user.tag}** has been ${opts.action}ed.\nReason: ${sanitizeContent(reason)}`);
  embedWithUser(embed, member!.user);
  await interaction.reply({ embeds: [embed] });
}

export { PermissionFlagsBits };
