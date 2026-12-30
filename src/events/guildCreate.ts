import { Guild } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { cleanupGuildCommands } from "../services/commands";
import Logger from "../logger";

const logger = new Logger();

export default class GuildCreateEvent extends BaseEvent {
  constructor() {
    super("guildCreate");
  }
  async run(client: ExtendedClient, guild: Guild) {
    // When HARDYX joins a new server, remove any stale guild-scoped command
    // registrations left by previous versions so only global commands apply.
    try {
      const removed = await cleanupGuildCommands(client, guild.id);
      if (removed) logger.info(`[HARDYX] Removed ${removed} legacy guild command(s) in ${guild.name}`);
    } catch (error) {
      logger.warn(`[HARDYX] Guild command cleanup failed for ${guild.id}: ${String(error)}`);
    }
  }
}
