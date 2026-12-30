import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

export default new Command({
  name: "levels",
  description: "View or configure the level/XP system.",
  guildOnly: true,
  options: [
    { name: "action", description: "Action", type: 3, required: true, choices: [
      { name: "View Config", value: "view" }, { name: "Enable", value: "enable" }, { name: "Disable", value: "disable" },
      { name: "Set Cooldown", value: "cooldown" }, { name: "Set XP Range", value: "xprange" },
      { name: "Exclude Channel", value: "exchannel" }, { name: "Exclude Role", value: "exrole" },
      { name: "Level-up Channel", value: "levelupchannel" },
    ]},
    { name: "seconds", description: "Cooldown seconds (for cooldown action)", type: 4, required: false, minValue: 0, maxValue: 3600 },
    { name: "min_xp", description: "Min XP per message (for xprange)", type: 4, required: false, minValue: 1, maxValue: 100 },
    { name: "max_xp", description: "Max XP per message (for xprange)", type: 4, required: false, minValue: 1, maxValue: 200 },
    { name: "channel", description: "Channel (for exchannel/levelupchannel)", type: 7, required: false },
    { name: "role", description: "Role (for exrole)", type: 8, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const action = interaction.options.getString("action", true);
    const config = await getGuildConfig(guild.id);
    const levels = (config.levels ??= { enabled: true, minXp: 15, maxXp: 25, cooldownSec: 60, excludedChannels: [], excludedRoles: [], xpMultiplier: 1 });
    const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);

    if (action === "view" || !isAdmin) {
      const embed = createEmbed({
        color: HARDYX_COLORS.info, title: "Level System Configuration",
        fields: [
          { name: "Enabled", value: String(levels.enabled), inline: true },
          { name: "XP per Message", value: `${levels.minXp}–${levels.maxXp}`, inline: true },
          { name: "Cooldown", value: `${levels.cooldownSec}s`, inline: true },
          { name: "Multiplier", value: String(levels.xpMultiplier ?? 1), inline: true },
          { name: "Excluded Channels", value: String(levels.excludedChannels.length), inline: true },
          { name: "Excluded Roles", value: String(levels.excludedRoles.length), inline: true },
          { name: "Level-up Channel", value: levels.levelUpChannelId ? `<#${levels.levelUpChannelId}>` : "*(DM/current)*", inline: true },
        ],
      });
      return interaction.reply({ embeds: [embed], flags: action === "view" ? MessageFlags.Ephemeral : undefined });
    }

    switch (action) {
      case "enable": case "disable":
        levels.enabled = action === "enable";
        break;
      case "cooldown": {
        const s = interaction.options.getInteger("seconds");
        if (s === null) return interaction.reply({ embeds: [createErrorEmbed("Missing Value", "Provide `seconds`.")], flags: MessageFlags.Ephemeral });
        levels.cooldownSec = s;
        break;
      }
      case "xprange": {
        const min = interaction.options.getInteger("min_xp");
        const max = interaction.options.getInteger("max_xp");
        if (min !== null) levels.minXp = min;
        if (max !== null) levels.maxXp = Math.max(max, levels.minXp);
        break;
      }
      case "exchannel": {
        const ch = interaction.options.getChannel("channel");
        if (!ch) return interaction.reply({ embeds: [createErrorEmbed("Missing Channel")], flags: MessageFlags.Ephemeral });
        levels.excludedChannels = levels.excludedChannels ?? [];
        if (!levels.excludedChannels.includes(ch.id)) levels.excludedChannels.push(ch.id);
        break;
      }
      case "exrole": {
        const role = interaction.options.getRole("role");
        if (!role) return interaction.reply({ embeds: [createErrorEmbed("Missing Role")], flags: MessageFlags.Ephemeral });
        levels.excludedRoles = levels.excludedRoles ?? [];
        if (!levels.excludedRoles.includes(role.id)) levels.excludedRoles.push(role.id);
        break;
      }
      case "levelupchannel": {
        const ch = interaction.options.getChannel("channel");
        levels.levelUpChannelId = ch?.id;
        break;
      }
    }
    await saveGuildConfig(guild.id, config);
    await interaction.reply({ embeds: [createSuccessEmbed("Levels Updated", "Level system configuration saved.")], flags: MessageFlags.Ephemeral });
  },
});
