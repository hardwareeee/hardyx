import { Message } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { awardMessageXp } from "../services/xp";
import { runAutomod } from "../services/automod";

export default class MessageCreateEvent extends BaseEvent {
  constructor() {
    super("messageCreate");
  }
  async run(client: ExtendedClient, message: Message) {
    // Automod runs first so spam/links are removed before XP is awarded.
    const result = await runAutomod(message).catch((e): null => { console.error("[HARDYX] automod error:", e); return null; });
    if (result?.deleted) return;
    await awardMessageXp(message).catch((e) => console.error("[HARDYX] xp error:", e));
  }
}
