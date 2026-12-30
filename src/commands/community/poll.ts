import { canPost } from "../../guards/channel";
import { MessageFlags } from "discord.js";
import { Command } from "../../structures/Command";
import { createErrorEmbed, createSuccessEmbed } from "../../utils/embeds";
import { createPoll, updatePoll, getSuggestions, updateSuggestion } from "../../services/data";
import { pollEmbed, pollComponents } from "../../services/polls";
import { parseDuration } from "../../utils/helpers";
import type { PollData, SuggestionData } from "../../services/data";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { createEmbed, HARDYX_COLORS, sanitizeContent } from "../../utils/embeds";

export default new Command({
  name: "poll",
  description: "Create a poll with button voting.",
  guildOnly: true,
  options: [
    { name: "question", description: "Poll question", type: 3, required: true },
    { name: "options", description: "Options separated by | (2-10)", type: 3, required: true },
    { name: "duration", description: "Duration (e.g. 1h, 30m) — optional", type: 3, required: false },
    { name: "channel", description: "Channel to post in (default: current)", type: 7, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const question = interaction.options.getString("question", true).slice(0, 256);
    const rawOptions = interaction.options.getString("options", true).split("|").map((o) => o.trim()).filter(Boolean);
    if (rawOptions.length < 2 || rawOptions.length > 10) {
      return interaction.reply({ embeds: [createErrorEmbed("Invalid Options", "Provide 2-10 options separated by `|`.")], flags: MessageFlags.Ephemeral });
    }
    const durationStr = interaction.options.getString("duration");
    let endsAt = 0;
    if (durationStr) {
      const ms = parseDuration(durationStr);
      if (!ms) return interaction.reply({ embeds: [createErrorEmbed("Invalid Duration", "Use formats like `30m`, `2h`, `1d`.")], flags: MessageFlags.Ephemeral });
      endsAt = Date.now() + ms;
    }
    const channel = interaction.options.getChannel("channel") ?? interaction.channel;
    if (!channel || !canPost(interaction.member, channel.id)) return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel")], flags: MessageFlags.Ephemeral });

    const temp: PollData = {
      guildId: guild.id, messageId: "", channelId: channel.id, question,
      options: rawOptions.map((o) => o.slice(0, 80)), votes: {}, endsAt, ended: false,
      authorId: interaction.user.id, createdAt: Date.now(),
    };
    const msg = await (channel as any).send({ embeds: [pollEmbed(temp)] });
    const p = await createPoll({
      guildId: guild.id, messageId: msg.id, channelId: channel.id, question,
      options: temp.options, endsAt, authorId: interaction.user.id,
    });
    await msg.edit({ components: pollComponents(p) });

    await interaction.reply({ embeds: [createSuccessEmbed("Poll Created", `Poll posted in <#${channel.id}>.`)], flags: MessageFlags.Ephemeral });
  },
});
