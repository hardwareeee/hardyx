import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  EmbedBuilder,
  Message,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { createEmbed, createErrorEmbed, createSuccessEmbed, createWarningEmbed, HARDYX_COLORS, sanitizeContent, truncate } from "../utils/embeds";
import {
  createReview, getReviewByUser, getReview, updateReview, getRatingStats, ReviewData,
  getGuildConfig, updateGuildConfig,
} from "./data";
import { audit } from "./audit";
import { techLog } from "./techlog";
import { isStaff as hasStaffAccess } from "./staff";
import { randomUUID } from "crypto";

// ---------------------------------------------------------------------------
// Channel resolution — guild config → env → channel name
// ---------------------------------------------------------------------------

function isTextChannel(ch: unknown): ch is import("discord.js").TextChannel {
  return !!ch && typeof (ch as any).isTextBased === "function" && (ch as any).isTextBased() && "send" in (ch as object);
}

async function reviewChannel(guild: import("discord.js").Guild): Promise<import("discord.js").TextChannel | null> {
  // Name match first — stored channel IDs go stale when channels are
  // renamed/recreated (config/env are only fallbacks for custom names).
  const named = guild.channels.cache.find((c) => c.name.toLowerCase() === "reviews" && isTextChannel(c));
  if (named) return named as import("discord.js").TextChannel;
  const envId = process.env.HARDYX_REVIEWS_CHANNEL_ID;
  if (envId) {
    const ch = guild.channels.cache.get(envId);
    if (isTextChannel(ch)) return ch;
  }
  try {
    const cfg = await getGuildConfig(guild.id);
    const configured = cfg.support?.reviewsChannelId;
    if (configured) {
      const ch = guild.channels.cache.get(configured);
      if (isTextChannel(ch)) return ch;
    }
  } catch { /* no config */ }
  return null;
}

/** Channel hosting the review PANEL (the "Leave a Review" button).
 *  Separate from the public reviews channel — config → env → #give-us-a-review. */
async function reviewPanelChannel(guild: import("discord.js").Guild): Promise<import("discord.js").TextChannel | null> {
  const named = guild.channels.cache.find((c) => c.name.toLowerCase() === "give us a review" && isTextChannel(c));
  if (named) return named as import("discord.js").TextChannel;
  const envId = process.env.HARDYX_REVIEW_PANEL_CHANNEL_ID;
  if (envId) {
    const ch = guild.channels.cache.get(envId);
    if (isTextChannel(ch)) return ch;
  }
  try {
    const cfg = await getGuildConfig(guild.id);
    const configured = cfg.support?.reviewPanelChannelId;
    if (configured) {
      const ch = guild.channels.cache.get(configured);
      if (isTextChannel(ch)) return ch;
    }
  } catch { /* no config */ }
  return null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const REVIEW_STATUS_META: Record<string, { label: string; color: number }> = {
  active: { label: "Published", color: HARDYX_COLORS.success },
  hidden: { label: "Hidden by staff", color: HARDYX_COLORS.warning },
  removed: { label: "Removed by staff", color: HARDYX_COLORS.error },
};

function stars(n: number): string {
  return "⭐".repeat(Math.max(0, Math.min(5, n)));
}

function starLabels(n: number): string {
  return ["Very poor", "Poor", "Average", "Good", "Excellent"][n - 1] ?? "";
}

async function replyEphemeral(
  interaction: ButtonInteraction | ModalSubmitInteraction,
  embed: EmbedBuilder | EmbedBuilder[],
  extra?: object,
): Promise<void> {
  const embeds = Array.isArray(embed) ? embed : [embed];
  const i = interaction as any;
  try {
    if (i.replied || i.deferred) await i.followUp({ embeds, flags: MessageFlags.Ephemeral, ...extra }).catch((): null => null);
    else await i.reply({ embeds, flags: MessageFlags.Ephemeral, ...extra }).catch((): null => null);
  } catch (err) {
    techLog("ERROR", "reviews.reply_failed", `${i.customId ?? "?"}: ${String(err).slice(0, 200)}`);
  }
}

function starPickerRow(prefix: "review:pick" | "review:editpick") {
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...[1, 2, 3, 4, 5].map((n) =>
      // No unicode emoji — repeated "⭐" sequences can be rejected by Discord.
      // The numeric label + descriptor is enough.
      new ButtonBuilder().setCustomId(`${prefix}:${n}`).setLabel(`${n} — ${starLabels(n)}`).setStyle(n >= 4 ? ButtonStyle.Success : ButtonStyle.Secondary),
    ),
  )];
}

async function canModerate(interaction: ButtonInteraction): Promise<boolean> {
  if (interaction.user.id === (interaction.client as any).owners?.[0]) return true;
  if (!interaction.guild) return false;
  return hasStaffAccess(interaction.guild, interaction.member as any, interaction.user.id, interaction.client as any);
}

/** Moderation check that also works from DM — rights are verified inside
 *  the review's home guild. */
async function canModerateReview(client: ExtendedClient, interaction: ButtonInteraction, guild: import("discord.js").Guild): Promise<boolean> {
  if (interaction.guild) return canModerate(interaction);
  if (interaction.user.id === (client as any).owners?.[0]) return true;
  const member = await guild.members.fetch(interaction.user.id).catch((): null => null);
  if (!member) return false;
  return hasStaffAccess(guild, member, interaction.user.id, client);
}

// ---------------------------------------------------------------------------
// Panel + overview
// ---------------------------------------------------------------------------

export function reviewPanelEmbed() {
  return createEmbed({
    color: HARDYX_COLORS.general,
    title: "⭐ HARDYX Community Reviews",
    description: "Your feedback matters!\n\nRate your experience with HARDYX and help other members understand the quality of our service.\n\nYour honest feedback helps us improve.\n\n*One review per user.*",
  });
}

export function reviewPanelComponents() {
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("review:start").setLabel("Leave a Review").setEmoji("⭐").setStyle(ButtonStyle.Primary),
  )];
}

export function overviewEmbed(stats: Awaited<ReturnType<typeof getRatingStats>>, guildName: string) {
  const fields: { name: string; value: string; inline?: boolean }[] = [];
  if (stats.total === 0) {
    fields.push({ name: "Rating", value: "No reviews yet", inline: false });
  } else {
    fields.push(
      { name: "Average Rating", value: `**${stats.average} / 5**\n${stars(Math.round(stats.average!))}`, inline: true },
      { name: "Total Reviews", value: String(stats.total), inline: true },
      {
        name: "Distribution",
        value: [5, 4, 3, 2, 1].map((n) => `${stars(n)} ${n} star${n > 1 ? "s" : ""}: **${stats.distribution[n as 1 | 2 | 3 | 4 | 5]}**`).join("\n"),
        inline: false,
      },
    );
  }
  return createEmbed({
    color: HARDYX_COLORS.info,
    title: "⭐ HARDYX – Community Rating",
    description: `Based on real reviews from the ${guildName} community.`,
    fields,
  });
}

/** Creates or updates the pinned rating overview. Never duplicates it. */
export async function updateReviewOverview(guild: import("discord.js").Guild): Promise<void> {
  const channel = await reviewChannel(guild);
  if (!channel) return;
  const stats = await getRatingStats(guild.id);
  const embed = overviewEmbed(stats, guild.name);
  const cfg = await getGuildConfig(guild.id);
  const storedId = cfg.support?.reviewOverviewMessageId;
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) return;

  let msg: Message | null = storedId ? await channel.messages.fetch(storedId).catch((): null => null) : null;
  if (msg) {
    await msg.edit({ embeds: [embed] }).catch((): null => null);
    if (!msg.pinned) await msg.pin().catch((): null => null);
    return;
  }
  msg = await channel.send({ embeds: [embed] });
  await msg.pin().catch((err) => {
    techLog("WARNING", "reviews.pin_failed", `Could not pin review overview in guild ${guild.id}: ${String(err).slice(0, 150)}`, { channel: channel.id });
  });
  await updateGuildConfig(guild.id, (c) => {
    c.support = { ...(c.support ?? {}), reviewOverviewMessageId: msg!.id, reviewsChannelId: channel.id };
  });
  techLog("INFO", "reviews.overview", `Review overview (re)created in guild ${guild.id}`, { channel: channel.id });
}

/** Ensures the pinned rating overview exists in #reviews and the review
 *  panel ("Leave a Review" button) exists in the panel channel
 *  (#give-us-a-review / HARDYX_REVIEW_PANEL_CHANNEL_ID). */
export async function ensureReviewPanels(client: ExtendedClient, guild: import("discord.js").Guild): Promise<boolean> {
  const reviewsCh = await reviewChannel(guild);
  const panelCh = await reviewPanelChannel(guild);
  if (!reviewsCh && !panelCh) {
    techLog("WARNING", "reviews.panel_no_channel", `No reviews channels found in guild ${guild.name} (${guild.id}) — expected #reviews + #give-us-a-review or env IDs`, {
      guildId: guild.id,
      channels: guild.channels.cache.filter((c) => c.isTextBased()).map((c) => c.name).slice(0, 30).join(", "),
    });
    return false;
  }

  if (reviewsCh) {
    await updateReviewOverview(guild).catch((): null => null);
  } else {
    techLog("WARNING", "reviews.overview_no_channel", `No #reviews channel in guild ${guild.id} — overview skipped`);
  }

  if (!panelCh) {
    techLog("WARNING", "reviews.panel_no_channel", `No review panel channel in guild ${guild.name} (${guild.id}) — expected #give-us-a-review or HARDYX_REVIEW_PANEL_CHANNEL_ID`, { guildId: guild.id });
    return false;
  }
  const me = guild.members.me;
  const perms = me ? panelCh.permissionsFor(me) : null;
  if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) {
    techLog("WARNING", "reviews.panel_no_perms", `Missing SendMessages/EmbedLinks in #${panelCh.name} (guild ${guild.id})`);
    return false;
  }

  // Keep channel IDs in sync — channels may have been renamed/recreated,
  // and stale IDs would keep posting reviews to the wrong channel.
  await updateGuildConfig(guild.id, (c) => {
    c.support = {
      ...(c.support ?? {}),
      reviewPanelChannelId: panelCh.id,
      ...(reviewsCh ? { reviewsChannelId: reviewsCh.id } : {}),
    };
  }).catch((): null => null);

  const cfg = await getGuildConfig(guild.id);
  const panelId = cfg.support?.reviewPanelMessageId;
  if (panelId) {
    const msg = await panelCh.messages.fetch(panelId).catch((): null => null);
    if (msg) {
      await msg.edit({ embeds: [reviewPanelEmbed()], components: reviewPanelComponents() }).catch((): null => null);
      return true;
    }
  }
  const msg = await panelCh.send({ embeds: [reviewPanelEmbed()], components: reviewPanelComponents() });
  await updateGuildConfig(guild.id, (c) => {
    c.support = { ...(c.support ?? {}), reviewPanelMessageId: msg.id };
  });
  techLog("INFO", "reviews.panel", `Review panel posted in guild ${guild.id}`, { channel: panelCh.id });
  return true;
}

// ---------------------------------------------------------------------------
// Public review posting + moderation refresh
// ---------------------------------------------------------------------------

function reviewEmbed(r: ReviewData) {
  const meta = REVIEW_STATUS_META[r.status] ?? REVIEW_STATUS_META.active;
  const isPublic = r.status === "active";
  const fields = [
    { name: "Rating", value: `${stars(r.rating)} ${r.rating}/5 — ${starLabels(r.rating)}`, inline: true },
    { name: "Reviewer", value: r.username, inline: true },
    { name: "Submitted", value: `<t:${Math.floor(r.createdAt / 1000)}:d>`, inline: true },
  ];
  if (r.text) fields.push({ name: "Review", value: truncate(sanitizeContent(r.text), 1024), inline: false });
  if (!isPublic) fields.push({ name: "Moderation", value: meta.label, inline: false });
  return createEmbed({
    color: isPublic ? HARDYX_COLORS.success : meta.color,
    title: isPublic ? `⭐ Review — ${truncate(r.username, 80)}` : `⭐ Review (${meta.label})`,
    description: isPublic ? undefined : "This review is not publicly counted.",
    fields,
  });
}

function reviewModComponents(reviewId: string, status: string) {
  const btn = (id: string, label: string, style: ButtonStyle, disabled = false) =>
    new ButtonBuilder().setCustomId(`review:mod:${id}:${reviewId}`).setLabel(label).setStyle(style).setDisabled(disabled);
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    btn("hide", "Hide", ButtonStyle.Secondary, status !== "active"),
    btn("restore", "Restore", ButtonStyle.Success, status === "active"),
    btn("remove", "Remove", ButtonStyle.Danger, status === "removed"),
  )];
}

/** Posts the review embed (no buttons) to the public #reviews channel. */
async function postPublicReview(guild: import("discord.js").Guild, review: ReviewData): Promise<void> {
  const channel = await reviewChannel(guild);
  if (!channel) return;
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) return;
  const msg = await channel.send({ embeds: [reviewEmbed(review)] });
  await updateReview(review.reviewId, { messageId: msg.id, channelId: channel.id });
}

async function refreshReviewMessage(guild: import("discord.js").Guild, review: ReviewData): Promise<void> {
  if (!review.messageId || !review.channelId) {
    // No public message yet (e.g. channel missing at submit) — post it now if active.
    if (review.status === "active") await postPublicReview(guild, review).catch((): null => null);
    return;
  }
  const channel = guild.channels.cache.get(review.channelId);
  if (!channel?.isTextBased()) return;
  const msg = await (channel as any).messages.fetch(review.messageId).catch((): null => null);
  if (!msg) {
    if (review.status === "active") await postPublicReview(guild, review).catch((): null => null);
    return;
  }
  await msg.edit({
    embeds: [reviewEmbed(review)],
    components: [], // channel messages never carry moderation buttons
  }).catch((): null => null);
}

/** Sends the review WITH moderation buttons to staff — dedicated staff
 *  channel (HARDYX_REVIEW_STAFF_CHANNEL_ID) or DM to the server owner. */
async function notifyStaffReview(client: ExtendedClient, guild: import("discord.js").Guild, review: ReviewData): Promise<void> {
  const payload = {
    embeds: [
      createEmbed({
        color: HARDYX_COLORS.info,
        title: `⭐ New review in ${guild.name}`,
        description: "Moderation buttons below.",
      }),
      reviewEmbed(review),
    ],
    components: reviewModComponents(review.reviewId, review.status),
  };

  // 1) Dedicated staff channel via env
  const staffChannelId = process.env.HARDYX_REVIEW_STAFF_CHANNEL_ID;
  if (staffChannelId) {
    const ch = guild.channels.cache.get(staffChannelId);
    if (ch?.isTextBased()) {
      const perms = guild.members.me ? ch.permissionsFor(guild.members.me) : null;
      if (perms?.has("SendMessages") && perms?.has("EmbedLinks")) {
        await (ch as any).send(payload).catch((err: unknown) => {
          techLog("WARNING", "reviews.staff_channel_failed", `${review.reviewId}: ${String(err).slice(0, 150)}`, { guildId: guild.id });
        });
        return;
      }
      techLog("WARNING", "reviews.staff_channel_perms", `Missing SendMessages/EmbedLinks in review staff channel (guild ${guild.id})`);
    } else {
      techLog("WARNING", "reviews.staff_channel_missing", `HARDYX_REVIEW_STAFF_CHANNEL_ID not found in guild ${guild.id}`);
    }
  }

  // 2) Fallback: DM the server owner
  try {
    const owner = await client.users.fetch(guild.ownerId).catch((): null => null);
    if (owner) await owner.send(payload);
  } catch (err) {
    techLog("WARNING", "reviews.staff_dm_failed", `${review.reviewId}: ${String(err).slice(0, 150)}`, { guildId: guild.id });
  }
}

/** Deletes the public review message 3s after a hide/remove moderation. */
function scheduleReviewMessageDelete(guild: import("discord.js").Guild, review: ReviewData): void {
  const channel = review.channelId ? guild.channels.cache.get(review.channelId) : null;
  if (!channel?.isTextBased() || !review.messageId) {
    techLog("WARNING", "reviews.delete_skipped", `No channelId/messageId stored for ${review.reviewId} — cannot auto-delete`, { guildId: guild.id });
    return;
  }
  const messageId = review.messageId;
  setTimeout(() => {
    void (async () => {
      const msg = await (channel as any).messages.fetch(messageId).catch((): null => null);
      if (msg) {
        await msg.delete(`Review ${review.reviewId} ${review.status}`).catch((): null => null);
        techLog("INFO", "reviews.auto_deleted", `Review ${review.reviewId} message deleted (${review.status})`, { guildId: guild.id });
      } else {
        techLog("WARNING", "reviews.delete_missing", `Review message ${messageId} not found for ${review.reviewId}`, { guildId: guild.id });
      }
    })();
  }, 3_000);
}

/** DMs the reviewer their review embed — no buttons, moderation status shown. */
async function dmReviewer(client: ExtendedClient, guild: import("discord.js").Guild, review: ReviewData): Promise<void> {
  const user = await client.users.fetch(review.userId).catch((): null => null);
  if (!user) return;
  const meta = REVIEW_STATUS_META[review.status] ?? REVIEW_STATUS_META.active;
  await user.send({
    embeds: [createEmbed({
      color: meta.color,
      title: `⭐ Your review — ${meta.label}`,
      description: `Your review in **${guild.name}** was marked as **${meta.label}**.`,
      fields: [
        { name: "Rating", value: `${stars(review.rating)} ${review.rating}/5`, inline: true },
        ...(review.text ? [{ name: "Review", value: truncate(sanitizeContent(review.text), 1024), inline: false }] : []),
      ],
    })],
  }).catch((err) => {
    techLog("WARNING", "reviews.dm_failed", `Could not DM reviewer ${review.userId}: ${String(err).slice(0, 150)}`, { guildId: guild.id });
  });
}

// ---------------------------------------------------------------------------
// Button handler — review:* customIds
// ---------------------------------------------------------------------------

export async function handleReviewButton(client: ExtendedClient, interaction: ButtonInteraction): Promise<boolean> {
  const id = interaction.customId;
  const guild = interaction.guild;
  // review:mod also works from DM (staff moderation buttons) — the guild is
  // resolved from the review record inside that branch.
  if (!guild && !id.startsWith("review:mod:")) return false;

  // Star buttons open a modal — showModal must be the first response.
  // Everything else defers immediately so slow DB calls can't hit the 3s limit.
  const opensModal = id.startsWith("review:pick:") || id.startsWith("review:editpick:");
  if (!opensModal) {
    await interaction.deferReply({ ephemeral: true }).catch((): null => null);
  }

  if (id === "review:start") {
    techLog("INFO", "reviews.start", `review:start clicked by ${interaction.user.id}`, { guildId: guild.id, userId: interaction.user.id });
    const existing = await getReviewByUser(interaction.user.id);
    techLog("INFO", "reviews.start_db", `getReviewByUser done (existing=${Boolean(existing)})`, { userId: interaction.user.id });
    if (existing) {
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("review:editstart").setLabel("Edit My Review").setEmoji("✏️").setStyle(ButtonStyle.Secondary),
      );
      await replyEphemeral(interaction, createEmbed({
        color: HARDYX_COLORS.warning,
        title: "You already submitted a review",
        description: "You can only submit one review.\n\nYou can edit your existing review instead — your original submission date is preserved.",
      }), { components: [row] });
      return true;
    }
    await replyEphemeral(interaction, createEmbed({
      color: HARDYX_COLORS.info,
      title: "Rate HARDYX",
      description: "Choose your star rating:",
    }), { components: starPickerRow("review:pick") });
    return true;
  }

  if (id === "review:editstart") {
    const existing = await getReviewByUser(interaction.user.id);
    if (!existing || existing.guildId !== guild.id) { await replyEphemeral(interaction, createErrorEmbed("No Review", "You don't have a review to edit.")); return true; }
    await replyEphemeral(interaction, createEmbed({
      color: HARDYX_COLORS.info,
      title: "Edit Your Review",
      description: `Current rating: ${stars(existing.rating)} ${existing.rating}/5\n\nChoose a new rating:`,
    }), { components: starPickerRow("review:editpick") });
    return true;
  }

  if (id.startsWith("review:pick:") || id.startsWith("review:editpick:")) {
    const rating = parseInt(id.split(":")[2], 10);
    if (rating < 1 || rating > 5) return true;
    const isEdit = id.startsWith("review:editpick");
    const modal = new ModalBuilder()
      .setCustomId(`${isEdit ? "revieweditmodal" : "reviewmodal"}:${rating}`)
      .setTitle(isEdit ? "Edit Your Review" : "Write Your Review");
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("feedback")
          .setLabel("Written review (optional)")
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setMaxLength(1000)
          .setPlaceholder("Share your experience with HARDYX…"),
      ),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (id.startsWith("review:mod:")) {
    const parts = id.split(":"); // review:mod:{action}:{reviewId}
    const action = parts[2];
    const reviewId = parts.slice(3).join(":");
    const review = await getReview(reviewId);
    if (!review) { await replyEphemeral(interaction, createErrorEmbed("Not Found", "This review no longer exists.")); return true; }

    // Resolve the home guild — DM interactions have no guild context.
    const g = guild ?? client.guilds.cache.get(review.guildId);
    if (!g) { await replyEphemeral(interaction, createErrorEmbed("Unavailable", "The review's server is not reachable.")); return true; }

    if (!(await canModerateReview(client, interaction, g))) {
      techLog("WARNING", "reviews.mod_denied", `Unauthorized review moderation attempt by ${interaction.user.id}`, { guildId: g.id, customId: id });
      await replyEphemeral(interaction, createErrorEmbed("No Permission", "Only staff can moderate reviews."));
      return true;
    }
    if (review.guildId !== g.id || !["hide", "restore", "remove"].includes(action)) {
      await replyEphemeral(interaction, createErrorEmbed("Invalid review action"));
      return true;
    }

    const newStatus = action === "hide" ? "hidden" : action === "restore" ? "active" : "removed";
    if (review.status === newStatus) { await replyEphemeral(interaction, createWarningEmbed("No Change", `Review is already ${newStatus}.`)); return true; }
    await updateReview(reviewId, { status: newStatus });
    const updated: typeof review = { ...review, status: newStatus };

    if (newStatus === "hidden" || newStatus === "removed") {
      // Auto-delete mode: the public message is removed after 3 seconds and
      // the reviewer gets a DM copy (no buttons) instead.
      scheduleReviewMessageDelete(g, updated);
      await dmReviewer(client, g, updated);
    } else {
      // Restore — edit back or repost if the message was already deleted.
      await refreshReviewMessage(g, updated).catch((): null => null);
    }
    await updateReviewOverview(g).catch((): null => null);

    techLog("INFO", "reviews.mod", `Review ${reviewId} → ${newStatus} by ${interaction.user.id}`, { guildId: g.id });
    await audit(client, { action: `review.${action}`, ownerId: interaction.user.id, guildId: g.id, details: reviewId });
    await replyEphemeral(interaction, createSuccessEmbed("Done", `Review ${reviewId} is now **${newStatus}**.`));
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Modal handler — reviewmodal:{rating} / revieweditmodal:{rating}
// ---------------------------------------------------------------------------

export async function handleReviewModal(client: ExtendedClient, interaction: ModalSubmitInteraction): Promise<boolean> {
  const id = interaction.customId;
  const guild = interaction.guild;
  if (!guild) return false;
  if (!id.startsWith("reviewmodal:") && !id.startsWith("revieweditmodal:")) return false;

  // Acknowledge immediately — DB writes may exceed Discord's 3s window.
  await interaction.deferReply({ ephemeral: true }).catch((): null => null);

  techLog("INFO", "reviews.modal", `Review modal submitted: ${id}`, { guildId: guild.id, userId: interaction.user.id });
  const isEdit = id.startsWith("revieweditmodal:");
  const rating = parseInt(id.split(":")[1], 10);
  const feedback = interaction.fields.getTextInputValue("feedback")?.trim() ?? "";
  if (rating < 1 || rating > 5) {
    await replyEphemeral(interaction, createErrorEmbed("Invalid Rating", "Rating must be between 1 and 5."));
    return true;
  }

  if (isEdit) {
    const existing = await getReviewByUser(interaction.user.id);
    if (!existing || existing.guildId !== guild.id) { await replyEphemeral(interaction, createErrorEmbed("No Review", "You don't have a review to edit.")); return true; }
    await updateReview(existing.reviewId, { rating, text: feedback.slice(0, 1000) });
    const updated = { ...existing, rating, text: feedback.slice(0, 1000) };
    await refreshReviewMessage(guild, updated).catch((): null => null);
    await updateReviewOverview(guild).catch((): null => null);
    await replyEphemeral(interaction, [
      createSuccessEmbed("Review Updated", "Your review has been updated."),
      reviewEmbed(updated),
    ]);
    techLog("INFO", "reviews.edit", `Review ${existing.reviewId} edited by ${interaction.user.id}`, { guildId: guild.id });
    await audit(client, { action: "review.edited", ownerId: interaction.user.id, guildId: guild.id, details: existing.reviewId });
    return true;
  }

  const result = await createReview({
    reviewId: `REV-${randomUUID().slice(0, 8).toUpperCase()}`,
    userId: interaction.user.id, guildId: guild.id,
    username: interaction.user.username, rating, text: feedback.slice(0, 1000),
  });
  if (!result.ok) {
    await replyEphemeral(interaction, createErrorEmbed("Already Submitted", "You can only submit one review."));
    return true;
  }
  const review = result.review!;
  // Ephemeral confirmation for the reviewer; the review itself is posted
  // publicly in #reviews. Staff get the moderation copy separately.
  await replyEphemeral(interaction, createSuccessEmbed("Review Published", "Thank you for your feedback! Your review is now live in #reviews."));
  await postPublicReview(guild, review).catch((err) =>
    techLog("WARNING", "reviews.post_failed", `${review.reviewId}: ${String(err).slice(0, 150)}`, { guildId: guild.id }));
  await notifyStaffReview(client, guild, review).catch((): null => null);
  await updateReviewOverview(guild).catch((): null => null);
  techLog("SUCCESS", "reviews.submitted", `Review ${review.reviewId} (${rating}★) by ${interaction.user.id}`, { guildId: guild.id });
  await audit(client, { action: "review.submitted", ownerId: interaction.user.id, guildId: guild.id, details: `${review.reviewId} — ${rating} stars` });
  return true;
}
