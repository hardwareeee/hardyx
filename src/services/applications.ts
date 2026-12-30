import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { ExtendedClient } from "../structures/Client";
import { createEmbed, createErrorEmbed, createSuccessEmbed, HARDYX_COLORS, sanitizeContent, truncate } from "../utils/embeds";
import { getGuildConfig, getKV, setKV, updateGuildConfig } from "./data";
import { techLog } from "./techlog";
import { isStaff as hasStaffAccess } from "./staff";

// ---------------------------------------------------------------------------
// Channel resolution — env → guild config → channel name
// ---------------------------------------------------------------------------

function isTextChannel(ch: unknown): ch is import("discord.js").TextChannel {
  return !!ch && typeof (ch as any).isTextBased === "function" && (ch as any).isTextBased() && "send" in (ch as object);
}

async function applicationsChannel(guild: import("discord.js").Guild): Promise<import("discord.js").TextChannel | null> {
  const envId = process.env.HARDYX_STAFF_APP_CHANNEL_ID;
  if (envId) {
    const ch = guild.channels.cache.get(envId);
    if (isTextChannel(ch)) return ch;
  }
  try {
    const cfg = await getGuildConfig(guild.id);
    const configured = cfg.support?.staffChannelId;
    if (configured) {
      const ch = guild.channels.cache.get(configured);
      if (isTextChannel(ch)) return ch;
    }
  } catch { /* fall through */ }
  const found = guild.channels.cache.find((c) =>
    ["staff-applications", "applications", "apply"].includes(c.name.toLowerCase()) && isTextChannel(c));
  return (found as import("discord.js").TextChannel | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Modal handler — applymodal:staff
// ---------------------------------------------------------------------------

interface ApplicationData {
  appId: string;
  userId: string;
  username: string;
  guildId: string;
  channelId: string;
  messageId: string;
  status: "pending" | "accepted" | "rejected";
  fields: { age: string; availability: string; experience: string; reason: string; extra: string };
  createdAt: number;
}

const KV_PREFIX = "staffapp:";

// ---------------------------------------------------------------------------
// Apply panel — posted via /panel apply, opens the application modal
// ---------------------------------------------------------------------------

export function buildApplyModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("applymodal:staff")
    .setTitle("Staff Application");

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId("age")
        .setLabel("Your age")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(3),
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId("availability")
        .setLabel("Timezone / availability")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(100)
        .setPlaceholder("e.g. CET, active 15:00-23:00"),
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId("experience")
        .setLabel("Moderation / Discord experience")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
        .setMaxLength(1000)
        .setPlaceholder("Previous staff experience, communities, tools you know…"),
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId("reason")
        .setLabel("Why do you want to join the staff?")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
        .setMaxLength(1000),
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId("extra")
        .setLabel("Anything else? (optional)")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
        .setMaxLength(1000),
    ),
  );
  return modal;
}

export function applyPanelEmbed() {
  return createEmbed({
    color: HARDYX_COLORS.general,
    title: "📝 Join the HARDYX Staff",
    description: "Want to help moderate and grow the community?\n\nClick the button below to submit a staff application. The staff team reviews every application personally.",
  });
}

export function applyPanelComponents() {
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("apply:open").setLabel("Apply for Staff").setEmoji("📝").setStyle(ButtonStyle.Primary),
  )];
}

/** Posts or repairs the staff-application panel in the given channel. */
export async function ensureApplyPanel(guild: import("discord.js").Guild, channel: import("discord.js").TextChannel): Promise<boolean> {
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) return false;

  const cfg = await getGuildConfig(guild.id);
  const panelId = cfg.support?.staffAppPanelMessageId;
  if (panelId && cfg.support?.staffAppPanelChannelId === channel.id) {
    const msg = await channel.messages.fetch(panelId).catch((): null => null);
    if (msg) {
      await msg.edit({ embeds: [applyPanelEmbed()], components: applyPanelComponents() }).catch((): null => null);
      return true;
    }
  }
  const msg = await channel.send({ embeds: [applyPanelEmbed()], components: applyPanelComponents() });
  await updateGuildConfig(guild.id, (c) => {
    c.support = { ...(c.support ?? {}), staffAppPanelMessageId: msg.id, staffAppPanelChannelId: channel.id };
  });
  techLog("INFO", "applications.panel", `Staff application panel posted in guild ${guild.id}`, { channel: channel.id });
  return true;
}

function kvKey(guildId: string, appId: string): string {
  return `${KV_PREFIX}${guildId}:${appId}`;
}

function applicationEmbed(app: ApplicationData) {
  return createEmbed({
    color: HARDYX_COLORS.info,
    title: `📝 Staff Application — ${app.appId}`,
    description: `Submitted by <@${app.userId}>`,
    fields: [
      { name: "Age", value: app.fields.age || "—", inline: true },
      { name: "Availability", value: truncate(sanitizeContent(app.fields.availability), 100), inline: true },
      { name: "Experience", value: truncate(sanitizeContent(app.fields.experience), 1024), inline: false },
      { name: "Why staff?", value: truncate(sanitizeContent(app.fields.reason), 1024), inline: false },
      ...(app.fields.extra ? [{ name: "Additional info", value: truncate(sanitizeContent(app.fields.extra), 1024), inline: false }] : []),
      { name: "Status", value: app.status === "pending" ? "⏳ Pending" : app.status === "accepted" ? "✅ Accepted" : "❌ Rejected", inline: true },
    ],
  });
}

function applicationComponents(appId: string, status: string) {
  if (status !== "pending") return [];
  return [new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`apply:accept:${appId}`).setLabel("Accept").setEmoji("✅").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`apply:reject:${appId}`).setLabel("Reject").setEmoji("❌").setStyle(ButtonStyle.Danger),
  )];
}

async function replyEphemeral(interaction: ModalSubmitInteraction | ButtonInteraction, embed: EmbedBuilder, extra?: object): Promise<void> {
  const i = interaction as any;
  try {
    if (i.replied || i.deferred) await i.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral, ...extra }).catch((): null => null);
    else await i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, ...extra }).catch((): null => null);
  } catch (err) {
    techLog("ERROR", "applications.reply_failed", `${i.customId ?? "?"}: ${String(err).slice(0, 200)}`);
  }
}

export async function handleApplyModal(client: ExtendedClient, interaction: ModalSubmitInteraction): Promise<boolean> {
  if (!interaction.customId.startsWith("applymodal:")) return false;
  const guild = interaction.guild;
  if (!guild) return false;

  await interaction.deferReply({ ephemeral: true }).catch((): null => null);

  const appId = `APP-${Date.now().toString(36).toUpperCase()}`;
  const fields = {
    age: interaction.fields.getTextInputValue("age")?.trim() ?? "",
    availability: interaction.fields.getTextInputValue("availability")?.trim() ?? "",
    experience: interaction.fields.getTextInputValue("experience")?.trim() ?? "",
    reason: interaction.fields.getTextInputValue("reason")?.trim() ?? "",
    extra: interaction.fields.getTextInputValue("extra")?.trim() ?? "",
  };

  const channel = await applicationsChannel(guild);
  if (!channel) {
    techLog("WARNING", "applications.no_channel", `No staff-applications channel in guild ${guild.id}`, { guildId: guild.id });
    await replyEphemeral(interaction, createErrorEmbed("Not Available", "Staff applications are not set up on this server yet."));
    return true;
  }

  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) {
    techLog("WARNING", "applications.no_perms", `Missing SendMessages/EmbedLinks in applications channel (guild ${guild.id})`);
    await replyEphemeral(interaction, createErrorEmbed("Not Available", "The applications channel is not configured correctly."));
    return true;
  }

  const app: ApplicationData = {
    appId, userId: interaction.user.id, username: interaction.user.username,
    guildId: guild.id, channelId: channel.id, messageId: "",
    status: "pending", fields, createdAt: Date.now(),
  };

  const msg = await channel.send({ embeds: [applicationEmbed(app)], components: applicationComponents(appId, "pending") });
  app.messageId = msg.id;
  await setKV(kvKey(guild.id, appId), app).catch((): null => null);

  techLog("INFO", "applications.submitted", `Staff application ${appId} by ${interaction.user.id}`, { guildId: guild.id, channel: channel.id });
  await replyEphemeral(interaction, createSuccessEmbed("Application Submitted", `Your staff application **${appId}** was sent to the staff team. Good luck!`));
  return true;
}

// ---------------------------------------------------------------------------
// Button handler — apply:accept:{appId} / apply:reject:{appId}
// ---------------------------------------------------------------------------

export async function handleApplyButton(client: ExtendedClient, interaction: ButtonInteraction): Promise<boolean> {
  const id = interaction.customId;
  if (!id.startsWith("apply:")) return false;
  const guild = interaction.guild;
  if (!guild) return false;

  // Panel button opens the modal — showModal must be the first response.
  if (id === "apply:open") {
    await interaction.showModal(buildApplyModal());
    return true;
  }

  await interaction.deferReply({ ephemeral: true }).catch((): null => null);

  const [, action, appId] = id.split(":");
  if ((action !== "accept" && action !== "reject") || !appId) return true;

  const staffAccess = await hasStaffAccess(guild, interaction.member as any, interaction.user.id, client).catch((): boolean => false);
  if (!staffAccess && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) && interaction.user.id !== (client as any).owners?.[0]) {
    techLog("WARNING", "applications.denied", `Unauthorized application review by ${interaction.user.id}`, { guildId: guild.id, customId: id });
    await replyEphemeral(interaction, createErrorEmbed("No Permission", "Only staff can review applications."));
    return true;
  }

  const app = await getKV<ApplicationData>(kvKey(guild.id, appId));
  if (!app) {
    await replyEphemeral(interaction, createErrorEmbed("Not Found", "This application no longer exists."));
    return true;
  }
  if (app.status !== "pending") {
    await replyEphemeral(interaction, createErrorEmbed("Already Reviewed", `This application was already ${app.status}.`));
    return true;
  }

  const status = action === "accept" ? "accepted" : "rejected";
  const updated: ApplicationData = { ...app, status };
  await setKV(kvKey(guild.id, appId), updated).catch((): null => null);

  // Update the applications-channel message (remove buttons, show status).
  try {
    const channel = guild.channels.cache.get(app.channelId);
    if (channel?.isTextBased()) {
      const msg = await (channel as any).messages.fetch(app.messageId).catch((): null => null);
      if (msg) {
        await msg.edit({ embeds: [applicationEmbed(updated)], components: [] }).catch((): null => null);
      }
    }
  } catch { /* best effort */ }

  // Notify the applicant via DM.
  const applicant = await client.users.fetch(app.userId).catch((): null => null);
  if (applicant) {
    await applicant.send({
      embeds: [createEmbed({
        color: status === "accepted" ? HARDYX_COLORS.success : HARDYX_COLORS.error,
        title: `Staff Application ${app.appId} — ${status === "accepted" ? "Accepted" : "Rejected"}`,
        description: status === "accepted"
          ? "Congratulations! Your staff application was accepted. A staff member will reach out to you."
          : "Thank you for applying. Unfortunately your application was not accepted this time.",
      })],
    }).catch((err) => {
      techLog("WARNING", "applications.dm_failed", `Could not DM applicant ${app.userId}: ${String(err).slice(0, 150)}`, { guildId: guild.id });
    });
  }

  techLog("INFO", "applications.reviewed", `Application ${appId} → ${status} by ${interaction.user.id}`, { guildId: guild.id });
  await replyEphemeral(interaction, createSuccessEmbed("Done", `Application **${appId}** marked as **${status}**.`));
  return true;
}
