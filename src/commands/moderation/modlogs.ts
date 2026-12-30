import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createErrorEmbed } from "../../utils/embeds";
import { getCases } from "../../services/data";
import { casesEmbed } from "../../services/moderation";

export default new Command({
  name: "modlogs",
  description: "View the most recent server moderation cases.",
  defaultMemberPermissions: PermissionFlagsBits.ModerateMembers,
  run: async ({ interaction }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: 64 });
    const cases = await getCases(guild.id, undefined, 15);
    await interaction.reply({ embeds: [casesEmbed(cases, "Recent Moderation Cases")] });
  },
});
