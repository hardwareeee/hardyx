import { GuildMember, MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getCases } from "../../services/data";
import { casesEmbed } from "../../services/moderation";

export default new Command({
  name: "warnings",
  description: "View a member's warnings.",
  defaultMemberPermissions: PermissionFlagsBits.ModerateMembers,
  options: [{ name: "user", description: "Member (optional, defaults to you)", type: 6, required: false }],
  run: async ({ interaction }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: MessageFlags.Ephemeral });
    const user = interaction.options.getUser("user") || interaction.user;
    const member = (await guild.members.fetch(user.id).catch((): null => null)) as GuildMember | null;
    // Non-moderators can only view their own warnings.
    if (user.id !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
      return interaction.reply({ embeds: [createErrorEmbed("No Permission")], flags: MessageFlags.Ephemeral });
    }
    void member;
    const cases = await getCases(guild.id, user.id, 50);
    const warnings = cases.filter((c) => c.action === "warn" && !c.cleared);
    const embed = casesEmbed(warnings, `Warnings: ${user.tag}`);
    embed.setColor(HARDYX_COLORS.warning);
    embed.setDescription(embed.data.description ?? `**${warnings.length}** active warning(s).`);
    if (warnings.length) {
      embed.setDescription((embed.data.description ?? "") + `\n\n**Active warnings:** ${warnings.length}`);
    }
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
});
