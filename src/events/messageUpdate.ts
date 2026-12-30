import { Message } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { sendLog } from "../services/logging";
import { createLogEmbed, sanitizeContent, truncate } from "../utils/embeds";

export default class MessageUpdateEvent extends BaseEvent {
  constructor() {
    super("messageUpdate");
  }
  async run(client: ExtendedClient, oldMessage: Message, newMessage: Message) {
    if (!newMessage.guild || newMessage.author?.bot) return;
    if (oldMessage.content === newMessage.content) return;
    const embed = createLogEmbed("Message Edited")
      .addFields(
        { name: "Author", value: `${newMessage.author.tag} (<@${newMessage.author.id}>)`, inline: true },
        { name: "Channel", value: `<#${newMessage.channelId}>`, inline: true },
        { name: "Before", value: truncate(sanitizeContent(oldMessage.content || "*(empty)*"), 1024), inline: false },
        { name: "After", value: truncate(sanitizeContent(newMessage.content || "*(empty)*"), 1024), inline: false },
      );
    await sendLog(newMessage.guild, "messageEdit", embed);
  }
}
