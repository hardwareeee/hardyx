import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { version } from "../../../package.json";

export default new Command({
  name: "botinfo",
  description: "Show information about HARDYX.",
  run: async ({ interaction, client }) => {
    const embed = createEmbed({
      color: HARDYX_COLORS.general,
      title: "HARDYX",
      thumbnail: client.user?.displayAvatarURL({ size: 256 }),
      fields: [
        { name: "Version", value: version, inline: true },
        { name: "Servers", value: String(client.guilds.cache.size), inline: true },
        { name: "Users", value: String(client.users.cache.size), inline: true },
        { name: "Commands", value: String(client.commands.size), inline: true },
        { name: "Library", value: "discord.js v14", inline: true },
        { name: "Uptime", value: `<t:${Math.floor((Date.now() - client.uptime!) / 1000)}:R>`, inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed] });
  },
});
