import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createInfoEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

export default new Command({
  name: "automod",
  description: "Configure additional automod filters (mass mentions, caps, repeats).",
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  guildOnly: true,
  options: [
    { name: "mass_mentions", description: "Enable anti-mass-mention", type: 5, required: false },
    { name: "max_mentions", description: "Max mentions allowed per message", type: 4, required: false, minValue: 1, maxValue: 50 },
    { name: "caps_filter", description: "Enable anti-caps filter", type: 5, required: false },
    { name: "caps_percent", description: "Max % of uppercase letters", type: 4, required: false, minValue: 10, maxValue: 100 },
    { name: "repeat_filter", description: "Enable anti-repeat filter", type: 5, required: false },
    { name: "webhook_filter", description: "Enable anti-webhook-spam flag", type: 5, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const config = await getGuildConfig(guild.id);
    const sec = (config.security ??= {});
    sec.antiMassMention ??= { enabled: false, maxMentions: 5 };
    sec.antiCaps ??= { enabled: false, maxPercent: 70, minLength: 10 };
    sec.antiRepeat ??= { enabled: false };
    sec.antiWebhook ??= { enabled: false };

    const mm = interaction.options.getBoolean("mass_mentions");
    if (mm !== null) sec.antiMassMention.enabled = mm;
    const maxMentions = interaction.options.getInteger("max_mentions");
    if (maxMentions !== null) sec.antiMassMention.maxMentions = maxMentions;
    const caps = interaction.options.getBoolean("caps_filter");
    if (caps !== null) sec.antiCaps.enabled = caps;
    const capsPct = interaction.options.getInteger("caps_percent");
    if (capsPct !== null) sec.antiCaps.maxPercent = capsPct;
    const repeat = interaction.options.getBoolean("repeat_filter");
    if (repeat !== null) sec.antiRepeat.enabled = repeat;
    const webhook = interaction.options.getBoolean("webhook_filter");
    if (webhook !== null) sec.antiWebhook.enabled = webhook;

    await saveGuildConfig(guild.id, config);
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: "Automod Configuration",
      fields: [
        { name: "Anti-Mass-Mention", value: `${sec.antiMassMention.enabled} (max ${sec.antiMassMention.maxMentions})`, inline: true },
        { name: "Anti-Caps", value: `${sec.antiCaps.enabled} (max ${sec.antiCaps.maxPercent}%)`, inline: true },
        { name: "Anti-Repeat", value: String(sec.antiRepeat.enabled), inline: true },
        { name: "Anti-Webhook", value: String(sec.antiWebhook.enabled), inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed] });
  },
});
