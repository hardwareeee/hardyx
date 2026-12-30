import { Role } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { sendLog } from "../services/logging";
import { createLogEmbed } from "../utils/embeds";

export default class RoleUpdateEvent extends BaseEvent {
  constructor() {
    super("roleUpdate");
  }
  async run(client: ExtendedClient, oldRole: Role, newRole: Role) {
    const changes: string[] = [];
    if (oldRole.name !== newRole.name) changes.push(`Name: ${oldRole.name} → ${newRole.name}`);
    if (oldRole.color !== newRole.color) changes.push("Color changed");
    if (oldRole.hoist !== newRole.hoist) changes.push(`Hoisted: ${oldRole.hoist} → ${newRole.hoist}`);
    if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) changes.push("Permissions changed");
    if (!changes.length) return;

    const embed = createLogEmbed(`Role Updated: ${newRole.name}`).addFields(
      { name: "Role", value: `<@&${newRole.id}>`, inline: true },
      { name: "Changes", value: changes.join("\n").slice(0, 1024), inline: false },
    );
    await sendLog(newRole.guild, "channelChange", embed);
  }
}
