import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";
import { sendLog } from "../../services/logging";

export default new Command({
  name: "logs",
  description: "Configure server logging channels.",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  options: [
    {
      name: "setup", description: "Set a log channel for an event", type: 1, options: [
        { name: "event", description: "Event type", type: 3, required: true, choices: [
          { name: "Member Joins", value: "join" }, { name: "Member Leaves", value: "leave" },
          { name: "Message Deletes", value: "messageDelete" }, { name: "Message Edits", value: "messageEdit" },
          { name: "Role Changes", value: "memberRoleChange" }, { name: "Channel Changes", value: "channelChange" },
          { name: "Moderation", value: "moderation" }, { name: "Tickets", value: "ticket" },
          { name: "Verification", value: "verification" }, { name: "Security", value: "security" },
        ]},
        { name: "channel", description: "Log channel", type: 7, required: true },
      ],
    },
    {
      name: "disable", description: "Disable a log event", type: 1, options: [
        { name: "event", description: "Event type", type: 3, required: true, choices: [
          { name: "Member Joins", value: "join" }, { name: "Member Leaves", value: "leave" },
          { name: "Message Deletes", value: "messageDelete" }, { name: "Message Edits", value: "messageEdit" },
          { name: "Role Changes", value: "memberRoleChange" }, { name: "Channel Changes", value: "channelChange" },
          { name: "Moderation", value: "moderation" }, { name: "Tickets", value: "ticket" },
          { name: "Verification", value: "verification" }, { name: "Security", value: "security" },
        ]},
      ],
    },
    { name: "config", description: "Show current logging configuration", type: 1 },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();
    const config = await getGuildConfig(guild.id);
    config.logs ??= {};

    const EVENT_LABELS: Record<string, string> = {
      join: "Member Joins", leave: "Member Leaves", messageDelete: "Message Deletes", messageEdit: "Message Edits",
      memberRoleChange: "Role Changes", channelChange: "Channel Changes", moderation: "Moderation",
      ticket: "Tickets", verification: "Verification", security: "Security",
    };

    if (sub === "config") {
      const fields = Object.entries(EVENT_LABELS).map(([key, label]) => ({
        name: label,
        value: config.logs?.[key as keyof typeof config.logs] ? `<#${config.logs[key as keyof typeof config.logs]}>` : "*(disabled)*",
        inline: true,
      }));
      fields.push({ name: "Default Mod Log", value: config.modLogChannelId ? `<#${config.modLogChannelId}>` : "*(none)*", inline: true });
      const embed = createEmbed({ color: HARDYX_COLORS.info, title: "Logging Configuration", fields });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    const event = interaction.options.getString("event", true) as keyof NonNullable<typeof config.logs>;

    if (sub === "disable") {
      delete config.logs[event];
      await saveGuildConfig(guild.id, config);
      return interaction.reply({ embeds: [createSuccessEmbed("Log Disabled", `${EVENT_LABELS[event]} logging disabled.`)], flags: MessageFlags.Ephemeral });
    }

    const channel = interaction.options.getChannel("channel", true);
    if (!(channel as any).isTextBased?.()) return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel", "Choose a text channel.")], flags: MessageFlags.Ephemeral });
    (config.logs as any)[event] = channel.id;
    await saveGuildConfig(guild.id, config);
    await sendLog(guild, event as any, createInfoEmbed("Logging Configured", `${interaction.user.tag} set **${EVENT_LABELS[event]}** logs to <#${channel.id}>.`));
    await interaction.reply({ embeds: [createSuccessEmbed("Log Channel Set", `${EVENT_LABELS[event]} will be logged to <#${channel.id}>.`)], flags: MessageFlags.Ephemeral });
  },
});
