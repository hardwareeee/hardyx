import { canPost } from "../../guards/channel";
import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createSuccessEmbed, HARDYX_COLORS, sanitizeContent } from "../../utils/embeds";

export default new Command({
  name: "say",
  guildOnly: true,
  description: "Send a message as HARDYX.",
  options: [{ name: "message", description: "Message to send", type: 3, required: true }],
  defaultMemberPermissions: PermissionFlagsBits.ManageMessages,
  run: async ({ interaction }) => {
    if (!canPost(interaction.member, interaction.channelId)) return interaction.reply({ content: "Cannot post in this channel.", flags: 64 });
    const message = interaction.options.getString("message", true);
    if (message.length > 2000) {
      return interaction.reply({ embeds: [createEmbed({ color: HARDYX_COLORS.error, title: "Error", description: "Messages may not exceed 2,000 characters." })], flags: 64 });
    }
    await interaction.channel?.send({
      embeds: [createEmbed({ color: HARDYX_COLORS.general, description: sanitizeContent(message) })],
    });
    await interaction.reply({ embeds: [createSuccessEmbed("Sent", "Your message was sent.")], flags: 64 });
  },
});
