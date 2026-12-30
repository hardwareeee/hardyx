import { GuildMember } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { sendLog } from "../services/logging";
import { createLogEmbed } from "../utils/embeds";

export default class GuildMemberUpdateEvent extends BaseEvent {
  constructor() {
    super("guildMemberUpdate");
  }
  async run(client: ExtendedClient, oldMember: GuildMember, newMember: GuildMember) {
    const added = newMember.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id) && !r.managed);
    const removed = oldMember.roles.cache.filter((r) => !newMember.roles.cache.has(r.id) && !r.managed);
    if (!added.size && !removed.size) return;

    const fields = [];
    if (added.size) fields.push({ name: "Roles Added", value: added.map((r) => `<@&${r.id}>`).join(", ").slice(0, 1024), inline: true });
    if (removed.size) fields.push({ name: "Roles Removed", value: removed.map((r) => `<@&${r.id}>`).join(", ").slice(0, 1024), inline: true });

    const embed = createLogEmbed(`Role Change: ${newMember.user.tag}`).addFields(
      { name: "Member", value: `<@${newMember.id}>`, inline: true },
      ...fields,
    );
    await sendLog(newMember.guild, "memberRoleChange", embed);
  }
}
