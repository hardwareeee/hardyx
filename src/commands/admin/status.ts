import { MessageFlags } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { publishStatus, listStatusAnnouncements, STATUS_STATES, StatusState } from "../../services/status";
import { computeBoardState, refreshStatusBoards } from "../../services/statusboard";
import { findBotChannel, setBotChannel } from "../../services/channels";
import { audit } from "../../services/audit";
import { techLog } from "../../services/techlog";

export default new Command({
  name: "status",
  description: "Public status board and announcements (owner only).",
  ownerOnly: true,
  guildOnly: true,
  options: [
    {
      name: "announce", description: "Publish a status announcement to #status", type: 1, options: [
        { name: "state", description: "Status state", type: 3, required: true, choices: [
          { name: "Operational", value: "operational" }, { name: "Restart", value: "restart" },
          { name: "Maintenance Scheduled", value: "maintenance_scheduled" }, { name: "Maintenance", value: "maintenance" },
          { name: "Maintenance Completed", value: "maintenance_completed" }, { name: "Degraded", value: "degraded" },
          { name: "Outage", value: "outage" }, { name: "Critical Incident", value: "incident" },
          { name: "Restored", value: "restored" }, { name: "Info", value: "info" },
        ]},
        { name: "title", description: "Announcement title (default: state label)", type: 3, required: false },
        { name: "message", description: "Announcement description", type: 3, required: false },
      ],
    },
    { name: "board", description: "Force-refresh the persistent status embed now", type: 1 },
    { name: "health", description: "Show the computed health state", type: 1 },
    {
      name: "channel", description: "Set the bot-wide status channel", type: 1, options: [
        { name: "channel", description: "Text channel for status updates", type: 7, required: true },
      ],
    },
    { name: "list", description: "List recent status announcements", type: 1 },
  ],
  run: async ({ interaction, client }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: MessageFlags.Ephemeral });
    const sub = interaction.options.getSubcommand();

    if (sub === "health") {
      const { state, reasons } = await computeBoardState(client);
      return interaction.reply({
        embeds: [createInfoEmbed("HARDYX Health", `**State:** ${state}\n**Reasons:** ${reasons.length ? reasons.join(", ") : "none"}`)],
        flags: 64,
      });
    }

    if (sub === "board") {
      const n = await refreshStatusBoards(client, true);
      return interaction.reply({ embeds: [createSuccessEmbed("Status Board", `Refreshed ${n} status board(s).`)], flags: 64 });
    }

    if (sub === "channel") {
      const channel = interaction.options.getChannel("channel", true);
      if (!("isTextBased" in channel) || !channel.isTextBased() || !("send" in channel)) {
        return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel", "Pick a text channel.")], flags: MessageFlags.Ephemeral });
      }
      await setBotChannel("status", channel.id);
      await refreshStatusBoards(client, true).catch((): number => 0);
      await audit(client, { action: "status.channel_set", ownerId: interaction.user.id, guildId: guild.id, details: `channel=${channel.id}` });
      return interaction.reply({ embeds: [createSuccessEmbed("Status Channel Set", `Status updates will use <#${channel.id}>.`)], flags: 64 });
    }

    if (sub === "list") {
      const items = await listStatusAnnouncements(guild.id, 10);
      const lines = items.map((a) => `**${a.state}** — ${a.title} • <t:${Math.floor(a.publishedAt / 1000)}:d> • ${a.publishStatus}`);
      return interaction.reply({
        embeds: [createEmbed({
          color: HARDYX_COLORS.info,
          title: "Recent Status Announcements",
          description: lines.length ? lines.join("\n") : "No status announcements yet.",
        })],
        flags: 64,
      });
    }

    // announce
    const state = interaction.options.getString("state", true) as StatusState;
    const title = interaction.options.getString("title");
    const message = interaction.options.getString("message");
    const result = await publishStatus(client, guild, state, {
      title: title ?? undefined,
      description: message ?? undefined,
      publishedBy: interaction.user.id,
    });
    if (!result) {
      return interaction.reply({ embeds: [createErrorEmbed("Publish Failed", "No status channel found or missing permissions. Configure one with `/status channel` or create a #status channel.")], flags: MessageFlags.Ephemeral });
    }
    techLog("INFO", "status.announced_manual", `${state} announced by ${interaction.user.id}`, { guildId: guild.id, dedup: result.dedupKey });
    await audit(client, { action: "status.announce", ownerId: interaction.user.id, guildId: guild.id, details: `${state}${title ? ` — ${title}` : ""}` });
    await refreshStatusBoards(client, true).catch((): number => 0);
    await interaction.reply({ embeds: [createSuccessEmbed("Status Announced", `**${result.title}** was posted to the status channel.`)], flags: 64 });
  },
});
