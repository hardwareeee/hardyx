import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createErrorEmbed, createSuccessEmbed } from "../../utils/embeds";
import { ensureBugPanel, ensureReviewPanels, ensureSupportPanel, isSupportGuild } from "../../services/support";
import { ensureApplyPanel } from "../../services/applications";
import { audit } from "../../services/audit";

export default new Command({
  name: "panel",
  description: "Create or repair the bug report / review panels (Manage Server).",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  options: [
    { name: "bug", description: "Post/repair the bug report panel in #bug-reports", type: 1 },
    { name: "review", description: "Post/repair the review panel + pinned overview in #reviews", type: 1 },
    { name: "support", description: "Post/repair the support contact panel in the support channel", type: 1 },
    { name: "apply", description: "Post/repair the staff application panel in a chosen channel", type: 1, options: [
      { name: "channel", description: "Channel for the application panel", type: 7, required: true },
    ] },
    { name: "all", description: "Post/repair all panels", type: 1 },
  ],
  run: async ({ interaction, client }) => {
    const guild = interaction.guild!;
    if (!isSupportGuild(guild)) {
      return interaction.reply({ embeds: [createErrorEmbed("Support Server Only", "Panels can only be managed in the configured HARDYX support server.")], flags: MessageFlags.Ephemeral });
    }
    const sub = interaction.options.getSubcommand();

    if (sub === "bug") {
      const ok = await ensureBugPanel(client, guild);
      if (!ok) return interaction.reply({ embeds: [createErrorEmbed("Panel Failed", "Could not post the panel. Check that a #bug-reports channel exists and HARDYX can send embeds there.")], flags: MessageFlags.Ephemeral });
      await audit(client, { action: "panel.bug", ownerId: interaction.user.id, guildId: guild.id });
      return interaction.reply({ embeds: [createSuccessEmbed("Bug Panel Ready", "The bug report panel is posted in the bug-reports channel.")], flags: MessageFlags.Ephemeral });
    }
    if (sub === "review") {
      const ok = await ensureReviewPanels(client, guild);
      if (!ok) return interaction.reply({ embeds: [createErrorEmbed("Panel Failed", "Could not post the panels. Check that a #reviews channel exists and HARDYX can send embeds and pin messages there.")], flags: MessageFlags.Ephemeral });
      await audit(client, { action: "panel.review", ownerId: interaction.user.id, guildId: guild.id });
      return interaction.reply({ embeds: [createSuccessEmbed("Review Panels Ready", "The pinned rating overview and review panel are posted in the reviews channel.")], flags: MessageFlags.Ephemeral });
    }
    if (sub === "support") {
      const ok = await ensureSupportPanel(client, guild);
      if (!ok) return interaction.reply({ embeds: [createErrorEmbed("Panel Failed", "Could not post the panel. Set HARDYX_SUPPORT_CHANNEL_ID or create a #support channel, and make sure HARDYX can send embeds there.")], flags: MessageFlags.Ephemeral });
      await audit(client, { action: "panel.support", ownerId: interaction.user.id, guildId: guild.id });
      return interaction.reply({ embeds: [createSuccessEmbed("Support Panel Ready", "The support contact panel is posted in the support channel.")], flags: MessageFlags.Ephemeral });
    }
    if (sub === "apply") {
      const channel = interaction.options.getChannel("channel", true);
      if (typeof (channel as any).isTextBased !== "function" || !(channel as any).isTextBased()) {
        return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel", "Please choose a text channel.")], flags: MessageFlags.Ephemeral });
      }
      const ok = await ensureApplyPanel(guild, channel as any);
      if (!ok) return interaction.reply({ embeds: [createErrorEmbed("Panel Failed", "Could not post the panel. Check that HARDYX can send embeds in that channel.")], flags: MessageFlags.Ephemeral });
      await audit(client, { action: "panel.apply", ownerId: interaction.user.id, guildId: guild.id });
      return interaction.reply({ embeds: [createSuccessEmbed("Application Panel Ready", `The staff application panel is posted in <#${channel.id}>.`)], flags: MessageFlags.Ephemeral });
    }
    // all
    const bugOk = await ensureBugPanel(client, guild);
    const revOk = await ensureReviewPanels(client, guild);
    const supOk = await ensureSupportPanel(client, guild);
    await audit(client, { action: "panel.all", ownerId: interaction.user.id, guildId: guild.id, details: `bug=${bugOk} review=${revOk} support=${supOk}` });
    return interaction.reply({
      embeds: [createSuccessEmbed("Panels Ready", `Bug panel: ${bugOk ? "✅" : "❌"}\nReview panels: ${revOk ? "✅" : "❌"}\nSupport panel: ${supOk ? "✅" : "❌"}`)],
      flags: MessageFlags.Ephemeral,
    });
  },
});
