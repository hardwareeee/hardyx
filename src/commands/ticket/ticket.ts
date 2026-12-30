import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, createWarningEmbed, HARDYX_COLORS, sanitizeContent, truncate } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig, getTicketByChannel, claimOpenTicket, getOpenTicket } from "../../services/data";
import { sendLog } from "../../services/logging";
import { isTicketStaff as hasStaffAccess } from "../../services/staff";

export default new Command({
  name: "ticket",
  description: "Manage the ticket system.",
  guildOnly: true,
  options: [
    {
      name: "setup", description: "Create a ticket panel in this channel", type: 1, options: [
        { name: "category", description: "Category for new tickets", type: 7, channelTypes: [ChannelType.GuildCategory], required: false },
        { name: "support_role", description: "Role that can see and claim tickets", type: 8, required: false },
        { name: "transcript_channel", description: "Channel for ticket transcripts", type: 7, required: false },
      ],
    },
    { name: "close", description: "Close the current ticket", type: 1 },
    { name: "add", description: "Add a user to this ticket", type: 1, options: [
      { name: "user", description: "User to add", type: 6, required: true },
    ]},
    { name: "remove", description: "Remove a user from this ticket", type: 1, options: [
      { name: "user", description: "User to remove", type: 6, required: true },
    ]},
    { name: "rename", description: "Rename this ticket channel", type: 1, options: [
      { name: "name", description: "New channel name", type: 3, required: true },
    ]},
    { name: "claim", description: "Claim this ticket", type: 1 },
    { name: "transcript", description: "Generate a transcript of this ticket", type: 1 },
  ],
  run: async ({ interaction, client }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();
    const config = await getGuildConfig(guild.id);

    // ---- setup ----
    if (sub === "setup") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({ embeds: [createErrorEmbed("No Permission", "You need Manage Channels to set up tickets.")], flags: MessageFlags.Ephemeral });
      }
      const category = interaction.options.getChannel("category");
      const supportRole = interaction.options.getRole("support_role");
      const transcriptChannel = interaction.options.getChannel("transcript_channel");

      if (supportRole?.id === guild.id || supportRole?.managed)
        return interaction.reply({ embeds: [createErrorEmbed("Invalid Support Role")], flags: MessageFlags.Ephemeral });
      config.tickets ??= { enabled: false, supportRoleIds: [] };
      config.tickets.enabled = true;
      if (category) config.tickets.categoryId = category.id;
      if (supportRole) {
        config.tickets.supportRoleIds = [supportRole.id];
      }
      if (transcriptChannel) config.tickets.transcriptChannelId = transcriptChannel.id;
      await saveGuildConfig(guild.id, config);

      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("ticket:open").setLabel("Open Ticket").setStyle(ButtonStyle.Primary).setEmoji("🎫"),
      );
      const embed = createEmbed({
        color: HARDYX_COLORS.general,
        title: "Need Help?",
        description: "Click the button below to open a private support ticket. Our staff will assist you as soon as possible.",
      });
      await interaction.channel?.send({ embeds: [embed], components: [row] });
      await interaction.reply({ embeds: [createSuccessEmbed("Ticket System Ready", "The ticket panel has been posted. Members can click **Open Ticket** to create one.")] , flags: MessageFlags.Ephemeral });
      return;
    }

    // All other subcommands require an active ticket channel.
    const ticket = await getTicketByChannel(interaction.channelId);
    if (!ticket || ticket.guildId !== guild.id) {
      return interaction.reply({ embeds: [createErrorEmbed("Not a Ticket", "This command must be used inside an open ticket channel.")], flags: MessageFlags.Ephemeral });
    }
    const isOwner = interaction.user.id === ticket.ownerId;
    const staffAccess = await hasStaffAccess(guild, interaction.member as any, interaction.user.id).catch((): boolean => false);
    const isStaff = !!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages) || !!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) || staffAccess;

    if (sub === "close") {
      if (!isOwner && !isStaff) return interaction.reply({ embeds: [createErrorEmbed("No Permission")], flags: MessageFlags.Ephemeral });
      const { closeTicketChannelCore } = await import("../../services/interactions");
      await closeTicketChannelCore(
        guild,
        interaction.channelId,
        { userId: interaction.user.id, userTag: interaction.user.tag, permissions: interaction.memberPermissions, staffRole: staffAccess },
        async (embed) => { await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }); },
      );
      return;
    }

    if (!isStaff && (!isOwner || sub === "claim")) {
      return interaction.reply({ embeds: [createErrorEmbed("No Permission", "Only the ticket owner or staff can do this.")], flags: MessageFlags.Ephemeral });
    }

    const channel = guild.channels.cache.get(ticket.channelId);
    if (!channel) return interaction.reply({ embeds: [createErrorEmbed("Channel Missing", "The ticket channel no longer exists.")], flags: MessageFlags.Ephemeral });

    if (sub === "add" || sub === "remove") {
      const user = interaction.options.getUser("user", true);
      const member = await guild.members.fetch(user.id).catch((): null => null);
      if (!member) return interaction.reply({ embeds: [createErrorEmbed("User Not Found")], flags: MessageFlags.Ephemeral });
      try {
        await (channel as any).permissionOverwrites.edit(user.id, {
          ViewChannel: sub === "add",
          SendMessages: sub === "add",
          ReadMessageHistory: sub === "add",
        });
      } catch {
        return interaction.reply({ embeds: [createErrorEmbed("Failed", "Could not update channel permissions.")], flags: MessageFlags.Ephemeral });
      }
      await interaction.reply({ embeds: [createSuccessEmbed(sub === "add" ? "User Added" : "User Removed", `<@${user.id}> was ${sub === "add" ? "added to" : "removed from"} this ticket.`)] });
      return;
    }

    if (sub === "rename") {
      const name = interaction.options.getString("name", true).slice(0, 90).toLowerCase().replace(/[^a-z0-9-_]/g, "-");
      try {
        await channel.setName(name.startsWith("ticket-") ? name : `ticket-${name}`, "Ticket renamed");
        await interaction.reply({ embeds: [createSuccessEmbed("Ticket Renamed", `Channel renamed to **#${name}**.`)] });
      } catch {
        await interaction.reply({ embeds: [createErrorEmbed("Rename Failed", "Could not rename the channel.")], flags: MessageFlags.Ephemeral });
      }
      return;
    }

    if (sub === "claim") {
      if (ticket.claimedBy) return interaction.reply({ embeds: [createWarningEmbed("Already Claimed", `Claimed by <@${ticket.claimedBy}>`)], flags: MessageFlags.Ephemeral });
      if (!await claimOpenTicket(ticket.channelId, interaction.user.id))
        return interaction.reply({ embeds: [createWarningEmbed("Ticket already claimed or closed")], flags: MessageFlags.Ephemeral });
      await (channel as any).send({ embeds: [createInfoEmbed("Ticket Claimed", `${interaction.user.tag} claimed this ticket.`)] }).catch((): null => null);
      await sendLog(guild, "ticket", createInfoEmbed("Ticket Claimed", `${interaction.user.tag} claimed <#${channel.id}>`));
      await interaction.reply({ embeds: [createSuccessEmbed("Ticket Claimed", "You claimed this ticket.")] });
      return;
    }

    if (sub === "transcript") {
      try {
        const messages = await (channel as any).messages.fetch({ limit: 100 });
        const lines = [...messages.values()].reverse().map((m: any) => `[${new Date(m.createdTimestamp).toISOString()}] ${m.author.tag}: ${m.content}`);
        const transcript = `HARDYX Ticket Transcript\nChannel: #${(channel as any).name}\nOwner: ${ticket.ownerId}\nGenerated by: ${interaction.user.tag}\n\n${lines.join("\n")}`.slice(0, 1_900_000);
        const targetId = config.tickets?.transcriptChannelId ?? config.modLogChannelId;
        const target = targetId ? guild.channels.cache.get(targetId) : null;
        if (!target?.isTextBased()) {
          return interaction.reply({ embeds: [createErrorEmbed("No Transcript Channel", "Set a transcript channel with `/ticket setup` first.")], flags: MessageFlags.Ephemeral });
        }
        await (target as any).send({
          embeds: [createEmbed({ color: HARDYX_COLORS.log, title: "Ticket Transcript", description: `Transcript for <#${channel.id}> generated by ${interaction.user.tag}.` })],
          files: [{ attachment: Buffer.from(transcript, "utf-8"), name: `transcript-${channel.id}.txt` }],
        });
        await interaction.reply({ embeds: [createSuccessEmbed("Transcript Sent", `Transcript sent to <#${(target as any).id}>.`)] });
      } catch {
        await interaction.reply({ embeds: [createErrorEmbed("Transcript Failed", "Could not generate the transcript.")], flags: MessageFlags.Ephemeral });
      }
    }
  },
});
