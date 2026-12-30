import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { runMemberMod } from "./_shared";
import { createWarningEmbed, createSuccessEmbed } from "../../utils/embeds";
import { countActiveWarnings, createCase } from "../../services/data";
import { applyWarnThresholds, recordModAction } from "../../services/moderation";

export default new Command({
  name: "warn",
  description: "Warn a member.",
  defaultMemberPermissions: PermissionFlagsBits.ModerateMembers,
  options: [
    { name: "user", description: "Member to warn", type: 6, required: true },
    { name: "reason", description: "Reason", type: 3, required: true },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const reason = interaction.options.getString("reason", true);
    const targetUser = interaction.options.getUser("user", true);

    await runMemberMod(interaction, {
      permission: PermissionFlagsBits.ModerateMembers,
      botPermission: PermissionFlagsBits.ModerateMembers,
      action: "warn",
      successTitle: "Member Warned",
      failureTitle: "Warn Failed",
    }, async () => { /* warn performs no Discord-side action */ });

    // Count warnings after the case was recorded.
    if (interaction.replied) {
      const warnCount = await countActiveWarnings(guild.id, targetUser.id);
      const autoActions = await applyWarnThresholds(guild, targetUser.id, targetUser.tag);
      if (autoActions.length) {
        await interaction.followUp({ embeds: [createWarningEmbed("Automod Action", `**${targetUser.tag}** reached ${warnCount} warning(s) — automatic action: ${autoActions.join(", ")}`)], flags: 64 }).catch((): null => null);
      } else if (warnCount > 0) {
        await interaction.followUp({ embeds: [createSuccessEmbed("Warning Count", `**${targetUser.tag}** now has **${warnCount}** active warning(s).`)], flags: 64 }).catch((): null => null);
      }
    }
  },
});
