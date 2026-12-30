import { ButtonInteraction, InteractionType, MessageFlags, PermissionResolvable } from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { ExtendedInteraction } from "../typings/Command";
import { createErrorEmbed, createInfoEmbed, createWarningEmbed } from "../utils/embeds";
import { isBotOwner } from "../guards/owner";
import { getMaintenanceMessage, isMaintenanceMode } from "../services/scheduler";
import { handleButtonInteraction } from "../services/interactions";

const INTERACTION_TIMEOUT_MS = 12_000;

/** Hard cap on interaction handlers — a hung DB/REST call can never leave
 *  the user staring at "HARDYX is thinking…" forever. */
function withInteractionTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Interaction timed out after ${INTERACTION_TIMEOUT_MS}ms`)), INTERACTION_TIMEOUT_MS),
    ),
  ]);
}

export default class InteractionCreateEvent extends BaseEvent {
  constructor() { super("interactionCreate"); }
  async run(client: ExtendedClient, interaction: ExtendedInteraction | ButtonInteraction) {
    try {
      if (interaction.isButton()) {
        await withInteractionTimeout(handleButtonInteraction(client, interaction));
        return;
      }
      if (interaction.isModalSubmit()) {
        const mi = interaction as any;
        // Review modals route directly to the reviews module.
        if (typeof mi.customId === "string" && (mi.customId.startsWith("reviewmodal:") || mi.customId.startsWith("revieweditmodal:"))) {
          const { handleReviewModal } = await import("../services/reviews");
          if (await withInteractionTimeout(handleReviewModal(client, interaction as any))) return;
        }
        if (typeof mi.customId === "string" && mi.customId.startsWith("applymodal:")) {
          const { handleApplyModal } = await import("../services/applications");
          if (await withInteractionTimeout(handleApplyModal(client, interaction))) return;
        }
        const { handleSupportModal } = await import("../services/support");
        if (await withInteractionTimeout(handleSupportModal(client, interaction))) return;
        const { techLog } = await import("../services/techlog");
        techLog("WARNING", "modal.unhandled", `Unhandled modal submit: ${mi.customId}`, { customId: mi.customId, userId: mi.user?.id });
        return;
      }
      if (interaction.type !== InteractionType.ApplicationCommand) return;

      const command = client.commands.get(interaction.commandName);
      if (!command) {
        return interaction.reply({ embeds: [createErrorEmbed("Unknown Command", `\`/${interaction.commandName}\` is not a HARDYX command.`)], flags: MessageFlags.Ephemeral });
      }
      if (interaction.guildId && !interaction.inCachedGuild()) {
        return interaction.reply({ embeds: [createErrorEmbed("Server unavailable")], flags: MessageFlags.Ephemeral });
      }
      if (command.guildOnly && !interaction.guild) {
        return interaction.reply({ embeds: [createErrorEmbed("Server Only", "This command can only be used inside a server.")], flags: MessageFlags.Ephemeral });
      }
      if (command.ownerOnly && !isBotOwner(interaction.user.id)) {
        return interaction.reply({ embeds: [createErrorEmbed("Owner Only", "Only the configured HARDYX owner can use this command.")], flags: MessageFlags.Ephemeral });
      }
      if (command.defaultMemberPermissions != null &&
          (!interaction.guild || !interaction.memberPermissions?.has(command.defaultMemberPermissions))) {
        return interaction.reply({ embeds: [createErrorEmbed("Missing Permission")], flags: MessageFlags.Ephemeral });
      }
      if (!command.ownerOnly && (await isMaintenanceMode())) {
        const maintenanceMessage = await getMaintenanceMessage().catch((): string => "");
        return interaction.reply({
          embeds: [createWarningEmbed("Maintenance Mode", maintenanceMessage ? `${maintenanceMessage}\n\nHARDYX is currently under maintenance. Please try again later.` : "HARDYX is currently under maintenance. Please try again later.")],
          flags: MessageFlags.Ephemeral,
        });
      }
      const required = (command.userPermissions || []) as PermissionResolvable[];
      if (required.length && !interaction.memberPermissions?.has(required)) {
        return interaction.reply({ embeds: [createErrorEmbed("Missing Permission", "You don't have permission to use this command.")], flags: MessageFlags.Ephemeral });
      }
      const startedAt = Date.now();
      let succeeded = true;
      try {
        await withInteractionTimeout(Promise.resolve(command.run({ args: [], client, interaction })));
      } catch (runError) {
        succeeded = false;
        throw runError;
      } finally {
        const { recordCommandStat } = await import("../services/data");
        await recordCommandStat({
          command: interaction.commandName,
          userId: interaction.user.id,
          guildId: interaction.guildId ?? "",
          success: succeeded,
          durationMs: Date.now() - startedAt,
        }).catch((): null => null);
        if (command.ownerOnly) {
          const { audit } = await import("../services/audit");
          await audit(client, {
            action: `command:${interaction.commandName}`,
            ownerId: interaction.user.id,
            guildId: interaction.guildId ?? undefined,
            details: `success=${succeeded} ${Date.now() - startedAt}ms`,
            success: succeeded,
          }).catch((): null => null);
        }
      }
    } catch (error) {
      console.error(`[HARDYX] Interaction failed:`, error);
      const { techLog } = await import("../services/techlog");
      techLog("ERROR", "interaction.failed", `${interaction.isModalSubmit() ? "Modal" : "Interaction"} ${"customId" in interaction ? interaction.customId : interaction.isCommand() ? interaction.commandName : "?"}: ${error instanceof Error ? error.message : String(error)}`);
      const embed = createErrorEmbed("Command Error", "An error occurred while running this command. The issue has been logged.");
      const i = interaction as ExtendedInteraction;
      try {
        if (i.replied || i.deferred) await i.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch((): null => null);
        else await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch((): null => null);
      } catch { /* interaction may be expired */ }
    }
  }
}
