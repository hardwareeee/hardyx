import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getXp, xpForLevel } from "../../services/data";

export default new Command({
  name: "xp",
  description: "View XP statistics for yourself or the server.",
  guildOnly: true,
  options: [
    { name: "user", description: "User (optional)", type: 6, required: false },
    { name: "leaderboard", description: "Show top 5 instead", type: 5, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const showBoard = interaction.options.getBoolean("leaderboard");
    if (showBoard) {
      const { getLeaderboard } = await import("../../services/data");
      const top = await getLeaderboard(guild.id, 5);
      const lines = top.map((e, i) => `**${i + 1}.** <@${e.userId}> — ${e.xp} XP (level ${e.level})`);
      const embed = createEmbed({ color: HARDYX_COLORS.info, title: "Top XP", description: lines.length ? lines.join("\n") : "No data yet." });
      return interaction.reply({ embeds: [embed] });
    }
    const user = interaction.options.getUser("user") || interaction.user;
    const entry = await getXp(guild.id, user.id);
    const nextLevelXp = xpForLevel((entry.level || 1) + 1);
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: `${user.username}'s XP`,
      fields: [
        { name: "Level", value: String(entry.level || 1), inline: true },
        { name: "Total XP", value: String(entry.xp), inline: true },
        { name: "Messages", value: String(entry.messages), inline: true },
        { name: "Next Level", value: `${nextLevelXp} XP`, inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed] });
  },
});
