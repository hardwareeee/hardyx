import { ApplicationCommandDataResolvable, Client } from "discord.js";
import { CommandType } from "../typings/Command";
import Logger from "../logger";

const logger = new Logger();
const NAME_REGEX = /^[-_\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;

export interface SyncResult {
  success: boolean;
  loaded: number;
  registered: number;
  updated: number;
  removed: number;
  guildCommandsRemoved: number;
  error?: string;
}

/** Validate a single slash command definition before registration. */
export function validateCommand(command: CommandType | ApplicationCommandDataResolvable, index: number): string | null {
  const cmd = command as CommandType;
  if (!cmd.name || typeof cmd.name !== "string") return `Command at index ${index} has no name.`;
  if (!NAME_REGEX.test(cmd.name)) return `Command "${cmd.name}" has an invalid name.`;
  if (!cmd.description || cmd.description.length > 100) return `Command "${cmd.name}" has an invalid description.`;
  const opts = (cmd as any).options;
  if (opts) {
    for (const opt of opts) {
      if (opt.type === 1 || opt.type === "SUB_COMMAND" || opt.type === "SUB_COMMAND_GROUP") {
        if (opt.options) for (const sub of opt.options) {
          if (sub.name && sub.description && sub.description.length > 100)
            return `Subcommand "${cmd.name} ${opt.name} ${sub.name}" has an invalid description.`;
        }
      } else if (opt.description && opt.description.length > 100) {
        return `Option "${cmd.name} ${opt.name}" has an invalid description.`;
      }
    }
  }
  return null;
}

/**
 * Synchronize global application commands with the current source code.
 * `commands.set()` performs a full overwrite: new commands are added, changed
 * commands are updated and commands missing from the source are removed.
 */
export async function syncApplicationCommands(client: Client, commands: ApplicationCommandDataResolvable[]): Promise<SyncResult> {
  const result: SyncResult = { success: false, loaded: commands.length, registered: 0, updated: 0, removed: 0, guildCommandsRemoved: 0 };

  logger.info("[HARDYX] Starting slash command synchronization...");
  logger.info(`[HARDYX] Loaded ${commands.length} commands.`);

  // Validate everything before touching Discord.
  for (let i = 0; i < commands.length; i++) {
    const problem = validateCommand(commands[i] as CommandType, i);
    if (problem) {
      result.error = problem;
      logger.error(`[HARDYX] Command validation failed: ${problem}`);
      logger.error("[HARDYX] Command synchronization failed.");
      return result;
    }
  }

  try {
    const app = client.application;
    if (!app) throw new Error("Application is not available.");

    const existing = await app.commands.fetch();
    const desired = JSON.stringify(commands.map((c: any) => ({ name: c.name, description: c.description, options: c.options ?? [], default_member_permissions: c.default_member_permissions ?? null, dm_permission: c.dm_permission ?? null })));
    const current = JSON.stringify(existing.map((c) => ({ name: c.name, description: c.description, options: (c.options ?? []).map((o: any) => ({ name: o.name, description: o.description, type: o.type, required: o.required ?? false, choices: o.choices ?? [], options: o.options ?? [], min_value: o.min_value ?? null, max_value: o.max_value ?? null })), default_member_permissions: c.defaultMemberPermissions ?? null, dm_permission: c.dmPermission ?? null })));

    const existingNames = new Set(existing.map((c) => c.name));
    const desiredNames = new Set(commands.map((c: any) => c.name));
    result.removed = [...existingNames].filter((n) => !desiredNames.has(n)).length;
    result.updated = [...desiredNames].filter((n) => existingNames.has(n)).length;
    result.registered = [...desiredNames].filter((n) => !existingNames.has(n)).length;

    // Skip the API write when nothing changed.
    if (desired !== current) {
      await app.commands.set(commands);
    } else {
      logger.info("[HARDYX] Command definitions unchanged; skipping overwrite.");
    }

    // Legacy guild-specific cleanup: previous HARDYX versions may have
    // registered commands per-guild. Guild application commands fetched through
    // this endpoint always belong to this application, so removing them is safe
    // and cannot touch other bots' commands.
    result.guildCommandsRemoved = await cleanupGuildCommands(client);

    result.success = true;
    logger.info(`[HARDYX] Registered ${result.registered} commands.`);
    logger.info(`[HARDYX] Updated ${result.updated} commands.`);
    logger.info(`[HARDYX] Removed ${result.removed} obsolete commands.`);
    if (result.guildCommandsRemoved) logger.info(`[HARDYX] Removed ${result.guildCommandsRemoved} legacy guild command(s).`);
    logger.info("[HARDYX] Command synchronization completed successfully.");
  } catch (error) {
    result.error = String(error);
    logger.error(`[HARDYX] Command synchronization failed: ${String(error)}`);
  }
  return result;
}

/** Remove every guild-scoped application command owned by this application. */
export async function cleanupGuildCommands(client: Client, guildId?: string): Promise<number> {
  let removed = 0;
  const guilds = guildId ? [client.guilds.cache.get(guildId)].filter(Boolean) : [...client.guilds.cache.values()];
  for (const guild of guilds as any[]) {
    try {
      const commands = await guild.commands.fetch();
      if (commands.size === 0) continue;
      await guild.commands.set([]);
      removed += commands.size;
    } catch (error) {
      logger.warn(`[HARDYX] Guild command cleanup failed for guild ${guild.id}: ${String(error)}`);
    }
  }
  return removed;
}
