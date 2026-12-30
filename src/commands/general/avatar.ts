import { Command } from "../../structures/Command";
import { createEmbed, embedWithUser, HARDYX_COLORS } from "../../utils/embeds";

export default new Command({
  name: "avatar",
  description: "Show a user's avatar.",
  options: [{ name: "user", description: "User (optional)", type: 6, required: false }],
  run: async ({ interaction }) => {
    const user = interaction.options.getUser("user") || interaction.user;
    const embed = createEmbed({
      color: HARDYX_COLORS.general,
      title: `${user.username}'s Avatar`,
      image: user.displayAvatarURL({ size: 1024 }),
    });
    embedWithUser(embed, user);
    await interaction.reply({ embeds: [embed] });
  },
});
