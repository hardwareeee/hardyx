import { canConfigureRole } from "../../guards/roles";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

export default new Command({
  name: "reactionrole",
  description: "Create or manage reaction-based role assignments.",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageRoles,
  options: [
    { name: "action", description: "Action", type: 3, required: true, choices: [
      { name: "Add", value: "add" }, { name: "Remove", value: "remove" }, { name: "List", value: "list" },
    ]},
    { name: "channel", description: "Channel containing the message", type: 7, required: false },
    { name: "message_id", description: "ID of the message to react to", type: 3, required: false },
    { name: "emoji", description: "Emoji to react with (e.g. ✅ or <:name:id>)", type: 3, required: false },
    { name: "role", description: "Role to assign", type: 8, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const action = interaction.options.getString("action", true);
    const config = await getGuildConfig(guild.id);
    config.reactionRoles ??= [];

    if (action === "list") {
      const lines = config.reactionRoles.map((e) => `<#${e.channelId}> / ${e.messageId} — ${e.emoji} → <@&${e.roleId}>`);
      const embed = createEmbed({ color: HARDYX_COLORS.info, title: "Reaction Roles", description: lines.length ? lines.join("\n").slice(0, 4000) : "No reaction roles configured." });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    const channel = interaction.options.getChannel("channel");
    const messageId = interaction.options.getString("message_id");
    const emoji = interaction.options.getString("emoji");
    const role = interaction.options.getRole("role");

    if (action === "remove") {
      const before = config.reactionRoles.length;
      config.reactionRoles = config.reactionRoles.filter(
        (e) => !(e.messageId === messageId && e.channelId === channel?.id && e.roleId === role?.id),
      );
      if (config.reactionRoles.length === before) {
        return interaction.reply({ embeds: [createErrorEmbed("Not Found", "No matching reaction role found. Use `/reactionrole action:list` to see entries.")], flags: MessageFlags.Ephemeral });
      }
      await saveGuildConfig(guild.id, config);
      return interaction.reply({ embeds: [createSuccessEmbed("Reaction Role Removed", "The reaction role entry was removed.")], flags: MessageFlags.Ephemeral });
    }

    if (!channel || !(channel as any).isTextBased?.() || !messageId || !emoji || !role) {
      return interaction.reply({ embeds: [createErrorEmbed("Missing Options", "Provide channel, message_id, emoji and role.")], flags: MessageFlags.Ephemeral });
    }
    if (!canConfigureRole(guild.roles.cache.get(role.id), interaction.member, config)) {
      return interaction.reply({ embeds: [createErrorEmbed("Invalid Role", "Choose an assignable role below HARDYX's highest role.")], flags: MessageFlags.Ephemeral });
    }

    // Verify the message exists and add the bot's reaction.
    try {
      const msg = await (channel as any).messages.fetch(messageId);
      await msg.react(emoji);
    } catch {
      return interaction.reply({ embeds: [createErrorEmbed("Invalid Message", "Could not find that message or add the reaction. Check the emoji and message ID.")], flags: MessageFlags.Ephemeral });
    }

    config.reactionRoles.push({ messageId, channelId: channel.id, emoji, roleId: role.id });
    await saveGuildConfig(guild.id, config);
    await interaction.reply({ embeds: [createSuccessEmbed("Reaction Role Added", `Reacting with **${emoji}** on that message will toggle **${role.name}**.`)], flags: MessageFlags.Ephemeral });
  },
});
