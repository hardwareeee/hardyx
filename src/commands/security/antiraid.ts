import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

export default new Command({
  name: "antiraid",
  description: "Configure anti-raid protection for this server.",
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  guildOnly: true,
  options: [
    { name: "enabled", description: "Enable anti-raid", type: 5, required: false },
    { name: "join_threshold", description: "Joins that trigger protection", type: 4, required: false, minValue: 2, maxValue: 100 },
    { name: "timeframe_seconds", description: "Detection window in seconds", type: 4, required: false, minValue: 5, maxValue: 300 },
    { name: "action", description: "Action on raid", type: 3, required: false, choices: [
      { name: "Lockdown + Alert", value: "lockdown" }, { name: "Alert only", value: "alert" },
    ]},
    { name: "lockdown", description: "Temporarily block @everyone messages on raid", type: 5, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const config = await getGuildConfig(guild.id);
    const raid = (config.security ??= {}).antiRaid ??= { enabled: false, joinThreshold: 5, timeframeSec: 10, action: "lockdown", lockdown: true };
    (config.security as any).antiRaid = raid;

    const enabled = interaction.options.getBoolean("enabled");
    if (enabled !== null) raid.enabled = enabled;
    const threshold = interaction.options.getInteger("join_threshold");
    if (threshold !== null) raid.joinThreshold = threshold;
    const timeframe = interaction.options.getInteger("timeframe_seconds");
    if (timeframe !== null) raid.timeframeSec = timeframe;
    const action = interaction.options.getString("action");
    if (action) raid.action = action as "lockdown" | "alert";
    const lockdown = interaction.options.getBoolean("lockdown");
    if (lockdown !== null) raid.lockdown = lockdown;

    await saveGuildConfig(guild.id, config);
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: "Anti-Raid Configuration",
      fields: [
        { name: "Enabled", value: String(raid.enabled), inline: true },
        { name: "Join Threshold", value: String(raid.joinThreshold), inline: true },
        { name: "Timeframe", value: `${raid.timeframeSec}s`, inline: true },
        { name: "Action", value: raid.action, inline: true },
        { name: "Auto-Lockdown", value: String(raid.lockdown), inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed] });
  },
});
