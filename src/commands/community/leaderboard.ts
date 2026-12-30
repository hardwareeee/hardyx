import { MessageFlags } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getLeaderboard, getAllXp } from "../../services/data";

export default new Command({
  name: "leaderboard",
  description: "Show the server XP leaderboard.",
  guildOnly: true,
  run: async ({ interaction }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: MessageFlags.Ephemeral });
    const top = await getLeaderboard(guild.id, 10);
    if (!top.length) {
      return interaction.reply({ embeds: [createEmbed({ color: HARDYX_COLORS.info, title: "Leaderboard", description: "No XP data yet. Chat to earn XP!" })] });
    }
    const all = await getAllXp(guild.id);
    const lines = top.map((e, i) => {
      const rank = all.filter((x) => x.xp > e.xp).length + 1;
      return `**${i + 1}.** <@${e.userId}> — Level ${e.level} • ${e.xp} XP`;
    });
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: `🏆 ${guild.name} Leaderboard`,
      description: lines.join("\n"),
    });
    await interaction.reply({ embeds: [embed] });
  },
});
