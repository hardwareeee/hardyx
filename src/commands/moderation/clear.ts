import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createModerationEmbed, HARDYX_COLORS } from "../../utils/embeds";

export default new Command({
  name: "clear",
  description: "Delete 1-100 recent messages (alias of /purge).",
  defaultMemberPermissions: PermissionFlagsBits.ManageMessages,
  options: [{ name: "amount", description: "Number of messages (1-100)", type: 4, required: true, minValue: 1, maxValue: 100 }],
  run: async ({ interaction }) => {
    const channel = interaction.channel;
    if (!channel || !channel.isTextBased() || !("bulkDelete" in channel)) {
      return interaction.reply({ embeds: [createErrorEmbed("Unsupported Channel", "This command only works in server text channels.")], flags: 64 });
    }
    const deleted = await (channel as any).bulkDelete(interaction.options.getInteger("amount", true), true);
    await interaction.reply({ embeds: [createModerationEmbed("Messages Cleared", `Deleted **${deleted.size}** message(s).`)] });
  },
});
