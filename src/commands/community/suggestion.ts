import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, createWarningEmbed, HARDYX_COLORS, sanitizeContent } from "../../utils/embeds";
import { getSuggestions, getSuggestionByMessage, updateSuggestion } from "../../services/data";
import { sendLog } from "../../services/logging";

export default new Command({
  name: "suggestion",
  description: "Review server suggestions.",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageMessages,
  options: [
    {
      name: "approve", description: "Approve a suggestion by message ID", type: 1, options: [
        { name: "message_id", description: "Suggestion message ID", type: 3, required: true },
      ],
    },
    {
      name: "reject", description: "Reject a suggestion by message ID", type: 1, options: [
        { name: "message_id", description: "Suggestion message ID", type: 3, required: true },
      ],
    },
    {
      name: "list", description: "List pending suggestions", type: 1, options: [
        { name: "status", description: "Filter by status", type: 3, required: false, choices: [
          { name: "Pending", value: "pending" }, { name: "Approved", value: "approved" }, { name: "Rejected", value: "rejected" },
        ]},
      ],
    },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();

    if (sub === "list") {
      const status = interaction.options.getString("status") || "pending";
      const suggestions = await getSuggestions(guild.id, status);
      const lines = suggestions.slice(0, 15).map((s) => `**${s.messageId}** — <@${s.authorId}>: ${sanitizeContent(s.content).slice(0, 100)}`);
      const embed = createEmbed({
        color: HARDYX_COLORS.info,
        title: `Suggestions (${status})`,
        description: lines.length ? lines.join("\n") : `No ${status} suggestions.`,
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    const messageId = interaction.options.getString("message_id", true);
    const suggestion = await getSuggestionByMessage(messageId);
    if (!suggestion || suggestion.guildId !== guild.id) {
      return interaction.reply({ embeds: [createErrorEmbed("Not Found", "No suggestion found with that message ID.")], flags: MessageFlags.Ephemeral });
    }
    if (suggestion.status !== "pending") {
      return interaction.reply({ embeds: [createWarningEmbed("Already Reviewed", `This suggestion is already ${suggestion.status}.`)], flags: MessageFlags.Ephemeral });
    }

    const approve = sub === "approve";
    await updateSuggestion(messageId, { status: approve ? "approved" : "rejected", reviewerId: interaction.user.id, reviewedAt: Date.now() });

    const channel = guild.channels.cache.get(suggestion.channelId);
    if (channel?.isTextBased()) {
      try {
        const msg = await (channel as any).messages.fetch(messageId);
        const embed = createEmbed({
          color: approve ? HARDYX_COLORS.success : HARDYX_COLORS.error,
          title: `Suggestion ${approve ? "Approved" : "Rejected"}`,
          description: sanitizeContent(suggestion.content),
          fields: [
            { name: "Author", value: `<@${suggestion.authorId}>`, inline: true },
            { name: "Reviewed by", value: `<@${interaction.user.id}>`, inline: true },
          ],
        });
        await msg.edit({ embeds: [embed], components: [] }).catch((): null => null);
      } catch { /* message may be gone */ }
    }

    const author = await guild.client.users.fetch(suggestion.authorId).catch((): null => null);
    if (author) {
      await author.send({ embeds: [createEmbed({
        color: approve ? HARDYX_COLORS.success : HARDYX_COLORS.error,
        title: `Your suggestion was ${approve ? "approved" : "rejected"}`,
        description: sanitizeContent(suggestion.content).slice(0, 500),
      })] }).catch((): null => null);
    }
    await sendLog(guild, "moderation", createInfoEmbed("Suggestion Reviewed", `${interaction.user.tag} ${approve ? "approved" : "rejected"} suggestion ${messageId} by <@${suggestion.authorId}>`));
    await interaction.reply({ embeds: [createSuccessEmbed("Done", `Suggestion ${approve ? "approved" : "rejected"}.`)], flags: MessageFlags.Ephemeral });
  },
});
