import { safeAutomaticRole } from "../guards/roles";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
} from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, createWarningEmbed, HARDYX_COLORS, sanitizeContent, truncate } from "../utils/embeds";
import { getGuildConfig, getOpenTicket, createTicket, updateTicket, getTicketByChannel, getGiveawayByMessage, joinGiveaway, claimOpenTicket, getSuggestionByMessage, updateSuggestion, getPollByMessage } from "./data";
import { recordPollVote } from "./polls";
import { sendLog } from "./logging";
import { isTicketStaff as hasStaffAccess } from "./staff";

const verifyCooldown = new Map<string, number>();
const VERIFY_COOLDOWN_MS = 60_000;

async function replyEphemeral(interaction: ButtonInteraction, embed: ReturnType<typeof createErrorEmbed>) {
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch((): null => null);
}

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------

async function openTicket(client: ExtendedClient, interaction: ButtonInteraction) {
  const guild = interaction.guild;
  if (!guild) return;
  const config = await getGuildConfig(guild.id);
  const tickets = config.tickets;
  if (!tickets?.enabled) return replyEphemeral(interaction, createErrorEmbed("Tickets Disabled", "The ticket system is not enabled on this server."));

  const existing = await getOpenTicket(guild.id, interaction.user.id);
  if (existing) return replyEphemeral(interaction, createWarningEmbed("Ticket Already Open", `You already have an open ticket: <#${existing.channelId}>`));



  const category = tickets.categoryId ? guild.channels.cache.get(tickets.categoryId) : null;
  const staffRoleIds = [...new Set([...(tickets.supportRoleIds ?? []), ...(config.staffRoleId ? [config.staffRoleId] : [])])];
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
    { id: client.user!.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory] },
    ...staffRoleIds.filter(id => id !== guild.id && guild.roles.cache.has(id)).map((id) => ({
      id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
    })),
  ];

  const channel = await guild.channels.create({
    name: `ticket-${interaction.user.username}`.slice(0, 90).toLowerCase().replace(/[^a-z0-9-_]/g, "-"),
    type: ChannelType.GuildText,
    parent: category && category.type === ChannelType.GuildCategory ? category.id : null,
    permissionOverwrites: overwrites,
    reason: `Ticket opened by ${interaction.user.tag}`,
  });

  await createTicket({ guildId: guild.id, channelId: channel.id, ownerId: interaction.user.id });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`ticket:claim:${channel.id}`).setLabel("Claim").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`ticket:close:${channel.id}`).setLabel("Close").setStyle(ButtonStyle.Danger),
  );

  const embed = createEmbed({
    color: HARDYX_COLORS.general,
    title: "Support Ticket",
    description: `Hello ${interaction.user}! A staff member will be with you shortly.\nDescribe your issue and a moderator will assist you.`,
    fields: [
      { name: "Opened by", value: `<@${interaction.user.id}>`, inline: true },
      { name: "Channel", value: `<#${channel.id}>`, inline: true },
    ],
  });
  await channel.send({ embeds: [embed], components: [row] });
  await sendLog(guild, "ticket", createInfoEmbed("Ticket Opened", `${interaction.user.tag} opened ticket <#${channel.id}>`));
  await replyEphemeral(interaction, createSuccessEmbed("Ticket Created", `Your ticket has been created: <#${channel.id}>`));
}

async function claimTicket(interaction: ButtonInteraction, channelId: string) {
  const ticket = await getTicketByChannel(channelId);
  if (!ticket || ticket.guildId !== interaction.guildId || interaction.channelId !== channelId) return replyEphemeral(interaction, createErrorEmbed("No Ticket", "This channel is not an active ticket."));
  if (ticket.claimedBy) return replyEphemeral(interaction, createWarningEmbed("Already Claimed", `This ticket is claimed by <@${ticket.claimedBy}>`));
  const member = interaction.member as import("discord.js").GuildMember;
  const allowed = member.permissions.has(PermissionFlagsBits.ManageMessages)
    || member.permissions.has(PermissionFlagsBits.ManageChannels)
    || await hasStaffAccess(interaction.guild!, member, interaction.user.id);
  if (!allowed) {
    return replyEphemeral(interaction, createErrorEmbed("No Permission", "Only staff can claim tickets."));
  }
  if (!await claimOpenTicket(channelId, interaction.user.id))
    return replyEphemeral(interaction, createWarningEmbed("Ticket already claimed or closed"));
  await sendLog(interaction.guild, "ticket", createInfoEmbed("Ticket Claimed", `${interaction.user.tag} claimed <#${channelId}>`));
  await replyEphemeral(interaction, createSuccessEmbed("Ticket Claimed", `You claimed <#${channelId}>.`));
}

interface TicketActor {
  userId: string;
  userTag: string;
  permissions: { has(p: bigint): boolean } | null;
  staffRole?: boolean;
}

/** Shared ticket-close logic used by both the button and `/ticket close`. */
export async function closeTicketChannelCore(
  guild: import("discord.js").Guild,
  channelId: string,
  actor: TicketActor,
  reply: (embed: EmbedBuilder) => Promise<void>,
): Promise<void> {
  const ticket = await getTicketByChannel(channelId);
  if (!ticket || ticket.guildId !== guild.id) { await reply(createErrorEmbed("No Ticket", "This channel is not an active ticket.")); return; }
  const isOwner = actor.userId === ticket.ownerId;
  const isStaff = !!actor.permissions?.has(PermissionFlagsBits.ManageMessages) || !!actor.permissions?.has(PermissionFlagsBits.ManageChannels) || !!actor.staffRole;
  if (!isOwner && !isStaff) { await reply(createErrorEmbed("No Permission", "Only the ticket owner or staff can close this ticket.")); return; }

  const config = await getGuildConfig(guild.id);

  // Transcript
  try {
    const channel = guild.channels.cache.get(channelId);
    if (channel?.isTextBased()) {
      const messages = await (channel as any).messages.fetch({ limit: 100 });
      const lines = [...messages.values()]
        .reverse()
        .map((m: any) => `[${new Date(m.createdTimestamp).toISOString()}] ${m.author.tag}: ${m.content}`);
      const transcript = `HARDYX Ticket Transcript\nChannel: #${(channel as any).name}\nOwner: ${ticket.ownerId}\nClosed by: ${actor.userTag}\n\n${lines.join("\n")}`.slice(0, 1_900_000);
      const targetId = config.tickets?.transcriptChannelId ?? config.modLogChannelId;
      const target = targetId ? guild.channels.cache.get(targetId) : null;
      if (target?.isTextBased()) {
        await (target as any).send({
          embeds: [createEmbed({ color: HARDYX_COLORS.log, title: "Ticket Transcript", description: `Ticket <#${channelId}> closed by ${actor.userTag}.` })],
          files: [{ attachment: Buffer.from(transcript, "utf-8"), name: `transcript-${channelId}.txt` }],
        }).catch((): null => null);
      }
    }
  } catch { /* transcript is best-effort */ }

  await updateTicket(channelId, { closed: true });
  await sendLog(guild, "ticket", createInfoEmbed("Ticket Closed", `${actor.userTag} closed ticket <#${channelId}>`));

  const channel = guild.channels.cache.get(channelId);
  if (channel) {
    await (channel as any).send({ embeds: [createWarningEmbed("Ticket Closed", `This ticket was closed by ${actor.userTag}. The channel will be deleted shortly.`)] }).catch((): null => null);
    setTimeout(() => channel.delete("Ticket closed").catch((): null => null), 5000);
  }
  await reply(createSuccessEmbed("Ticket Closed", "This ticket has been closed."));
}

async function closeTicketButton(client: ExtendedClient, interaction: ButtonInteraction, channelId: string) {
  const staffRole = await hasStaffAccess(interaction.guild!, interaction.member as any, interaction.user.id).catch((): boolean => false);
  await closeTicketChannelCore(
    interaction.guild!,
    channelId,
    { userId: interaction.user.id, userTag: interaction.user.tag, permissions: interaction.memberPermissions, staffRole },
    (embed) => replyEphemeral(interaction, embed),
  );
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

async function handleVerify(interaction: ButtonInteraction) {
  const guild = interaction.guild;
  if (!guild) return;
  const config = await getGuildConfig(guild.id);
  const verification = config.verification;
  if (!verification?.enabled || !verification.verifiedRoleId) {
    return replyEphemeral(interaction, createErrorEmbed("Verification Disabled", "Verification is not configured on this server."));
  }
  const key = `${guild.id}:${interaction.user.id}`;
  const last = verifyCooldown.get(key) ?? 0;
  if (Date.now() - last < VERIFY_COOLDOWN_MS) {
    return replyEphemeral(interaction, createWarningEmbed("Please Wait", "You already verified recently. Try again in a minute."));
  }
  verifyCooldown.set(key, Date.now());

  const member = interaction.member as import("discord.js").GuildMember;
  const verifiedRole = guild.roles.cache.get(verification.verifiedRoleId);
  if (!verifiedRole || !safeAutomaticRole(verifiedRole, config)) return replyEphemeral(interaction, createErrorEmbed("Config Error", "The verified role no longer exists. Ask an admin to re-run `/verification setup`."));

  try {
    await member.roles.add(verifiedRole, "HARDYX verification");
    if (verification.unverifiedRoleId) {
      const unverified = guild.roles.cache.get(verification.unverifiedRoleId);
      if (unverified && safeAutomaticRole(unverified, config) && member.roles.cache.has(unverified.id)) await member.roles.remove(unverified, "HARDYX verification").catch((): null => null);
    }
    await sendLog(guild, "verification", createSuccessEmbed("Member Verified", `${interaction.user.tag} verified their account.`));
    await replyEphemeral(interaction, createSuccessEmbed("Verified", "You have been verified. Welcome!"));
  } catch {
    await replyEphemeral(interaction, createErrorEmbed("Verification Failed", "HARDYX could not assign your role. Please contact staff."));
  }
}

// ---------------------------------------------------------------------------
// Giveaways
// ---------------------------------------------------------------------------

async function handleGiveawayEnter(interaction: ButtonInteraction, messageId: string) {
  const g = await getGiveawayByMessage(messageId);
  if (!g) return replyEphemeral(interaction, createErrorEmbed("Giveaway Not Found", "This giveaway no longer exists."));
  if (g.ended || g.endsAt <= Date.now()) return replyEphemeral(interaction, createWarningEmbed("Giveaway Ended", "This giveaway has already ended."));
  const participants = g.participants ?? [];
  if (participants.includes(interaction.user.id)) {
    return replyEphemeral(interaction, createInfoEmbed("Already Entered", "You have already entered this giveaway."));
  }
  if (!await joinGiveaway(messageId, interaction.user.id))
    return replyEphemeral(interaction, createWarningEmbed("Already entered or giveaway ended"));
  await replyEphemeral(interaction, createSuccessEmbed("Entered!", `You are now entered in the **${truncate(g.prize, 100)}** giveaway. Good luck!`));
}

// ---------------------------------------------------------------------------
// Polls
// ---------------------------------------------------------------------------

async function handlePollVote(interaction: ButtonInteraction, messageId: string, optionIndex: number) {
  const result = await recordPollVote(messageId, optionIndex, interaction.user.id);
  if (!result.ok) return replyEphemeral(interaction, createErrorEmbed("Vote Failed", result.error ?? "Could not record your vote."));
  await replyEphemeral(interaction, createSuccessEmbed("Vote Recorded", "Your vote has been counted."));
}

// ---------------------------------------------------------------------------
// Button roles
// ---------------------------------------------------------------------------

async function handleRoleToggle(interaction: ButtonInteraction, entryId: string) {
  const guild = interaction.guild;
  if (!guild) return;
  const config = await getGuildConfig(guild.id);
  const entry = (config.buttonRoles ?? []).find((r) => r.id === entryId);
  if (!entry || entry.messageId !== interaction.message.id) return replyEphemeral(interaction, createErrorEmbed("Role Not Found", "This role button is no longer configured."));
  const member = interaction.member as import("discord.js").GuildMember;
  const role = guild.roles.cache.get(entry.roleId);
  if (!role || !safeAutomaticRole(role, config)) return replyEphemeral(interaction, createErrorEmbed("Role Missing", "The configured role no longer exists."));
  if (!member.roles.cache.has(role.id)) {
    await member.roles.add(role, "HARDYX button role");
    await replyEphemeral(interaction, createSuccessEmbed("Role Added", `You now have the **${role.name}** role.`));
  } else {
    await member.roles.remove(role, "HARDYX button role");
    await replyEphemeral(interaction, createSuccessEmbed("Role Removed", `The **${role.name}** role was removed.`));
  }
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

async function handleSuggestionReview(interaction: ButtonInteraction, messageId: string, approve: boolean) {
  const member = interaction.member as import("discord.js").GuildMember;
  if (!member.permissions.has(PermissionFlagsBits.ManageMessages)) {
    return replyEphemeral(interaction, createErrorEmbed("No Permission", "Only members who can manage messages can review suggestions."));
  }
  const suggestion = await getSuggestionByMessage(messageId);
  if (!suggestion) return replyEphemeral(interaction, createErrorEmbed("Not Found", "This suggestion no longer exists."));
  if (suggestion.status !== "pending") return replyEphemeral(interaction, createWarningEmbed("Already Reviewed", `This suggestion was already ${suggestion.status}.`));

  await updateSuggestion(messageId, {
    status: approve ? "approved" : "rejected",
    reviewerId: interaction.user.id,
    reviewedAt: Date.now(),
  });

  const guild = interaction.guild!;
  const channel = guild.channels.cache.get(suggestion.channelId);
  if (channel?.isTextBased()) {
    try {
      const msg = await (channel as any).messages.fetch(messageId);
      const embed = createEmbed({
        color: approve ? HARDYX_COLORS.success : HARDYX_COLORS.error,
        title: `Suggestion ${approve ? "Approved" : "Rejected"}`,
        description: sanitizeContent(suggestion.content),
        fields: [
          { name: "Author", value: `<@${suggestion.authorId}>`, inline: true },
          { name: "Reviewed by", value: `<@${interaction.user.id}>`, inline: true },
        ],
      });
      await msg.edit({ embeds: [embed], components: [] }).catch((): null => null);
    } catch { /* message may be gone */ }
  }
  const author = await guild.client.users.fetch(suggestion.authorId).catch((): null => null);
  if (author) {
    await author.send({ embeds: [createEmbed({
      color: approve ? HARDYX_COLORS.success : HARDYX_COLORS.error,
      title: `Your suggestion was ${approve ? "approved" : "rejected"}`,
      description: sanitizeContent(suggestion.content).slice(0, 500),
    })] }).catch((): null => null);
  }
  await sendLog(guild, "moderation", createInfoEmbed("Suggestion Reviewed", `${interaction.user.tag} ${approve ? "approved" : "rejected"} a suggestion by <@${suggestion.authorId}>`));
  await replyEphemeral(interaction, createSuccessEmbed("Done", `Suggestion ${approve ? "approved" : "rejected"}.`));
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export async function handleButtonInteraction(client: ExtendedClient, interaction: ButtonInteraction): Promise<void> {
  const id = interaction.customId;
  try {
    // Reviews route directly to the reviews module — fewer hops, no
    // delegation chain through the support module.
    if (id.startsWith("review:")) {
      const { handleReviewButton } = await import("./reviews");
      if (await handleReviewButton(client, interaction)) return;
    }
    // Bug reports + support tickets are handled by the support module.
    if (id.startsWith("bug:") || id.startsWith("support:")) {
      const { handleSupportButton } = await import("./support");
      if (await handleSupportButton(client, interaction)) return;
    }
    if (id.startsWith("apply:")) {
      const { handleApplyButton } = await import("./applications");
      if (await handleApplyButton(client, interaction)) return;
    }
    if ((id.startsWith("ticket:close:") || id.startsWith("ticket:claim:")) && id.split(":")[2] !== interaction.channelId)
      return replyEphemeral(interaction, createErrorEmbed("Invalid ticket channel"));
    if (/^(giveaway:enter|poll:vote|suggest:approve|suggest:reject):/.test(id) && id.split(":")[2] !== interaction.message.id)
      return replyEphemeral(interaction, createErrorEmbed("Invalid message"));
    if (id === "ticket:open") return await openTicket(client, interaction);
    if (id.startsWith("ticket:claim:")) return await claimTicket(interaction, id.split(":")[2]);
    if (id.startsWith("ticket:close:")) return await closeTicketButton(client, interaction, id.split(":")[2]);
    if (id === "verify:button") return await handleVerify(interaction);
    if (id.startsWith("giveaway:enter:")) return await handleGiveawayEnter(interaction, id.split(":")[2]);
    if (id.startsWith("poll:vote:")) {
      const parts = id.split(":");
      return await handlePollVote(interaction, parts[2], parseInt(parts[3], 10));
    }
    if (id.startsWith("role:toggle:")) return await handleRoleToggle(interaction, id.split(":")[2]);
    if (id.startsWith("suggest:approve:")) return await handleSuggestionReview(interaction, id.split(":")[2], true);
    if (id.startsWith("suggest:reject:")) return await handleSuggestionReview(interaction, id.split(":")[2], false);

    await replyEphemeral(interaction, createErrorEmbed("Unknown Button", "This button is no longer active."));
  } catch (error) {
    console.error(`[HARDYX] Button ${id} failed:`, error);
    const { techLog } = await import("./techlog");
    techLog("ERROR", "button.failed", `Button ${id}: ${error instanceof Error ? error.message : String(error)}`, { customId: id, userId: interaction.user.id, guildId: interaction.guildId ?? "" });
    await replyEphemeral(interaction, createErrorEmbed("Button Error", "Something went wrong handling this button."));
  }
}
