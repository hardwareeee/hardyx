import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { createEmbed, createErrorEmbed, createSuccessEmbed, createWarningEmbed, HARDYX_COLORS, sanitizeContent, truncate } from "../utils/embeds";
import {
  createBugReport, getBugReport, updateBugReport, getBugReports,
} from "./data";
import { ensureReviewPanels } from "./reviews";
export { ensureReviewPanels };
import { getGuildConfig, saveGuildConfig, updateGuildConfig } from "./data";
import { audit } from "./audit";
import { techLog } from "./techlog";
import { isStaff as hasStaffAccess } from "./staff";
import { randomUUID } from "crypto";

// ---------------------------------------------------------------------------
// Channel + panel resolution
// ---------------------------------------------------------------------------

function isTextChannel(ch: unknown): ch is import("discord.js").TextChannel {
  return !!ch && typeof (ch as any).isTextBased === "function" && (ch as any).isTextBased() && "send" in (ch as object);
}

async function supportChannel(guild: import("discord.js").Guild, kind: "bug" | "review"): Promise<import("discord.js").TextChannel | null> {
  const cfg = await getGuildConfig(guild.id);
  const configured = kind === "bug" ? cfg.support?.bugReportsChannelId : cfg.support?.reviewsChannelId;
  if (configured) {
    const ch = guild.channels.cache.get(configured);
    if (isTextChannel(ch)) return ch;
  }
  // Bot-wide env override (useful when channel names differ per deployment).
  const envId = kind === "bug" ? process.env.HARDYX_BUG_REPORTS_CHANNEL_ID : process.env.HARDYX_REVIEWS_CHANNEL_ID;
  if (envId) {
    const ch = guild.channels.cache.get(envId);
    if (isTextChannel(ch)) return ch;
  }
  const name = kind === "bug" ? "bug-reports" : "reviews";
  const found = guild.channels.cache.find((c) => c.name.toLowerCase() === name && isTextChannel(c));
  return (found as import("discord.js").TextChannel | undefined) ?? null;
}

const BUG_STATUSES = ["OPEN", "INVESTIGATING", "FIXED", "REJECTED"] as const;
const BUG_STATUS_META: Record<string, { label: string; color: number; emoji: string }> = {
  OPEN: { label: "Open", color: HARDYX_COLORS.info, emoji: "🟦" },
  INVESTIGATING: { label: "Investigating", color: HARDYX_COLORS.warning, emoji: "🔍" },
  FIXED: { label: "Fixed", color: HARDYX_COLORS.success, emoji: "✅" },
  REJECTED: { label: "Rejected", color: HARDYX_COLORS.error, emoji: "❌" },
};

async function canModerate(interaction: ButtonInteraction): Promise<boolean> {
  if (interaction.user.id === (interaction.client as any).owners?.[0]) return true;
  if (!interaction.guild) return false;
  return hasStaffAccess(interaction.guild, interaction.member as any, interaction.user.id, interaction.client as any);
}

async function replyEphemeral(interaction: ButtonInteraction | import("discord.js").ModalSubmitInteraction | import("discord.js").CommandInteraction, embed: EmbedBuilder, extra?: object) {
  const i = interaction as any;
  try {
    if (i.replied || i.deferred) await i.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral, ...extra }).catch((): null => null);
    else await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, ...extra }).catch((): null => null);
    techLog("INFO", "support.reply", `Replied to ${i.customId ?? i.commandName ?? "?"}`, { customId: i.customId, userId: i.user?.id });
  } catch (err) {
    techLog("ERROR", "support.reply_failed", `${i.customId ?? "?"}: ${String(err).slice(0, 200)}`);
  }
}

// ---------------------------------------------------------------------------
// Bug report panels
// ---------------------------------------------------------------------------

export function bugPanelEmbed() {
  return createEmbed({
    color: HARDYX_COLORS.general,
    title: "🐛 HARDYX Bug Reports",
    description: "Found a bug or something that isn't working correctly?\n\nHelp us improve HARDYX by submitting a detailed bug report.\n\nClick the button below to report a problem.",
  });
}

export function bugPanelComponents() {
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("bug:open").setLabel("Submit Bug Report").setEmoji("🐛").setStyle(ButtonStyle.Danger),
  )];
}

export async function ensureBugPanel(client: ExtendedClient, guild: import("discord.js").Guild): Promise<boolean> {
  const channel = await supportChannel(guild, "bug");
  if (!channel) {
    techLog("WARNING", "support.bugpanel_no_channel", `No bug report channel found in guild ${guild.name} (${guild.id}) — expected #bug-reports or a configured channel ID`, {
      guildId: guild.id,
      channels: guild.channels.cache.filter((c) => c.isTextBased()).map((c) => c.name).slice(0, 30).join(", "),
    });
    return false;
  }
  const cfg = await getGuildConfig(guild.id);
  const existingId = cfg.support?.bugPanelMessageId;
  if (existingId) {
    const msg = await channel.messages.fetch(existingId).catch((): null => null);
    if (msg) {
      await msg.edit({ embeds: [bugPanelEmbed()], components: bugPanelComponents() }).catch((): null => null);
      return true;
    }
  }
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) {
    techLog("WARNING", "support.bugpanel_no_perms", `Missing SendMessages/EmbedLinks in #${channel.name} (guild ${guild.id})`);
    return false;
  }
  const msg = await channel.send({ embeds: [bugPanelEmbed()], components: bugPanelComponents() });
  await updateGuildConfig(guild.id, (c) => {
    c.support = { ...(c.support ?? {}), bugPanelMessageId: msg.id, bugReportsChannelId: channel.id };
  });
  techLog("INFO", "support.bugpanel", `Bug report panel posted in guild ${guild.id}`, { channel: channel.id });
  return true;
}

function bugReportEmbed(r: { reportId: string; username: string; userId: string; title: string; description: string; steps: string; expected: string; actual: string; additional: string; status: string; createdAt: number }) {
  const meta = BUG_STATUS_META[r.status] ?? BUG_STATUS_META.OPEN;
  const fields = [
    { name: "Reporter", value: `${r.username} (<@${r.userId}>)`, inline: true },
    { name: "Status", value: `${meta.emoji} ${meta.label}`, inline: true },
    { name: "Submitted", value: `<t:${Math.floor(r.createdAt / 1000)}:F>`, inline: true },
    { name: "Description", value: truncate(sanitizeContent(r.description), 1024), inline: false },
  ];
  if (r.steps) fields.push({ name: "Steps to Reproduce", value: truncate(sanitizeContent(r.steps), 1024), inline: false });
  if (r.expected) fields.push({ name: "Expected", value: truncate(sanitizeContent(r.expected), 1024), inline: false });
  if (r.actual) fields.push({ name: "Actual / Additional", value: truncate(sanitizeContent(r.actual), 1024), inline: false });
  if (r.additional) fields.push({ name: "Additional Info", value: truncate(sanitizeContent(r.additional), 1024), inline: false });
  return createEmbed({ color: meta.color, title: `🐛 Bug Report ${r.reportId} — ${truncate(r.title, 150)}`, fields });
}

function bugStatusComponents(reportId: string, status: string) {
  const terminal = status === "FIXED" || status === "REJECTED";
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...BUG_STATUSES.map((s) =>
      new ButtonBuilder()
        .setCustomId(`bug:status:${reportId}:${s}`)
        .setLabel(BUG_STATUS_META[s].label)
        .setStyle(s === status ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(terminal || s === status),
    ),
  )];
}

/** Resolves the dedicated support channel: env → guild config → #support name. */
async function resolveSupportChannel(guild: import("discord.js").Guild): Promise<import("discord.js").TextChannel | null> {
  const envId = process.env.HARDYX_SUPPORT_CHANNEL_ID;
  if (envId) {
    const ch = guild.channels.cache.get(envId);
    if (isTextChannel(ch)) return ch;
  }
  const cfg = await getGuildConfig(guild.id);
  const configured = cfg.support?.supportChannelId;
  if (configured) {
    const ch = guild.channels.cache.get(configured);
    if (isTextChannel(ch)) return ch;
  }
  const found = guild.channels.cache.find((c) => c.name.toLowerCase() === "support" && isTextChannel(c));
  return (found as import("discord.js").TextChannel | undefined) ?? null;
}

/** Dedicated staff channel for bug reports ONLY: env → guild config → bug-reports channel.
 *  Never falls back to the support channel — support tickets live there. */
async function bugStaffChannel(guild: import("discord.js").Guild): Promise<import("discord.js").TextChannel | null> {
  const envId = process.env.HARDYX_BUG_STAFF_CHANNEL_ID;
  if (envId) {
    const ch = guild.channels.cache.get(envId);
    if (isTextChannel(ch)) return ch;
  }
  const cfg = await getGuildConfig(guild.id);
  const configured = cfg.support?.staffChannelId;
  if (configured) {
    const ch = guild.channels.cache.get(configured);
    if (isTextChannel(ch)) return ch;
  }
  return supportChannel(guild, "bug");
}

/** Staff channel for support-request fallback posts. */
async function staffChannel(guild: import("discord.js").Guild): Promise<import("discord.js").TextChannel | null> {
  const support = await resolveSupportChannel(guild);
  if (support) return support;
  const cfg = await getGuildConfig(guild.id);
  const configured = cfg.support?.staffChannelId;
  if (configured) {
    const ch = guild.channels.cache.get(configured);
    if (isTextChannel(ch)) return ch;
  }
  return supportChannel(guild, "bug");
}

async function postBugReport(guild: import("discord.js").Guild, report: any): Promise<void> {
  const channel = await bugStaffChannel(guild);
  if (!channel) return;
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) return;
  const msg = await channel.send({ embeds: [bugReportEmbed(report)], components: bugStatusComponents(report.reportId, report.status) });
  await updateBugReport(report.reportId, { staffMessageId: msg.id, staffChannelId: channel.id });

  // Send the reporter a DM copy of their report instead of posting it
  // publicly in the bug-reports channel.
  const reporter = await guild.client.users.fetch(report.userId).catch((): null => null);
  if (reporter) {
    await reporter.send({ embeds: [bugReportEmbed(report)] }).catch((err) => {
      techLog("WARNING", "support.bugdm_failed", `Could not DM reporter ${report.userId}: ${String(err).slice(0, 150)}`);
    });
  }
}

// ---------------------------------------------------------------------------
// Support panel (contact form → staff channel)
// ---------------------------------------------------------------------------

export function supportPanelEmbed() {
  return createEmbed({
    color: HARDYX_COLORS.general,
    title: "🆘 HARDYX Support",
    description: "Need help with HARDYX?\n\nClick the button below to contact the support team. Describe your issue and we'll get back to you as soon as possible.\n\nFor bugs, please use the bug report panel instead.",
  });
}

export function supportPanelComponents() {
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("support:open").setLabel("Contact Support").setEmoji("🆘").setStyle(ButtonStyle.Primary),
  )];
}

export async function ensureSupportPanel(client: ExtendedClient, guild: import("discord.js").Guild): Promise<boolean> {
  const channel = await resolveSupportChannel(guild);
  if (!channel) {
    techLog("WARNING", "support.panel_no_channel", `No support channel found in guild ${guild.name} (${guild.id}) — set HARDYX_SUPPORT_CHANNEL_ID or create #support`, { guildId: guild.id });
    return false;
  }
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) {
    techLog("WARNING", "support.panel_no_perms", `Missing SendMessages/EmbedLinks in support channel (guild ${guild.id})`);
    return false;
  }
  const cfg = await getGuildConfig(guild.id);
  const existingId = cfg.support?.supportPanelMessageId;
  if (existingId) {
    const msg = await channel.messages.fetch(existingId).catch((): null => null);
    if (msg) {
      await msg.edit({ embeds: [supportPanelEmbed()], components: supportPanelComponents() }).catch((): null => null);
      return true;
    }
  }
  const msg = await channel.send({ embeds: [supportPanelEmbed()], components: supportPanelComponents() });
  await updateGuildConfig(guild.id, (c) => {
    c.support = { ...(c.support ?? {}), supportPanelMessageId: msg.id, supportChannelId: channel.id };
  });
  techLog("INFO", "support.panel", `Support panel posted in guild ${guild.id}`, { channel: channel.id });
  return true;
}

const supportRequestCooldown = new Map<string, number>();
const SUPPORT_COOLDOWN_MS = 60_000;

function supportRequestEmbed(r: { subject: string; message: string; details: string; username: string; userId: string; createdAt: number }, ticketTag: string) {
  const fields = [
    { name: "From", value: `${r.username} (<@${r.userId}>)`, inline: true },
    { name: "Submitted", value: `<t:${Math.floor(r.createdAt / 1000)}:F>`, inline: true },
    { name: "Subject", value: truncate(sanitizeContent(r.subject), 200), inline: false },
    { name: "Message", value: truncate(sanitizeContent(r.message), 1024), inline: false },
  ];
  if (r.details) fields.push({ name: "Details", value: truncate(sanitizeContent(r.details), 1024), inline: false });
  return createEmbed({ color: HARDYX_COLORS.info, title: `🆘 Support Request ${ticketTag} — ${truncate(r.subject, 120)}`, fields });
}

// ---------------------------------------------------------------------------
// Button + modal handlers
// ---------------------------------------------------------------------------

const bugReportCooldown = new Map<string, number>();
const BUG_COOLDOWN_MS = 30_000;

export async function handleSupportButton(client: ExtendedClient, interaction: ButtonInteraction): Promise<boolean> {
  const id = interaction.customId;
  const guild = interaction.guild;
  if (!guild) return false;

  // Buttons that open a modal MUST respond with showModal first — everything
  // else defers immediately so slow DB calls can't hit Discord's 3s limit.
  const opensModal = id === "bug:open" || id === "support:open" || id.startsWith("review:pick:") || id.startsWith("review:editpick:");
  if (!opensModal) {
    await interaction.deferReply({ ephemeral: true }).catch((): null => null);
  }

  // ---------------- Bug reports ----------------
  if (id === "bug:open") {
    const modal = new ModalBuilder().setCustomId("bugmodal").setTitle("Submit a Bug Report");
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("title").setLabel("Bug title").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(200),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("description").setLabel("Detailed description").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(2000),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("steps").setLabel("Steps to reproduce").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(2000),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("expected").setLabel("Expected behavior (optional)").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(500),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        // Discord allows max 5 modal fields — "actual" also covers additional info.
        new TextInputBuilder().setCustomId("actual").setLabel("Actual behavior / additional info (optional)").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(2000),
      ),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (id.startsWith("bug:status:")) {
    if (!(await canModerate(interaction))) {
      await replyEphemeral(interaction, createErrorEmbed("No Permission", "Only staff can change bug report statuses."));
      return true;
    }
    const parts = id.split(":"); // bug:status:{reportId}:{STATUS}
    const reportId = parts[2];
    const newStatus = parts[3];
    if (!BUG_STATUSES.includes(newStatus as any)) return true;
    const report = await getBugReport(reportId);
    if (!report || report.guildId !== guild.id) { await replyEphemeral(interaction, createErrorEmbed("Not Found", "This bug report no longer exists.")); return true; }
    if (report.status === newStatus) { await replyEphemeral(interaction, createWarningEmbed("No Change", `This report is already ${newStatus}.`)); return true; }

    await updateBugReport(reportId, { status: newStatus as any });
    const updated = { ...report, status: newStatus };

    // Update the staff message
    if (report.staffMessageId && report.staffChannelId) {
      const ch = guild.channels.cache.get(report.staffChannelId);
      if (ch?.isTextBased()) {
        const msg = await (ch as any).messages.fetch(report.staffMessageId).catch((): null => null);
        if (msg) await msg.edit({ embeds: [bugReportEmbed(updated)], components: bugStatusComponents(reportId, newStatus) }).catch((): null => null);
      }
    }
    // Notify reporter (best effort, no internal details)
    if (!report.reporterNotified || newStatus === "FIXED" || newStatus === "REJECTED") {
      const reporter = await client.users.fetch(report.userId).catch((): null => null);
      if (reporter) {
        await reporter.send({ embeds: [createEmbed({
          color: BUG_STATUS_META[newStatus].color,
          title: `Bug Report ${reportId} — ${BUG_STATUS_META[newStatus].label}`,
          description: `Your bug report "${truncate(report.title, 100)}" was marked as **${BUG_STATUS_META[newStatus].label}**.`,
        })] }).catch((): null => null);
        await updateBugReport(reportId, { reporterNotified: true });
      }
    }
    techLog("INFO", "support.bugstatus", `Bug ${reportId} → ${newStatus} by ${interaction.user.id}`, { guildId: guild.id });
    await audit(client, { action: "bugreport.status", ownerId: interaction.user.id, guildId: guild.id, details: `${reportId} → ${newStatus}` });
    await replyEphemeral(interaction, createSuccessEmbed("Status Updated", `Bug report ${reportId} is now **${BUG_STATUS_META[newStatus].label}**.`));
    return true;
  }

  // ---------------- Support contact ----------------
  if (id === "support:open") {
    const modal = new ModalBuilder().setCustomId("supportmodal").setTitle("Contact HARDYX Support");
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("subject").setLabel("Subject").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(200),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("message").setLabel("How can we help?").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(2000),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("details").setLabel("Additional details (optional)").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000),
      ),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (id.startsWith("support:close:")) {
    const ticketTag = id.split(":")[2] ?? "";
    const channel = interaction.channel;
    if (!channel || !channel.isTextBased()) return true;
    const topic = (channel as any).topic ?? "";
    const ownerId = topic.match(/support-owner:(\d+)/)?.[1];
    const isOwner = ownerId === interaction.user.id;
    const staffAccess = await hasStaffAccess(guild, interaction.member as any, interaction.user.id, client).catch((): boolean => false);
    const isStaff = !!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages) || staffAccess;
    if (!isOwner && !isStaff) {
      await replyEphemeral(interaction, createErrorEmbed("No Permission", "Only the requester or staff can close this request."));
      return true;
    }
    await replyEphemeral(interaction, createSuccessEmbed("Request Closed", `Closing **${ticketTag}** — the channel will be deleted shortly.`));
    techLog("INFO", "support.close", `Support request ${ticketTag} closed by ${interaction.user.id}`, { guildId: guild.id, channel: channel.id });
    await audit(client, { action: "support.close", ownerId: interaction.user.id, guildId: guild.id, details: ticketTag });
    setTimeout(() => channel.delete(`Support request ${ticketTag} closed`).catch((): null => null), 5000);
    return true;
  }

  // ---------------- Reviews (delegated to reviews.ts) ----------------
  if (id.startsWith("review:")) {
    const { handleReviewButton } = await import("./reviews");
    return handleReviewButton(client, interaction);
  }

  return false;
}

export async function handleSupportModal(client: ExtendedClient, interaction: import("discord.js").ModalSubmitInteraction): Promise<boolean> {
  const id = interaction.customId;
  const guild = interaction.guild;
  if (!guild) return false;
  const isBugModal = id === "bugmodal";
  const isSupportModal = id === "supportmodal";
  const isReviewModal = id.startsWith("reviewmodal:") || id.startsWith("revieweditmodal:");
  if (!isBugModal && !isSupportModal && !isReviewModal) return false;
  // Acknowledge immediately — DB writes may exceed Discord's 3s response window.
  await interaction.deferReply({ ephemeral: true }).catch((): null => null);

  if (isReviewModal) {
    const { handleReviewModal } = await import("./reviews");
    return handleReviewModal(client, interaction);
  }

  // ---------------- Bug report submission ----------------
  if (id === "bugmodal") {
    const key = `${guild.id}:${interaction.user.id}`;
    const last = bugReportCooldown.get(key) ?? 0;
    if (Date.now() - last < BUG_COOLDOWN_MS) {
      await replyEphemeral(interaction, createWarningEmbed("Please Wait", "Please wait a moment before submitting another report."));
      return true;
    }
    bugReportCooldown.set(key, Date.now());

    const title = interaction.fields.getTextInputValue("title").trim();
    const description = interaction.fields.getTextInputValue("description").trim();
    const steps = interaction.fields.getTextInputValue("steps").trim();
    const expected = interaction.fields.getTextInputValue("expected")?.trim() ?? "";
    const actual = interaction.fields.getTextInputValue("actual")?.trim() ?? "";
    const additional = "";

    if (!title || !description || !steps) {
      await replyEphemeral(interaction, createErrorEmbed("Missing Fields", "Title, description and steps are required."));
      return true;
    }

    const reportId = `BUG-${randomUUID().slice(0, 8).toUpperCase()}`;
    const report = await createBugReport({
      reportId, guildId: guild.id, userId: interaction.user.id,
      username: interaction.user.username, title, description, steps, expected, actual, additional,
    });
    await postBugReport(guild, report);
    await replyEphemeral(interaction, createSuccessEmbed("Report Submitted", `Thank you! Your bug report **${reportId}** has been received. Staff will review it soon.`));
    techLog("INFO", "support.bugreport", `Bug report ${reportId} submitted by ${interaction.user.id}`, { guildId: guild.id });
    await audit(client, { action: "bugreport.submitted", ownerId: interaction.user.id, guildId: guild.id, details: `${reportId} — ${title.slice(0, 100)}` });
    return true;
  }

  // ---------------- Support request submission ----------------
  if (id === "supportmodal") {
    const key = `support:${guild.id}:${interaction.user.id}`;
    const last = supportRequestCooldown.get(key) ?? 0;
    if (Date.now() - last < SUPPORT_COOLDOWN_MS) {
      await replyEphemeral(interaction, createWarningEmbed("Please Wait", "Please wait a moment before sending another request."));
      return true;
    }
    supportRequestCooldown.set(key, Date.now());

    const subject = interaction.fields.getTextInputValue("subject").trim();
    const message = interaction.fields.getTextInputValue("message").trim();
    const details = interaction.fields.getTextInputValue("details")?.trim() ?? "";
    if (!subject || !message) {
      await replyEphemeral(interaction, createErrorEmbed("Missing Fields", "Subject and message are required."));
      return true;
    }

    const me = guild.members.me;
    const ticketTag = `REQ-${randomUUID().slice(0, 6).toUpperCase()}`;
    const embed = supportRequestEmbed(
      { subject, message, details, username: interaction.user.username, userId: interaction.user.id, createdAt: Date.now() },
      ticketTag,
    );
    const closeRow = [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`support:close:${ticketTag}`).setLabel("Close Request").setEmoji("🔒").setStyle(ButtonStyle.Danger),
    )];

    // Ticket-style flow: create a private channel for this request when the
    // bot has ManageChannels. Falls back to posting in the support channel.
    const botPerms = me ? guild.members.me!.permissions : null;
    if (botPerms?.has(PermissionFlagsBits.ManageChannels)) {
      try {
        const cfg = await getGuildConfig(guild.id);
        const categoryId = process.env.HARDYX_SUPPORT_CATEGORY_ID ?? cfg.support?.supportCategoryId;
        const category = categoryId ? guild.channels.cache.get(categoryId) : null;
        const staffRoleIds = new Set<string>([
          ...(cfg.tickets?.supportRoleIds ?? []),
          ...(cfg.staffRoleId ? [cfg.staffRoleId] : []),
          ...guild.roles.cache.filter((r) => r.permissions.has(PermissionFlagsBits.Administrator)).map((r) => r.id),
        ]);
        const channel = await guild.channels.create({
          name: `support-${interaction.user.username}`.slice(0, 90).toLowerCase().replace(/[^a-z0-9-_]/g, "-"),
          type: ChannelType.GuildText,
          parent: category && category.type === ChannelType.GuildCategory ? category.id : null,
          topic: `support-owner:${interaction.user.id} • ${ticketTag}`,
          permissionOverwrites: [
            { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
            { id: client.user!.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory] },
            ...[...staffRoleIds].filter(id => id !== guild.id && guild.roles.cache.has(id)).map((id) => ({
              id,
              allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
            })),
          ],
          reason: `Support request ${ticketTag} by ${interaction.user.tag}`,
        });
        await channel.send({ embeds: [embed], components: closeRow });
        techLog("INFO", "support.request", `Support request ${ticketTag} → channel ${channel.id} (guild ${guild.id})`);
        await audit(client, { action: "support.request", ownerId: interaction.user.id, guildId: guild.id, details: `${ticketTag} — ${subject.slice(0, 100)}` });
        await replyEphemeral(interaction, createSuccessEmbed("Request Sent", `Your request **${ticketTag}** was created: <#${channel.id}> — staff will assist you there.`));
        return true;
      } catch (err) {
        techLog("WARNING", "support.channel_create_failed", `${ticketTag}: ${String(err).slice(0, 200)}`, { guildId: guild.id });
        // fall through to channel-post fallback
      }
    }

    const channel = await staffChannel(guild);
    if (!channel) {
      await replyEphemeral(interaction, createErrorEmbed("Unavailable", "The support channel is not configured."));
      return true;
    }
    const perms = me ? channel.permissionsFor(me) : null;
    if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) {
      await replyEphemeral(interaction, createErrorEmbed("Unavailable", "HARDYX cannot post to the support channel."));
      return true;
    }
    await channel.send({ embeds: [embed], components: closeRow, allowedMentions: { users: [interaction.user.id] } });
    techLog("INFO", "support.request", `Support request ${ticketTag} from ${interaction.user.id} (channel fallback)`, { guildId: guild.id });
    await audit(client, { action: "support.request", ownerId: interaction.user.id, guildId: guild.id, details: `${ticketTag} — ${subject.slice(0, 100)}` });
    await replyEphemeral(interaction, createSuccessEmbed("Request Sent", `Your request **${ticketTag}** was sent to the support team. Thank you!`));
    return true;
  }


  return false;
}

// ---------------------------------------------------------------------------
// Auto-setup on startup
// ---------------------------------------------------------------------------

/** Panels are only posted in the dedicated support server when configured. */
export function isSupportGuild(guild: import("discord.js").Guild): boolean {
  const supportGuildId = process.env.HARDYX_SUPPORT_GUILD_ID;
  return !supportGuildId || guild.id === supportGuildId;
}

/** Ensures bug + review + support panels exist — support server only when configured. */
export async function ensureAllSupportPanels(client: ExtendedClient): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    if (!isSupportGuild(guild)) continue;
    try {
      await ensureBugPanel(client, guild).catch((): boolean => false);
      await ensureReviewPanels(client, guild).catch((): boolean => false);
      await ensureSupportPanel(client, guild).catch((): boolean => false);
    } catch {
      // per-guild failures are non-fatal
    }
  }
}
