import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { dbReady } from "../../services/data";
import { version } from "../../../package.json";

export default new Command({
  name: "system",
  description: "Show HARDYX system diagnostics (owner only).",
  ownerOnly: true,
  run: async ({ interaction, client }) => {
    const mem = process.memoryUsage();
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: "HARDYX System Diagnostics",
      fields: [
        { name: "Version", value: version, inline: true },
        { name: "Node.js", value: process.version, inline: true },
        { name: "Platform", value: `${process.platform} ${process.arch}`, inline: true },
        { name: "Uptime", value: `<t:${Math.floor((Date.now() - client.uptime!) / 1000)}:R>`, inline: true },
        { name: "Ping", value: `${client.ws.ping}ms`, inline: true },
        { name: "Database", value: dbReady() ? "🟢 MongoDB connected" : "🟡 In-memory (no MongoDB)", inline: true },
        { name: "Heap Used", value: `${(mem.heapUsed / 1024 / 1024).toFixed(1)} MB`, inline: true },
        { name: "RSS", value: `${(mem.rss / 1024 / 1024).toFixed(1)} MB`, inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed], flags: 64 });
  },
});
