import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createModerationEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { recordModAction } from "../../services/moderation";

export default new Command({
  name: "slowmode",
  description: "Set the channel slowmode (0-21600 seconds).",
  defaultMemberPermissions: PermissionFlagsBits.ManageChannels,
  options: [{ name: "seconds", description: "Seconds (0 disables slowmode)", type: 4, required: true, minValue: 0, maxValue: 21600 }],
  run: async ({ interaction }) => {
    const channel = interaction.channel;
    if (!channel || !channel.isTextBased() || !("setRateLimitPerUser" in channel)) {
      return interaction.reply({ embeds: [createErrorEmbed("Unsupported Channel", "This command only works in text channels.")], flags: MessageFlags.Ephemeral });
    }
    const seconds = interaction.options.getInteger("seconds", true);
    await (channel as any).setRateLimitPerUser(seconds, `By ${interaction.user.tag}`);
    await recordModAction({
      guild: interaction.guild!, moderator: interaction.user, target: null, targetTag: "Channel",
      action: "slowmode", reason: `Slowmode set to ${seconds}s`,
      extraFields: [{ name: "Channel", value: `<#${channel.id}>`, inline: true }],
    });
    await interaction.reply({ embeds: [createModerationEmbed("Slowmode Updated", `Slowmode in <#${channel.id}> set to **${seconds} second(s)**.`)] });
  },
});
