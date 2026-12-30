import { Message } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { sendLog } from "../services/logging";
import { createLogEmbed, sanitizeContent, truncate } from "../utils/embeds";

export default class MessageDeleteEvent extends BaseEvent {
  constructor() {
    super("messageDelete");
  }
  async run(client: ExtendedClient, message: Message) {
    if (!message.guild || message.author?.bot) return;
    const embed = createLogEmbed("Message Deleted")
      .addFields(
        { name: "Author", value: message.author ? `${message.author.tag} (<@${message.author.id}>)` : "Unknown", inline: true },
        { name: "Channel", value: `<#${message.channelId}>`, inline: true },
        { name: "Content", value: truncate(sanitizeContent(message.content || "*(no text content)*"), 1024), inline: false },
      );
    await sendLog(message.guild, "messageDelete", embed);
  }
}
