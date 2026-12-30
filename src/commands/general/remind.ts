import { Command } from "../../structures/Command";
import { createEmbed, createSuccessEmbed, HARDYX_COLORS, sanitizeContent, truncate } from "../../utils/embeds";

const MAX_REMINDERS_PER_USER = 5;
const reminders = new Map<string, number>(); // `${userId}` -> count (per-process)

export default new Command({
  name: "remind",
  description: "Set a reminder (e.g. /remind 10m Check the build).",
  options: [
    { name: "time", description: "When (e.g. 30s, 10m, 2h, 1d)", type: 3, required: true },
    { name: "message", description: "Reminder text", type: 3, required: true },
  ],
  run: async ({ interaction, client }) => {
    const { parseDuration, formatDuration } = await import("../../utils/helpers");
    const timeStr = interaction.options.getString("time", true);
    const message = interaction.options.getString("message", true);
    const ms = parseDuration(timeStr);
    if (!ms || ms > 30 * 24 * 3600 * 1000) {
      return interaction.reply({ embeds: [createEmbed({ color: HARDYX_COLORS.error, title: "Invalid Time", description: "Use formats like `30s`, `10m`, `2h`, `1d` (max 30 days)." })], flags: 64 });
    }
    const count = reminders.get(interaction.user.id) ?? 0;
    if (count >= MAX_REMINDERS_PER_USER) {
      return interaction.reply({ embeds: [createEmbed({ color: HARDYX_COLORS.warning, title: "Too Many Reminders", description: `You can only have ${MAX_REMINDERS_PER_USER} active reminders.` })], flags: 64 });
    }
    reminders.set(interaction.user.id, count + 1);

    setTimeout(async () => {
      reminders.set(interaction.user.id, Math.max(0, (reminders.get(interaction.user.id) ?? 1) - 1));
      try {
        await interaction.user.send({
          embeds: [createEmbed({
            color: HARDYX_COLORS.info,
            title: "⏰ Reminder",
            description: sanitizeContent(truncate(message, 1000)),
          })],
        });
      } catch { /* DMs may be disabled */ }
    }, ms);

    await interaction.reply({ embeds: [createSuccessEmbed("Reminder Set", `I'll remind you in **${formatDuration(ms)}**.`)], flags: 64 });
  },
});
