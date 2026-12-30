import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS } from "../../utils/embeds";

export default new Command({
  name: "serverstats",
  description: "Show statistics across all servers HARDYX is in (owner only).",
  ownerOnly: true,
  run: async ({ interaction, client }) => {
    let members = 0;
    let channels = 0;
    for (const guild of client.guilds.cache.values()) {
      members += guild.memberCount;
      channels += guild.channels.cache.size;
    }
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: "HARDYX Network Statistics",
      fields: [
        { name: "Servers", value: String(client.guilds.cache.size), inline: true },
        { name: "Total Members", value: String(members), inline: true },
        { name: "Channels", value: String(channels), inline: true },
        { name: "Cached Users", value: String(client.users.cache.size), inline: true },
        { name: "Uptime", value: `<t:${Math.floor((Date.now() - client.uptime!) / 1000)}:R>`, inline: true },
        { name: "Ping", value: `${client.ws.ping}ms`, inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed], flags: 64 });
  },
});
