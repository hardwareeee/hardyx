import { MessageFlags } from "discord.js";
import { Command } from "../../structures/Command";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { createEmbed, createErrorEmbed, createSuccessEmbed, HARDYX_COLORS, sanitizeContent } from "../../utils/embeds";
import { createSuggestion, getGuildConfig, updateSuggestion } from "../../services/data";
import type { SuggestionData } from "../../services/data";

export default new Command({
  name: "suggest",
  description: "Submit a suggestion for the server.",
  guildOnly: true,
  options: [{ name: "text", description: "Your suggestion", type: 3, required: true }],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const text = interaction.options.getString("text", true);
    if (text.length < 5) return interaction.reply({ embeds: [createErrorEmbed("Too Short", "Please write a longer suggestion.")], flags: MessageFlags.Ephemeral });

    const config = await getGuildConfig(guild.id);
    const channelId = config.community?.suggestionChannelId;
    const channel = channelId ? guild.channels.cache.get(channelId) : interaction.channel;
    if (!channel?.isTextBased()) return interaction.reply({ embeds: [createErrorEmbed("No Channel", "No suggestion channel is configured and the current channel is invalid.")], flags: MessageFlags.Ephemeral });

    const temp: SuggestionData = {
      guildId: guild.id, messageId: "", channelId: channel.id, authorId: interaction.user.id,
      content: text.slice(0, 1500), status: "pending", reviewerId: "", reviewedAt: 0, createdAt: Date.now(),
    };
    const embed = (mid: string) => createEmbed({
      color: HARDYX_COLORS.info,
      title: "💡 New Suggestion",
      description: sanitizeContent(temp.content),
      fields: [{ name: "Author", value: `<@${interaction.user.id}>`, inline: true }],
    });

    // Send first so we know the message ID for the review buttons.
    const msg = await (channel as any).send({ embeds: [embed("")] });
    const suggestion = await createSuggestion({
      guildId: guild.id, messageId: msg.id, channelId: channel.id,
      authorId: interaction.user.id, content: temp.content,
    });
    void suggestion;

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`suggest:approve:${msg.id}`).setLabel("Approve").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`suggest:reject:${msg.id}`).setLabel("Reject").setStyle(ButtonStyle.Danger),
    );
    await msg.edit({ components: [row] });

    await interaction.reply({ embeds: [createSuccessEmbed("Suggestion Submitted", `Your suggestion was posted in <#${channel.id}>.`)], flags: MessageFlags.Ephemeral });
  },
});
