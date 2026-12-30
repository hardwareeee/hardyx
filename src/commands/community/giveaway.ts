import { canPost } from "../../guards/channel";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createSuccessEmbed, HARDYX_COLORS, sanitizeContent } from "../../utils/embeds";
import { createGiveaway, getGiveaways, getGiveawayByMessage, updateGiveaway } from "../../services/data";
import { giveawayEmbed, giveawayComponents, endGiveaway, rerollGiveaway } from "../../services/giveaways";
import { parseDuration } from "../../utils/helpers";
import type { GiveawayData } from "../../services/data";

export default new Command({
  name: "giveaway",
  description: "Manage giveaways.",
  guildOnly: true,
  options: [
    {
      name: "create", description: "Start a giveaway", type: 1, options: [
        { name: "prize", description: "Prize description", type: 3, required: true },
        { name: "duration", description: "Duration (e.g. 1h, 30m, 1d)", type: 3, required: true },
        { name: "winners", description: "Number of winners", type: 4, required: false, minValue: 1, maxValue: 20 },
        { name: "channel", description: "Channel to host in (default: current)", type: 7, required: false },
      ],
    },
    {
      name: "end", description: "End a giveaway early", type: 1, options: [
        { name: "message_id", description: "Giveaway message ID", type: 3, required: false },
      ],
    },
    {
      name: "reroll", description: "Reroll winners of an ended giveaway", type: 1, options: [
        { name: "message_id", description: "Giveaway message ID", type: 3, required: false },
      ],
    },
    { name: "list", description: "List active giveaways", type: 1 },
  ],
  run: async ({ interaction, client }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();
    const isStaff = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) || interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages);

    if (sub === "list") {
      const giveaways = await getGiveaways(guild.id, false);
      const lines = giveaways.map((g) => `**${g.prize}** — ends <t:${Math.floor(g.endsAt / 1000)}:R> in <#${g.channelId}> (${g.participants.length} entries)`);
      const embed = createEmbed({ color: HARDYX_COLORS.info, title: "Active Giveaways", description: lines.length ? lines.join("\n") : "No active giveaways." });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === "create") {
      if (!isStaff) return interaction.reply({ embeds: [createErrorEmbed("Only staff can create giveaways")], flags: MessageFlags.Ephemeral });
      const prize = interaction.options.getString("prize", true).slice(0, 256);
      const ms = parseDuration(interaction.options.getString("duration", true));
      if (!ms || ms < 60_000) return interaction.reply({ embeds: [createErrorEmbed("Invalid Duration", "Giveaways must last at least 1 minute.")], flags: MessageFlags.Ephemeral });
      const winners = interaction.options.getInteger("winners") ?? 1;
      const channel = interaction.options.getChannel("channel") ?? interaction.channel;
      if (!channel || !canPost(interaction.member, channel.id)) return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel")], flags: MessageFlags.Ephemeral });

      const temp: GiveawayData = {
        guildId: guild.id, messageId: "", channelId: channel.id, prize, winners,
        endsAt: Date.now() + ms, participants: [], ended: false, hostId: interaction.user.id, createdAt: Date.now(),
      };
      const msg = await (channel as any).send({ embeds: [giveawayEmbed(temp)] });
      const g = await createGiveaway({
        guildId: guild.id, messageId: msg.id, channelId: channel.id, prize, winners,
        endsAt: temp.endsAt, hostId: interaction.user.id,
      });
      await msg.edit({ components: giveawayComponents(g) });
      await interaction.reply({ embeds: [createSuccessEmbed("Giveaway Started", `**${sanitizeContent(prize)}** giveaway started in <#${channel.id}>!`)], flags: MessageFlags.Ephemeral });
      return;
    }

    if (!isStaff) return interaction.reply({ embeds: [createErrorEmbed("No Permission", "Only staff can end or reroll giveaways.")], flags: MessageFlags.Ephemeral });

    let messageId = interaction.options.getString("message_id");
    if (!messageId) {
      const giveaways = await getGiveaways(guild.id, true);
      const local = giveaways.find((g) => g.channelId === interaction.channelId);
      if (local) messageId = local.messageId;
    }
    if (!messageId) return interaction.reply({ embeds: [createErrorEmbed("Missing ID", "Provide the giveaway message ID or use this in the giveaway channel.")], flags: MessageFlags.Ephemeral });

    const g = await getGiveawayByMessage(messageId);
    if (!g || g.guildId !== guild.id) return interaction.reply({ embeds: [createErrorEmbed("Not Found", "No giveaway found with that ID.")], flags: MessageFlags.Ephemeral });

    if (sub === "end") {
      if (g.ended) return interaction.reply({ embeds: [createErrorEmbed("Already Ended", "This giveaway already ended.")], flags: MessageFlags.Ephemeral });
      await endGiveaway(client, g);
      await interaction.reply({ embeds: [createSuccessEmbed("Giveaway Ended", "The giveaway has been ended and winners announced.")] });
      return;
    }

    if (!g.ended && g.endsAt > Date.now()) return interaction.reply({ embeds: [createErrorEmbed("Still Active", "This giveaway hasn't ended yet.")], flags: MessageFlags.Ephemeral });
    const winners = await rerollGiveaway(client, g);
    await interaction.reply({ embeds: [createSuccessEmbed("Giveaway Rerolled", `New winners: ${winners.length ? winners.map((id) => `<@${id}>`).join(", ") : "none"}`)] });
  },
});
