import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getCommandStats } from "../../services/data";

export default new Command({
  name: "commandstats",
  description: "Show HARDYX command statistics (owner only).",
  ownerOnly: true,
  run: async ({ interaction, client }) => {
    const byDir = new Map<string, number>();
    for (const cmd of client.commands.values()) {
      const dir = cmd.directory || "general";
      byDir.set(dir, (byDir.get(dir) ?? 0) + 1);
    }
    const stats = await getCommandStats(10).catch((): never[] => []);
    const fields = [
      { name: "Total Commands", value: String(client.commands.size), inline: true },
      { name: "Registered Globally", value: String(client.slashCommands.length), inline: true },
      { name: "Servers", value: String(client.guilds.cache.size), inline: true },
      { name: "Events", value: String(client.events.size), inline: true },
      ...[...byDir.entries()].map(([dir, count]) => ({ name: dir, value: String(count), inline: true })),
    ];
    if (stats.length) {
      fields.push({
        name: "Top Commands (30d)",
        value: stats.map((s) => `\`${s.command}\` — ${s.uses} uses (${s.failures} failed, avg ${Math.round(s.avgDurationMs)}ms)`).join("\n").slice(0, 1000),
        inline: false,
      });
    }
    const embed = createEmbed({ color: HARDYX_COLORS.info, title: "HARDYX Command Statistics", fields });
    await interaction.reply({ embeds: [embed], flags: 64 });
  },
});
