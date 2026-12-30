import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { applyPresence, getMaintenanceMessage, isMaintenanceMode, setMaintenanceMessage, setMaintenanceMode } from "../../services/scheduler";
import { audit } from "../../services/audit";
import { techLog } from "../../services/techlog";
import { refreshStatusBoards } from "../../services/statusboard";

export default new Command({
  name: "maintenance",
  description: "Toggle HARDYX maintenance mode (owner only).",
  ownerOnly: true,
  options: [
    { name: "enable", description: "Enable maintenance mode", type: 1, options: [
      { name: "message", description: "Optional message shown to users during maintenance", type: 3, required: false },
    ]},
    { name: "disable", description: "Disable maintenance mode", type: 1 },
    { name: "status", description: "Show the persisted maintenance state", type: 1 },
  ],
  run: async ({ interaction, client }) => {
    const sub = interaction.options.getSubcommand() as "enable" | "disable" | "status";

    if (sub === "status") {
      const enabled = await isMaintenanceMode();
      const message = await getMaintenanceMessage();
      return interaction.reply({
        embeds: [createEmbed({
          color: enabled ? HARDYX_COLORS.warning : HARDYX_COLORS.success,
          title: "Maintenance Mode",
          description: enabled
            ? `**ENABLED**${message ? `\n\n${message}` : ""}\n\nNon-owner commands are disabled.`
            : "**DISABLED** — all commands are available.",
        })],
        flags: 64,
      });
    }

    if (sub === "enable") {
      const message = interaction.options.getString("message");
      await setMaintenanceMode(true);
      if (message !== null) await setMaintenanceMessage(message);
      await applyPresence(client);
      await refreshStatusBoards(client, true).catch((): number => 0);
      techLog("WARNING", "maintenance.enabled", `Maintenance mode enabled by ${interaction.user.id}`, message ? { message: message.slice(0, 200) } : undefined);
      await audit(client, { action: "maintenance.enable", ownerId: interaction.user.id, details: message ?? undefined });
      return interaction.reply({
        embeds: [createEmbed({
          color: HARDYX_COLORS.warning,
          title: "Maintenance Mode",
          description: "Maintenance mode is **ON** and persisted. Non-owner commands are disabled until it is turned off.",
        })],
        flags: 64,
      });
    }

    // disable
    await setMaintenanceMode(false);
    await applyPresence(client);
    await refreshStatusBoards(client, true).catch((): number => 0);
    techLog("SUCCESS", "maintenance.disabled", `Maintenance mode disabled by ${interaction.user.id}`);
    await audit(client, { action: "maintenance.disable", ownerId: interaction.user.id });
    await interaction.reply({
      embeds: [createEmbed({
        color: HARDYX_COLORS.success,
        title: "Maintenance Mode",
        description: "Maintenance mode is **OFF**. All commands are available.",
      })],
      flags: 64,
    });
  },
});
