import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS } from "../../utils/embeds";

export default new Command({
  name: "serverinfo",
  description: "Show information about this server.",
  guildOnly: true,
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const [owner, memberCount] = await Promise.all([
      guild.fetchOwner().catch((): null => null),
      guild.memberCount,
    ]);
    const embed = createEmbed({
      color: HARDYX_COLORS.general,
      title: guild.name,
      thumbnail: guild.iconURL({ size: 256 }) ?? undefined,
      fields: [
        { name: "Owner", value: owner ? `${owner.user.tag} (<@${owner.id}>)` : guild.ownerId, inline: true },
        { name: "Members", value: String(memberCount), inline: true },
        { name: "Channels", value: String(guild.channels.cache.size), inline: true },
        { name: "Roles", value: String(guild.roles.cache.size), inline: true },
        { name: "Created", value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true },
        { name: "Boosts", value: `${guild.premiumSubscriptionCount ?? 0} (level ${guild.premiumTier})`, inline: true },
        { name: "ID", value: guild.id, inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed] });
  },
});
