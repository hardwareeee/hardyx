import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

export default new Command({
  name: "security",
  description: "View or reset the server's security configuration.",
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  guildOnly: true,
  options: [
    { name: "action", description: "Action", type: 3, required: true, choices: [
      { name: "View", value: "view" }, { name: "Toggle Master Switch", value: "toggle" }, { name: "Reset", value: "reset" },
    ]},
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const action = interaction.options.getString("action", true);

    if (action === "reset") {
      const config = await getGuildConfig(guild.id);
      config.security = undefined;
      await saveGuildConfig(guild.id, config);
      return interaction.reply({ embeds: [createEmbed({ color: HARDYX_COLORS.warning, title: "Security Reset", description: "All security settings have been reset to defaults." })] });
    }

    if (action === "toggle") {
      const config = await getGuildConfig(guild.id);
      const sec = (config.security ??= {});
      sec.masterEnabled = sec.masterEnabled === false ? true : false;
      await saveGuildConfig(guild.id, config);
      return interaction.reply({ embeds: [createEmbed({ color: HARDYX_COLORS.info, title: "Security Toggle", description: `Automod systems are now **${sec.masterEnabled ? "ENABLED" : "DISABLED"}**.` })] });
    }

    const config = await getGuildConfig(guild.id);
    const sec = config.security ?? {};
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: "HARDYX Security Overview",
      fields: [
        { name: "Master Switch", value: sec.masterEnabled === false ? "❌ Disabled" : "✅ Enabled", inline: true },
        { name: "Anti-Raid", value: sec.antiRaid?.enabled ? `✅ (${sec.antiRaid.joinThreshold} joins/${sec.antiRaid.timeframeSec}s)` : "❌", inline: true },
        { name: "Anti-Link", value: sec.antiLink?.enabled ? `✅ (invites: ${sec.antiLink.blockInvites ? "blocked" : "allowed"})` : "❌", inline: true },
        { name: "Anti-Spam", value: sec.antiSpam?.enabled ? `✅ (${sec.antiSpam.maxMessages} msg/${sec.antiSpam.intervalSec}s → ${sec.antiSpam.action})` : "❌", inline: true },
        { name: "Anti-Mass-Mention", value: sec.antiMassMention?.enabled ? `✅ (max ${sec.antiMassMention.maxMentions})` : "❌", inline: true },
        { name: "Anti-Caps", value: sec.antiCaps?.enabled ? `✅ (${sec.antiCaps.maxPercent}%)` : "❌", inline: true },
        { name: "Anti-Repeat", value: sec.antiRepeat?.enabled ? "✅" : "❌", inline: true },
        { name: "Anti-Webhook", value: sec.antiWebhook?.enabled ? "✅" : "❌", inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed] });
  },
});
