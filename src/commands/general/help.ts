import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS, truncate } from "../../utils/embeds";

export default new Command({
  name: "help",
  description: "Show all HARDYX commands.",
  run: async ({ interaction, client }) => {
    const byDir = new Map<string, string[]>();
    for (const cmd of client.commands.values()) {
      const dir = cmd.directory || "general";
      if (!byDir.has(dir)) byDir.set(dir, []);
      byDir.get(dir)!.push(`\`/${cmd.name}\` — ${truncate(cmd.description || "No description", 100)}`);
    }
    const embed = createEmbed({
      color: HARDYX_COLORS.general,
      title: "HARDYX Commands",
      description: "Universal Discord management bot. Use `/help` anytime!",
    });
    for (const [dir, lines] of byDir) {
      embed.addFields({ name: `▸ ${dir.charAt(0).toUpperCase() + dir.slice(1)}`, value: truncate(lines.join("\n"), 1024) });
    }
    await interaction.reply({ embeds: [embed], flags: 64 });
  },
});
