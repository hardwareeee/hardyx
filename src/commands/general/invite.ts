import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS } from "../../utils/embeds";

export default new Command({
  name: "invite",
  description: "Get an invite link for HARDYX.",
  run: async ({ interaction, client }) => {
    const clientId = client.user!.id;
    const botInvite = `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=0&scope=bot%20applications.commands`;
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: "HARDYX Invite",
      description: `**Add HARDYX to your server:**\n${botInvite}`,
    });
    await interaction.reply({ embeds: [embed] });
  },
});
