import { randomUUID } from "crypto";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

export default new Command({
  name: "schedule",
  description: "Schedule recurring announcements.",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageMessages,
  options: [
    {
      name: "create", description: "Create a scheduled message", type: 1, options: [
        { name: "channel", description: "Channel to post in", type: 7, required: true },
        { name: "message", description: "Message content (supports {server}, {memberCount})", type: 3, required: true },
        { name: "interval_minutes", description: "Repeat interval in minutes (min 5)", type: 4, required: true, minValue: 5 },
      ],
    },
    { name: "list", description: "List scheduled messages", type: 1 },
    {
      name: "delete", description: "Delete a scheduled message", type: 1, options: [
        { name: "id", description: "Schedule ID", type: 3, required: true },
      ],
    },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();
    const config = await getGuildConfig(guild.id);
    config.schedules ??= [];

    if (sub === "list") {
      const lines = config.schedules.map((s) => `**${s.id}** — <#${s.channelId}> every ${s.intervalMinutes}m`);
      const embed = createEmbed({ color: HARDYX_COLORS.info, title: "Scheduled Messages", description: lines.length ? lines.join("\n") : "No scheduled messages." });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === "delete") {
      const id = interaction.options.getString("id", true);
      const before = config.schedules.length;
      config.schedules = config.schedules.filter((s) => s.id !== id);
      if (config.schedules.length === before) return interaction.reply({ embeds: [createErrorEmbed("Not Found", "No schedule with that ID.")], flags: MessageFlags.Ephemeral });
      await saveGuildConfig(guild.id, config);
      return interaction.reply({ embeds: [createSuccessEmbed("Schedule Deleted", `Removed schedule **${id}**.`)], flags: MessageFlags.Ephemeral });
    }

    // create
    const channel = interaction.options.getChannel("channel", true);
    const message = interaction.options.getString("message", true);
    const interval = interaction.options.getInteger("interval_minutes", true);
    if (!(channel as any).isTextBased?.()) return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel")], flags: MessageFlags.Ephemeral });
    if (config.schedules.length >= 10) return interaction.reply({ embeds: [createErrorEmbed("Limit Reached", "Maximum 10 scheduled messages per server.")], flags: MessageFlags.Ephemeral });

    const id = randomUUID().slice(0, 8);
    config.schedules.push({ id, channelId: channel.id, content: message.slice(0, 1500), intervalMinutes: interval, lastRun: Date.now() });
    await saveGuildConfig(guild.id, config);
    await interaction.reply({ embeds: [createSuccessEmbed("Schedule Created", `**${id}** will post to <#${channel.id}> every **${interval} minute(s)**.`)], flags: MessageFlags.Ephemeral });
  },
});
