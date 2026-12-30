import { canConfigureRole } from "../../guards/roles";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";
import { sendLog } from "../../services/logging";

export default new Command({
  name: "verification",
  description: "Configure the verification system.",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageRoles,
  options: [
    {
      name: "setup", description: "Post a verification panel", type: 1, options: [
        { name: "verified_role", description: "Role granted after verification", type: 8, required: true },
        { name: "channel", description: "Channel for the panel (default: current)", type: 7, required: false },
        { name: "unverified_role", description: "Role removed after verification", type: 8, required: false },
        { name: "message", description: "Custom verification message", type: 3, required: false },
      ],
    },
    { name: "disable", description: "Disable verification", type: 1 },
    { name: "config", description: "Show the current verification configuration", type: 1 },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();
    const config = await getGuildConfig(guild.id);
    config.verification ??= { enabled: false, message: "Click the button below to verify." };

    if (sub === "disable") {
      config.verification.enabled = false;
      await saveGuildConfig(guild.id, config);
      await sendLog(guild, "verification", createInfoEmbed("Verification Disabled", `Disabled by ${interaction.user.tag}`));
      return interaction.reply({ embeds: [createSuccessEmbed("Verification Disabled", "The verification system has been turned off.")], flags: MessageFlags.Ephemeral });
    }

    if (sub === "config") {
      const v = config.verification;
      const embed = createEmbed({
        color: HARDYX_COLORS.info,
        title: "Verification Configuration",
        fields: [
          { name: "Enabled", value: String(v.enabled), inline: true },
          { name: "Panel Channel", value: v.channelId ? `<#${v.channelId}>` : "*(not set)*", inline: true },
          { name: "Verified Role", value: v.verifiedRoleId ? `<@&${v.verifiedRoleId}>` : "*(not set)*", inline: true },
          { name: "Unverified Role", value: v.unverifiedRoleId ? `<@&${v.unverifiedRoleId}>` : "*(none)*", inline: true },
          { name: "Message", value: v.message.slice(0, 256), inline: false },
        ],
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    // setup
    const channel = interaction.options.getChannel("channel") ?? interaction.channel;
    const verifiedRole = interaction.options.getRole("verified_role", true);
    const unverifiedRole = interaction.options.getRole("unverified_role");
    const message = interaction.options.getString("message");

    if (!canConfigureRole(guild.roles.cache.get(verifiedRole.id), interaction.member, config) ||
        (unverifiedRole && (unverifiedRole.id === verifiedRole.id ||
          !canConfigureRole(guild.roles.cache.get(unverifiedRole.id), interaction.member, config)))) {
      return interaction.reply({ embeds: [createErrorEmbed("Invalid Role", "Choose a regular, assignable role.")], flags: MessageFlags.Ephemeral });
    }

    config.verification.enabled = true;
    config.verification.channelId = channel?.id;
    config.verification.verifiedRoleId = verifiedRole.id;
    config.verification.unverifiedRoleId = unverifiedRole?.id;
    if (message) config.verification.message = message.slice(0, 1000);
    await saveGuildConfig(guild.id, config);

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("verify:button").setLabel("Verify").setStyle(ButtonStyle.Success).setEmoji("✅"),
    );
    const embed = createEmbed({
      color: HARDYX_COLORS.general,
      title: "Verification",
      description: config.verification.message,
    });
    if ((channel as any)?.isTextBased?.()) {
      await (channel as any).send({ embeds: [embed], components: [row] });
    }
    await sendLog(guild, "verification", createInfoEmbed("Verification Enabled", `Panel posted by ${interaction.user.tag}. Verified role: <@&${verifiedRole.id}>`));
    await interaction.reply({ embeds: [createSuccessEmbed("Verification Enabled", `Panel posted in <#${channel?.id}>. Verified members receive <@&${verifiedRole.id}>.`)], flags: MessageFlags.Ephemeral });
  },
});
