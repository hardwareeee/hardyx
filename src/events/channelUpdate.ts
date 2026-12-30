import { Channel } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { sendLog } from "../services/logging";
import { createLogEmbed } from "../utils/embeds";

export default class ChannelUpdateEvent extends BaseEvent {
  constructor() {
    super("channelUpdate");
  }
  async run(client: ExtendedClient, oldChannel: Channel, newChannel: Channel) {
    const guild = (newChannel as { guild?: import("discord.js").Guild | null }).guild;
    if (!guild) return;
    const changes: string[] = [];
    const o = oldChannel as any;
    const n = newChannel as any;
    if (o.name !== n.name) changes.push(`Name: ${o.name} → ${n.name}`);
    if (o.topic !== n.topic) changes.push(`Topic updated`);
    if (o.rateLimitPerUser !== n.rateLimitPerUser) changes.push(`Slowmode: ${o.rateLimitPerUser}s → ${n.rateLimitPerUser}s`);
    if (o.parentId !== n.parentId) changes.push(`Category changed`);
    if (!changes.length) return;

    const embed = createLogEmbed(`Channel Updated: #${(newChannel as any).name ?? "unknown"}`).addFields(
      { name: "Channel", value: `<#${newChannel.id}>`, inline: true },
      { name: "Changes", value: changes.join("\n").slice(0, 1024), inline: false },
    );
    await sendLog(guild, "channelChange", embed);
  }
}
