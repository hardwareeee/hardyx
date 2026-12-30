import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createModerationEmbed, HARDYX_COLORS, sanitizeContent } from "../../utils/embeds";
import { recordModAction } from "../../services/moderation";

export default new Command({
  name: "purge",
  description: "Delete 1-100 recent messages, optionally from one user.",
  defaultMemberPermissions: PermissionFlagsBits.ManageMessages,
  options: [
    { name: "amount", description: "Number of messages (1-100)", type: 4, required: true, minValue: 1, maxValue: 100 },
    { name: "user", description: "Only delete this user's messages", type: 6, required: false },
    { name: "reason", description: "Reason", type: 3, required: false },
  ],
  run: async ({ interaction }) => {
    const channel = interaction.channel;
    if (!channel || !channel.isTextBased() || !("bulkDelete" in channel)) {
      return interaction.reply({ embeds: [createErrorEmbed("Unsupported Channel", "This command only works in server text channels.")], flags: 64 });
    }
    const amount = interaction.options.getInteger("amount", true);
    const user = interaction.options.getUser("user");
    const reason = interaction.options.getString("reason") || "No reason provided";

    let deleted = 0;
    if (user) {
      const fetched = await (channel as any).messages.fetch({ limit: 100 });
      const targets = fetched.filter((m: any) => m.author.id === user.id).first(amount);
      for (const msg of targets) {
        await msg.delete().catch((): null => null);
        deleted++;
      }
    } else {
      const result = await (channel as any).bulkDelete(amount, true);
      deleted = result.size;
    }

    await recordModAction({
      guild: interaction.guild!,
      moderator: interaction.user,
      target: null,
      targetTag: user ? user.tag : "Channel",
      action: "purge",
      reason,
      extraFields: [
        { name: "Deleted", value: String(deleted), inline: true },
        { name: "Channel", value: `<#${channel.id}>`, inline: true },
      ],
    });

    await interaction.reply({ embeds: [createModerationEmbed("Messages Purged", `Deleted **${deleted}** message(s) in <#${channel.id}>.`)] });
  },
});
