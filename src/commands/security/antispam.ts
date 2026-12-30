import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

export default new Command({
  name: "antispam",
  description: "Configure anti-spam protection for this server.",
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  guildOnly: true,
  options: [
    { name: "enabled", description: "Enable anti-spam", type: 5, required: false },
    { name: "max_messages", description: "Max messages allowed in the interval", type: 4, required: false, minValue: 2, maxValue: 20 },
    { name: "interval_seconds", description: "Interval in seconds", type: 4, required: false, minValue: 1, maxValue: 60 },
    { name: "action", description: "Action on spam", type: 3, required: false, choices: [
      { name: "Warn", value: "warn" }, { name: "Timeout", value: "timeout" }, { name: "Delete only", value: "delete" },
    ]},
    { name: "timeout_minutes", description: "Timeout duration (if action=timeout)", type: 4, required: false, minValue: 1, maxValue: 40320 },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const config = await getGuildConfig(guild.id);
    const spam = (config.security ??= {}).antiSpam ??= { enabled: false, maxMessages: 5, intervalSec: 5, action: "timeout", timeoutMinutes: 5 };
    (config.security as any).antiSpam = spam;

    const enabled = interaction.options.getBoolean("enabled");
    if (enabled !== null) spam.enabled = enabled;
    const max = interaction.options.getInteger("max_messages");
    if (max !== null) spam.maxMessages = max;
    const interval = interaction.options.getInteger("interval_seconds");
    if (interval !== null) spam.intervalSec = interval;
    const action = interaction.options.getString("action");
    if (action) spam.action = action as "warn" | "timeout" | "delete";
    const timeoutMin = interaction.options.getInteger("timeout_minutes");
    if (timeoutMin !== null) spam.timeoutMinutes = timeoutMin;

    await saveGuildConfig(guild.id, config);
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: "Anti-Spam Configuration",
      fields: [
        { name: "Enabled", value: String(spam.enabled), inline: true },
        { name: "Max Messages", value: String(spam.maxMessages), inline: true },
        { name: "Interval", value: `${spam.intervalSec}s`, inline: true },
        { name: "Action", value: spam.action, inline: true },
        { name: "Timeout", value: `${spam.timeoutMinutes}m`, inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed] });
  },
});
