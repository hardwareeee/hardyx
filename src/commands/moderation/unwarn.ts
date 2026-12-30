import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createErrorEmbed, createSuccessEmbed } from "../../utils/embeds";
import { clearWarning, getCases } from "../../services/data";
import { isBotOwner } from "../../guards/owner";

export default new Command({
  name: "unwarn",
  description: "Remove the latest active warning from a member.",
  defaultMemberPermissions: PermissionFlagsBits.ModerateMembers,
  options: [
    { name: "user", description: "Member", type: 6, required: true },
    { name: "reason", description: "Reason for removing the warning", type: 3, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: MessageFlags.Ephemeral });
    const user = interaction.options.getUser("user", true);
    if (isBotOwner(user.id)) return interaction.reply({ embeds: [createErrorEmbed("Protected", "The HARDYX owner cannot be moderated.")], flags: MessageFlags.Ephemeral });

    const cleared = await clearWarning(guild.id, user.id);
    if (!cleared) return interaction.reply({ embeds: [createErrorEmbed("No Warning", `${user.tag} has no active warnings to remove.`)], flags: MessageFlags.Ephemeral });

    const remaining = (await getCases(guild.id, user.id, 500)).filter((c) => c.action === "warn" && !c.cleared).length;
    await interaction.reply({ embeds: [createSuccessEmbed("Warning Removed", `Cleared warning **#${cleared.caseId}** for **${user.tag}**. ${remaining} active warning(s) remaining.`)] });
  },
});
