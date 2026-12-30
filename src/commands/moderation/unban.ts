import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createModerationEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { recordModAction } from "../../services/moderation";

export default new Command({
  name: "unban",
  description: "Unban a user by ID or mention.",
  defaultMemberPermissions: PermissionFlagsBits.BanMembers,
  options: [
    { name: "user", description: "User ID to unban", type: 6, required: true },
    { name: "reason", description: "Reason", type: 3, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: 64 });
    const user = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason") || "No reason provided";

    const ban = await guild.bans.fetch(user.id).catch((): null => null);
    if (!ban) return interaction.reply({ embeds: [createErrorEmbed("Not Banned", `${user.tag} is not banned from this server.`)], flags: 64 });

    try {
      await guild.members.unban(user.id, `Unbanned by ${interaction.user.tag}: ${reason}`);
    } catch {
      return interaction.reply({ embeds: [createErrorEmbed("Unban Failed", "Discord rejected this action.")], flags: 64 });
    }

    await recordModAction({ guild, moderator: interaction.user, target: user, action: "unban", reason });
    await interaction.reply({ embeds: [createModerationEmbed("Member Unbanned", `**${user.tag}** has been unbanned.\nReason: ${reason}`)] });
  },
});
