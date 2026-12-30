import { EmbedBuilder, User } from "discord.js";

export const HARDYX_COLORS = {
  success: 0x57f287,
  error: 0xed4245,
  warning: 0xfee75c,
  info: 0x5865f2,
  moderation: 0x992d22,
  general: 0x1b2a4a,
  log: 0x3498db,
} as const;

const MAX_DESC = 4096;
const MAX_FIELD = 1024;
const MAX_TITLE = 256;

export function truncate(text: string, max: number): string {
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function sanitizeContent(text: string): string {
  return truncate(String(text ?? ""), MAX_DESC)
    .replace(/@(everyone|here)/g, "@\u200b$1")
    .replace(/`{3,}/g, "```");
}

function base(color: number, title?: string): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(color).setTimestamp();
  if (title) embed.setTitle(truncate(title, MAX_TITLE));
  embed.setFooter({ text: "HARDYX" });
  return embed;
}

export function createSuccessEmbed(title?: string, description?: string): EmbedBuilder {
  const e = base(HARDYX_COLORS.success, title ?? "Success");
  if (description) e.setDescription(sanitizeContent(description));
  return e;
}

export function createErrorEmbed(title?: string, description?: string): EmbedBuilder {
  const e = base(HARDYX_COLORS.error, title ?? "Error");
  if (description) e.setDescription(sanitizeContent(description));
  return e;
}

export function createWarningEmbed(title?: string, description?: string): EmbedBuilder {
  const e = base(HARDYX_COLORS.warning, title ?? "Warning");
  if (description) e.setDescription(sanitizeContent(description));
  return e;
}

export function createInfoEmbed(title?: string, description?: string): EmbedBuilder {
  const e = base(HARDYX_COLORS.info, title ?? "Information");
  if (description) e.setDescription(sanitizeContent(description));
  return e;
}

export function createModerationEmbed(title?: string, description?: string): EmbedBuilder {
  const e = base(HARDYX_COLORS.moderation, title ?? "Moderation");
  if (description) e.setDescription(sanitizeContent(description));
  return e;
}

export function createLogEmbed(title?: string, description?: string): EmbedBuilder {
  const e = base(HARDYX_COLORS.log, title ?? "HARDYX Logs");
  if (description) e.setDescription(sanitizeContent(description));
  return e;
}

export function createEmbed(options: {
  color?: number;
  title?: string;
  description?: string;
  fields?: { name: string; value: string; inline?: boolean }[];
  thumbnail?: string;
  image?: string;
  author?: { name: string; iconURL?: string };
  footer?: string;
  timestamp?: boolean;
}): EmbedBuilder {
  const e = base(options.color ?? HARDYX_COLORS.general, options.title);
  if (options.description) e.setDescription(sanitizeContent(options.description));
  for (const f of options.fields ?? []) {
    e.addFields({ name: truncate(f.name, 256), value: truncate(sanitizeContent(f.value), MAX_FIELD) || "-", inline: f.inline ?? false });
  }
  if (options.thumbnail) e.setThumbnail(options.thumbnail);
  if (options.image) e.setImage(options.image);
  if (options.author) e.setAuthor(options.author);
  if (options.footer) e.setFooter({ text: truncate(options.footer, 2048) });
  if (options.timestamp === false) e.setTimestamp(null as unknown as Date);
  return e;
}

export function embedWithUser(embed: EmbedBuilder, user: User): EmbedBuilder {
  embed.setThumbnail(user.displayAvatarURL({ size: 128 }));
  return embed;
}
