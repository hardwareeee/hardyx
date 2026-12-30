import { GuildMember, Message, PermissionFlagsBits, TextBasedChannel } from "discord.js";

const DURATION_UNITS: Record<string, number> = {
  s: 1,
  sec: 1,
  second: 1,
  seconds: 1,
  m: 60,
  min: 60,
  minute: 60,
  minutes: 60,
  h: 3600,
  hr: 3600,
  hour: 3600,
  hours: 3600,
  d: 86400,
  day: 86400,
  days: 86400,
  w: 604800,
  week: 604800,
  weeks: 604800,
};

/** Parse durations like "10m", "2h", "1d" into milliseconds. Returns null on failure. */
export function parseDuration(input: string): number | null {
  const match = input.trim().toLowerCase().match(/^(\d+)\s*([a-z]+)$/);
  if (!match) return null;
  const amount = parseInt(match[1], 10);
  const unit = DURATION_UNITS[match[2]];
  if (!unit || amount <= 0) return null;
  const ms = amount * unit * 1000;
  return ms > 0 ? ms : null;
}

/** Format milliseconds into a human readable string. */
export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}

export function isTextChannel(channel: unknown): channel is TextBasedChannel & { isTextBased(): true } {
  return !!channel && typeof channel === "object" && "isTextBased" in channel && (channel as { isTextBased(): boolean }).isTextBased();
}

export interface ModerationCheckResult {
  ok: boolean;
  error?: string;
}

/**
 * Verify that `moderator` can moderate `target` in `guild`.
 * Checks self-moderation, role hierarchy, owner protection and bot permissions.
 */
export async function canModerate(
  moderator: GuildMember,
  target: GuildMember | null,
  permission: bigint,
  botMember: GuildMember | null,
  ownerId?: string,
): Promise<ModerationCheckResult> {
  if (!target) return { ok: false, error: "That member is not in this server." };
  if (target.id === moderator.id) return { ok: false, error: "You cannot moderate yourself." };
  if (ownerId && target.id === ownerId) return { ok: false, error: "The server owner cannot be moderated." };
  if (moderator.id === target.id) return { ok: false, error: "You cannot moderate yourself." };
  if (!moderator.permissions.has(permission)) return { ok: false, error: "You do not have permission to perform this action." };
  if (target.id === moderator.guild.ownerId) return { ok: false, error: "The server owner cannot be moderated." };
  if (moderator.roles.highest.comparePositionTo(target.roles.highest) <= 0)
    return { ok: false, error: "You cannot moderate a member with an equal or higher role." };
  if (botMember) {
    if (!botMember.permissions.has(permission)) return { ok: false, error: "HARDYX does not have permission to perform this action." };
    if (botMember.roles.highest.comparePositionTo(target.roles.highest) <= 0)
      return { ok: false, error: "HARDYX's highest role is not above the target's highest role." };
  }
  return { ok: true };
}

export function hasPermission(member: GuildMember | null, permission: bigint): boolean {
  return !!member && member.permissions.has(permission);
}

export { PermissionFlagsBits };
export type { Message };
