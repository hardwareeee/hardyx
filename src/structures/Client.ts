import * as Discord from "discord.js";
import { CommandType } from "../typings/Command";
import { RegisterCommandOptions } from "../typings/Client";

import Logger from "../logger";
import { connect } from "../database";
import { syncApplicationCommands } from "../services/commands";


import { glob, lstat, readdir } from "fs/promises";
import { config } from "dotenv";
import path from "path";

const logger = new Logger();

config();
export class ExtendedClient extends Discord.Client {
  commands: Discord.Collection<string, CommandType> = new Discord.Collection();
  events: Discord.Collection<string, any> = new Discord.Collection();
  owners: string[] = [];
  slashCommands: Discord.ApplicationCommandDataResolvable[] = [];
  constructor(options: Discord.ClientOptions) {
    super(options);
  }
  async start() {
    await this.registerModules();
    await this.registerEvents("../events");
    if (process.env.MONGODB_TOKEN) await connect();
    await this.login(process.env.TOKEN);
  }
  async importFile(filePath: string) {
    return (await import(filePath))?.default;
  }
  async registerCommands({ commands, guildId }: RegisterCommandOptions) {
    if (!this.application) throw new Error("Discord application is not ready yet.");
    await this.application.commands.set(commands, guildId);
    logger.success(`Registered ${commands.length} global slash commands`);
  }
  async registerModules() {
    const slashCommands: Discord.ApplicationCommandDataResolvable[] = [];
    const commandFiles = glob("*/*.{ts,js}", { cwd: path.join(__dirname, "../commands") });
    for await (const relativePath of commandFiles) {
      const filePath = path.join(__dirname, "../commands", relativePath);
      const directory = path.basename(path.dirname(filePath));
      const command: CommandType = await this.importFile(filePath);
      if (!command?.name) continue;
      if (this.commands.has(command.name)) {
        logger.warn(`[HARDYX] Duplicate command name "${command.name}" in ${filePath} — skipping.`);
        continue;
      }
      const properties = { directory, ...command };
      this.commands.set(command.name, properties);
      const applicationCommand: any = { ...command };
      delete applicationCommand.run;
      delete applicationCommand.directory;
      delete applicationCommand.userPermissions;
      delete applicationCommand.guildOnly;
      delete applicationCommand.ownerOnly;
      delete applicationCommand.cooldown;
      slashCommands.push(applicationCommand);
    }
    this.slashCommands = slashCommands;
    this.once("clientReady", async () => {
      try {
        // Full synchronization: registers new commands, updates changed ones and
        // removes commands that no longer exist in the source code.
        await syncApplicationCommands(this, slashCommands);
      } catch (error) {
        logger.error(`Slash command synchronization failed: ${String(error)}`);
      }
    });
  }
  async registerEvents(dir: string) {
    const filePath = path.join(__dirname, dir);
    const files = await readdir(filePath);
    for (const file of files) {
      const stat = await lstat(path.join(filePath, file));
      if (stat.isDirectory()) await this.registerEvents(path.join(dir, file));
      if (file.endsWith(".js") || file.endsWith(".ts")) {
        const { default: Event } = await import(path.join(dir, file));
        const event = new Event();
        this.events.set(event.getName(), event);
        this.on(event.getName(), event.run.bind(event, this));
      }
    }
  }
}
