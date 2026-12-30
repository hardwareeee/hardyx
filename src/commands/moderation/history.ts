import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createErrorEmbed } from "../../utils/embeds";
import { getCases } from "../../services/data";
import { casesEmbed } from "../../services/moderation";

export default new Command({
  name: "history",
  description: "View a member's full moderation history.",
  defaultMemberPermissions: PermissionFlagsBits.ModerateMembers,
  options: [{ name: "user", description: "Member", type: 6, required: true }],
  run: async ({ interaction }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: 64 });
    const user = interaction.options.getUser("user", true);
    const cases = await getCases(guild.id, user.id, 50);
    await interaction.reply({ embeds: [casesEmbed(cases, `Moderation History: ${user.tag}`)], flags: 64 });
  },
});
