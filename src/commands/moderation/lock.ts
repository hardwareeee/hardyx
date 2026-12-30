import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createErrorEmbed, createModerationEmbed } from "../../utils/embeds";
import { recordModAction } from "../../services/moderation";

export default new Command({
  name: "lock",
  description: "Prevent @everyone from sending messages in this channel.",
  defaultMemberPermissions: PermissionFlagsBits.ManageChannels,
  run: async ({ interaction }) => {
    const channel = interaction.channel;
    if (!channel || !channel.isTextBased() || !("permissionOverwrites" in channel)) {
      return interaction.reply({ embeds: [createErrorEmbed("Unsupported Channel", "This command only works in server text channels.")], flags: MessageFlags.Ephemeral });
    }
    await (channel as any).permissionOverwrites.edit(interaction.guild!.roles.everyone, { SendMessages: false }, { reason: `Locked by ${interaction.user.tag}` });
    await recordModAction({ guild: interaction.guild!, moderator: interaction.user, target: null, targetTag: "Channel", action: "lock", reason: "Channel locked", extraFields: [{ name: "Channel", value: `<#${channel.id}>`, inline: true }] });
    await interaction.reply({ embeds: [createModerationEmbed("Channel Locked", `🔒 <#${channel.id}> is now locked for @everyone.`)] });
  },
});
