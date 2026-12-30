import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

export default new Command({
  name: "antilink",
  description: "Configure link and invite filtering.",
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  guildOnly: true,
  options: [
    { name: "enabled", description: "Enable anti-link", type: 5, required: false },
    { name: "block_invites", description: "Block Discord invite links", type: 5, required: false },
    { name: "allowed_domains", description: "Comma-separated allowed domains (e.g. github.com,youtube.com)", type: 3, required: false },
    { name: "exempt_channel", description: "Channel ID exempt from filtering", type: 7, required: false },
    { name: "exempt_role", description: "Role exempt from filtering", type: 8, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const config = await getGuildConfig(guild.id);
    const link = (config.security ??= {}).antiLink ??= { enabled: false, blockInvites: true, allowedDomains: [], exemptRoles: [], exemptChannels: [] };
    (config.security as any).antiLink = link;

    const enabled = interaction.options.getBoolean("enabled");
    if (enabled !== null) link.enabled = enabled;
    const blockInvites = interaction.options.getBoolean("block_invites");
    if (blockInvites !== null) link.blockInvites = blockInvites;
    const domains = interaction.options.getString("allowed_domains");
    if (domains !== null) link.allowedDomains = domains.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean).slice(0, 50);
    const channel = interaction.options.getChannel("exempt_channel");
    if (channel) {
      link.exemptChannels = link.exemptChannels ?? [];
      if (!link.exemptChannels.includes(channel.id)) link.exemptChannels.push(channel.id);
    }
    const role = interaction.options.getRole("exempt_role");
    if (role) {
      link.exemptRoles = link.exemptRoles ?? [];
      if (!link.exemptRoles.includes(role.id)) link.exemptRoles.push(role.id);
    }

    await saveGuildConfig(guild.id, config);
    const embed = createEmbed({
      color: HARDYX_COLORS.info,
      title: "Anti-Link Configuration",
      fields: [
        { name: "Enabled", value: String(link.enabled), inline: true },
        { name: "Block Invites", value: String(link.blockInvites), inline: true },
        { name: "Allowed Domains", value: link.allowedDomains.length ? link.allowedDomains.join(", ").slice(0, 1024) : "*(all links blocked)*", inline: false },
        { name: "Exempt Channels", value: String(link.exemptChannels?.length ?? 0), inline: true },
        { name: "Exempt Roles", value: String(link.exemptRoles?.length ?? 0), inline: true },
      ],
    });
    await interaction.reply({ embeds: [embed] });
  },
});
