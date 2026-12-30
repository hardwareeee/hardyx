import { MessageFlags } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, embedWithUser, HARDYX_COLORS } from "../../utils/embeds";
import { getXp } from "../../services/data";
import { xpProgress } from "../../services/xp";

export default new Command({
  name: "rank",
  description: "Check your (or another user's) level and XP.",
  guildOnly: true,
  options: [{ name: "user", description: "User (optional)", type: 6, required: false }],
  run: async ({ interaction }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: MessageFlags.Ephemeral });
    const user = interaction.options.getUser("user") || interaction.user;
    const entry = await getXp(guild.id, user.id);
    const progress = await xpProgress(entry.xp, Math.max(1, entry.level));

    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: `${user.username}'s Rank`,
      fields: [
        { name: "Level", value: String(entry.level || 1), inline: true },
        { name: "XP", value: String(entry.xp), inline: true },
        { name: "Messages", value: String(entry.messages), inline: true },
        { name: "Progress", value: `${progress.current}/${progress.needed} XP (${progress.percent}%)`, inline: false },
      ],
    });
    embedWithUser(embed, user);
    await interaction.reply({ embeds: [embed] });
  },
});
