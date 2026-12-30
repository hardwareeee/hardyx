import { GuildMember } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { getGuildConfig } from "../services/data";
import { sendLog } from "../services/logging";
import { applyVariables } from "../services/scheduler";
import { createEmbed, createLogEmbed, HARDYX_COLORS, sanitizeContent } from "../utils/embeds";

export default class GuildMemberRemoveEvent extends BaseEvent {
  constructor() {
    super("guildMemberRemove");
  }
  async run(client: ExtendedClient, member: GuildMember) {
    const guild = member.guild;
    const config = await getGuildConfig(guild.id);

    if (config.goodbye?.enabled && config.goodbye.channelId) {
      const channel = guild.channels.cache.get(config.goodbye.channelId);
      if (channel?.isTextBased()) {
        const text = sanitizeContent(applyVariables(config.goodbye.message, guild, member.user));
        const embed = createEmbed({
          color: HARDYX_COLORS.general,
          title: `Goodbye from ${guild.name}`,
          description: text,
        }).setThumbnail(member.user.displayAvatarURL());
        await (channel as any).send({ embeds: [embed] }).catch((): null => null);
      }
    }

    await sendLog(guild, "leave", createLogEmbed("Member Left", `**${member.user.tag}** (<@${member.id}>) left the server.`).setThumbnail(member.user.displayAvatarURL()));
  }
}
