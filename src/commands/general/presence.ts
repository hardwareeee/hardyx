import { isBotOwner } from "../../guards/owner";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { savePresenceConfig } from "../../services/scheduler";
import { audit } from "../../services/audit";

export default new Command({
  name: "presence",
  description: "Change HARDYX's status and activity (bot owner only).",
  options: [
    { name: "status", description: "Online status", type: 3, required: true, choices: [
      { name: "Online", value: "online" }, { name: "Idle", value: "idle" },
      { name: "Do Not Disturb", value: "dnd" }, { name: "Invisible", value: "invisible" },
    ]},
    { name: "activity", description: "Activity type", type: 3, required: false, choices: [
      { name: "Playing", value: "playing" }, { name: "Watching", value: "watching" },
      { name: "Listening", value: "listening" }, { name: "Competing", value: "competing" },
    ]},
    { name: "text", description: "Slash command shown in the rotation (e.g. \"/help\") — \"auto\" resets to default", type: 3, required: false },
  ],
  run: async ({ interaction, client }) => {
    if (!isBotOwner(interaction.user.id)) {
      return interaction.reply({ embeds: [createErrorEmbed("Owner Only", "Only the configured HARDYX owner can change the presence.")], flags: 64 });
    }
    const status = interaction.options.getString("status", true) as "online" | "idle" | "dnd" | "invisible";
    const activity = interaction.options.getString("activity") || "playing";
    const rawText = interaction.options.getString("text");
    const auto = !rawText || rawText.toLowerCase() === "auto";
    const text = auto ? undefined : rawText!.slice(0, 128);

    // The text is the rotating command entry — the other rotation entries
    // (servers, command count, role) are locked and always active.
    await savePresenceConfig({ status, activity: text, activityType: activity });
    const { applyPresence } = await import("../../services/scheduler");
    await applyPresence(client);
    await audit(client, { action: "presence.update", ownerId: interaction.user.id, details: `${status} ${activity} ${text ?? "auto"}` });

    const embed = createSuccessEmbed(
      "Presence Updated",
      auto
        ? `**${status}** · rotation active — command: \`${process.env.HARDYX_PRESENCE_COMMAND ?? "/help"}\` (change via text or env)`
        : `**${status}** · rotating — command entry: **${activity} ${text}**`,
    );
    await interaction.reply({ embeds: [embed], flags: 64 });
  },
});
