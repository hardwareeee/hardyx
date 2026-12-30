import { GuildMember, PermissionFlagsBits as P } from "discord.js";

/** Only relay user content to channels where both the author and bot can post. */
export function canPost(member: GuildMember, id: string): boolean {
  const channel = member.guild.channels.cache.get(id);
  const bot = member.guild.members.me;
  if (!channel?.isSendable() || !bot) return false;
  const send = channel.isThread() ? P.SendMessagesInThreads : P.SendMessages;
  return !!channel.permissionsFor(member)?.has([P.ViewChannel, send]) &&
    !!channel.permissionsFor(bot)?.has([P.ViewChannel, send, P.EmbedLinks]);
}
