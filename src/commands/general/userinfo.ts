import { createEmbed, embedWithUser, HARDYX_COLORS } from "../../utils/embeds";
import { Command } from "../../structures/Command";

export default new Command({
  name: "userinfo",
  description: "Show information about a user.",
  options: [{ name: "user", description: "User (optional)", type: 6, required: false }],
  run: async ({ interaction }) => {
    const user = interaction.options.getUser("user") || interaction.user;
    const member = interaction.guild ? await interaction.guild.members.fetch(user.id).catch((): null => null) : null;
    const embed = createEmbed({
      color: HARDYX_COLORS.general,
      title: user.tag,
      fields: [
        { name: "ID", value: user.id, inline: true },
        { name: "Account Created", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true },
        ...(member ? [{ name: "Joined Server", value: `<t:${Math.floor(member.joinedTimestamp! / 1000)}:R>`, inline: true }] : []),
        ...(member ? [{ name: "Top Role", value: member.roles.highest.id === interaction.guild!.roles.everyone.id ? "@everyone" : `<@&${member.roles.highest.id}>`, inline: true }] : []),
        ...(member && member.premiumSince ? [{ name: "Boosting Since", value: `<t:${Math.floor(member.premiumSinceTimestamp / 1000)}:R>`, inline: true }] : []),
      ],
    });
    embedWithUser(embed, user);
    await interaction.reply({ embeds: [embed] });
  },
});
