import { safeAutomaticRole } from "../guards/roles";
import { GuildMember } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { getGuildConfig } from "../services/data";
import { sendLog } from "../services/logging";
import { applyVariables } from "../services/scheduler";
import { trackJoin, handleRaid } from "../services/automod";
import { createEmbed, createLogEmbed, HARDYX_COLORS, sanitizeContent } from "../utils/embeds";

export default class GuildMemberAddEvent extends BaseEvent {
  constructor() {
    super("guildMemberAdd");
  }
  async run(client: ExtendedClient, member: GuildMember) {
    const guild = member.guild;
    const config = await getGuildConfig(guild.id);

    // Anti-raid join tracking
    const { raidDetected, count } = await trackJoin(guild.id);
    if (raidDetected) await handleRaid(guild, count);

    // Welcome message
    if (config.welcome?.enabled && config.welcome.channelId) {
      const channel = guild.channels.cache.get(config.welcome.channelId);
      if (channel?.isTextBased()) {
        const text = sanitizeContent(applyVariables(config.welcome.message, guild, member.user));
        const embed = createEmbed({
          color: HARDYX_COLORS.general,
          title: `Welcome to ${guild.name}`,
          description: text,
        }).setThumbnail(member.user.displayAvatarURL());
        await (channel as any).send({ embeds: [embed] }).catch((): null => null);
      }
    }

    // Autorole
    if (config.autorole?.enabled) {
      for (const roleId of config.autorole.roleIds ?? []) {
        const role = guild.roles.cache.get(roleId);
        if (role && safeAutomaticRole(role, config)) await member.roles.add(role, "HARDYX autorole").catch((): null => null);
      }
    }

    // Unverified role for verification-gated servers
    if (config.verification?.enabled && config.verification.unverifiedRoleId) {
      const role = guild.roles.cache.get(config.verification.unverifiedRoleId);
      if (role && safeAutomaticRole(role, config)) await member.roles.add(role, "HARDYX verification gate").catch((): null => null);
    }

    await sendLog(guild, "join", createLogEmbed("Member Joined", `**${member.user.tag}** (<@${member.id}>) joined the server.`).setThumbnail(member.user.displayAvatarURL()));
  }
}
