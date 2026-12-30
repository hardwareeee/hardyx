import { GuildMember, MessageFlags, PermissionFlagsBits, User } from "discord.js";
import { Command } from "../../structures/Command";
import { canModerate } from "../../utils/helpers";
import { createEmbed, createErrorEmbed, createModerationEmbed, embedWithUser, HARDYX_COLORS, sanitizeContent } from "../../utils/embeds";
import { recordModAction } from "../../services/moderation";
import { isBotOwner } from "../../guards/owner";

export default new Command({
  name: "untimeout",
  description: "Remove a member's timeout.",
  defaultMemberPermissions: PermissionFlagsBits.ModerateMembers,
  options: [
    { name: "user", description: "Member", type: 6, required: true },
    { name: "reason", description: "Reason", type: 3, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: MessageFlags.Ephemeral });
    const targetUser = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason") || "No reason provided";
    const member = (await guild.members.fetch(targetUser.id).catch((): null => null)) as GuildMember | null;

    if (isBotOwner(targetUser.id)) return interaction.reply({ embeds: [createErrorEmbed("Protected", "The HARDYX owner cannot be moderated.")], flags: MessageFlags.Ephemeral });
    const check = await canModerate(interaction.member as GuildMember, member, PermissionFlagsBits.ModerateMembers, guild.members.me, guild.ownerId);
    if (!check.ok) return interaction.reply({ embeds: [createErrorEmbed("Untimeout Failed", check.error!)], flags: MessageFlags.Ephemeral });

    try {
      await member!.timeout(null, `Timeout removed by ${interaction.user.tag}: ${reason}`);
    } catch {
      return interaction.reply({ embeds: [createErrorEmbed("Untimeout Failed", "Discord rejected this action.")], flags: MessageFlags.Ephemeral });
    }

    await targetUser.send({ embeds: [createEmbed({ color: HARDYX_COLORS.moderation, title: "Timeout Removed", description: `Your timeout in **${guild.name}** was removed.\nReason: ${sanitizeContent(reason)}` })] }).catch((): null => null);
    await recordModAction({ guild, moderator: interaction.user as User, target: member!.user, action: "untimeout", reason });

    const embed = createModerationEmbed("Timeout Removed", `**${member!.user.tag}** is no longer timed out.\nReason: ${sanitizeContent(reason)}`);
    embedWithUser(embed, member!.user);
    await interaction.reply({ embeds: [embed] });
  },
});
