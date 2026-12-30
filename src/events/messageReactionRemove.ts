import { safeAutomaticRole } from "../guards/roles";
import { MessageReaction, PartialMessageReaction, PartialUser, User } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { getGuildConfig } from "../services/data";

export default class MessageReactionRemoveEvent extends BaseEvent {
  constructor() {
    super("messageReactionRemove");
  }
  async run(client: ExtendedClient, reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) {
    if (user.bot) return;
    const guild = reaction.message.guild;
    if (!guild) return;
    const messageId = reaction.message.id;
    if (!messageId) return;

    const config = await getGuildConfig(guild.id);
    const entry = (config.reactionRoles ?? []).find(
      (e) => e.messageId === messageId && (e.emoji === reaction.emoji.name || e.emoji === reaction.emoji.id || e.emoji === reaction.emoji.toString()),
    );
    if (!entry) return;

    const member = await guild.members.fetch(user.id).catch((): null => null);
    const role = guild.roles.cache.get(entry.roleId);
    if (!member || !role || !safeAutomaticRole(role, config)) return;
    if (member.roles.cache.has(role.id)) {
      await member.roles.remove(role, "HARDYX reaction role").catch((): null => null);
    }
  }
}
