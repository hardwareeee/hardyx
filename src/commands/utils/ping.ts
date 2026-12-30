import { Command } from "../../structures/Command";
import { createEmbed, embedWithUser, HARDYX_COLORS } from "../../utils/embeds";

export default new Command({
  name: "ping",
  description: "Check HARDYX's latency.",
  run: async ({ interaction, client }) => {
    const sent = await interaction.reply({
      embeds: [createEmbed({ color: HARDYX_COLORS.info, title: "Pong!", description: `Gateway latency: **${client.ws.ping}ms**` })],
      fetchReply: true,
    });
    const rtt = sent.createdTimestamp - interaction.createdTimestamp;
    await interaction.editReply({
      embeds: [createEmbed({ color: HARDYX_COLORS.info, title: "Pong!", description: `Gateway: **${client.ws.ping}ms**\nRound-trip: **${rtt}ms**` })],
    });
  },
});
