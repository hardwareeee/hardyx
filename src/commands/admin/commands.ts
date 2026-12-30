import { Command } from "../../structures/Command";
import { createEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { syncApplicationCommands } from "../../services/commands";
import { audit } from "../../services/audit";
import { techLog } from "../../services/techlog";

export default new Command({
  name: "commands",
  description: "HARDYX command administration (owner only).",
  ownerOnly: true,
  options: [
    { name: "sync", description: "Synchronize slash commands with Discord", type: 1 },
  ],
  run: async ({ interaction, client }) => {
    const sub = interaction.options.getSubcommand();
    if (sub !== "sync") return;

    await interaction.deferReply({ ephemeral: true });
    const result = await syncApplicationCommands(client, client.slashCommands);
    techLog(result.success ? "SUCCESS" : "ERROR", "commands.sync", `Manual sync by ${interaction.user.id}: ${result.registered} registered, ${result.removed} removed`, result.error ? { error: result.error.slice(0, 200) } : undefined);
    await audit(client, { action: "commands.sync", ownerId: interaction.user.id, details: `registered=${result.registered} removed=${result.removed}`, success: result.success });
    const embed = createEmbed({
      color: result.success ? HARDYX_COLORS.success : HARDYX_COLORS.error,
      title: "Command Synchronization",
      fields: [
        { name: "Status", value: result.success ? "✅ Success" : "❌ Failed", inline: true },
        { name: "Loaded", value: String(result.loaded), inline: true },
        { name: "Registered", value: String(result.registered), inline: true },
        { name: "Updated", value: String(result.updated), inline: true },
        { name: "Removed", value: String(result.removed), inline: true },
        { name: "Guild Cmds Removed", value: String(result.guildCommandsRemoved), inline: true },
        ...(result.error ? [{ name: "Error", value: result.error.slice(0, 1000), inline: false }] : []),
      ],
    });
    await interaction.editReply({ embeds: [embed] });
  },
});
