import { GuildMember, Message, PermissionFlagsBits } from "discord.js";
import { getGuildConfig } from "./data";
import { sendLog } from "./logging";
import { createWarningEmbed } from "../utils/embeds";
import { applyWarnThresholds, recordModAction } from "./moderation";
import { isBotOwner } from "../guards/owner";

// ---------------------------------------------------------------------------
// Anti-spam / repeated-message tracking (in-memory, per guild+user)
// ---------------------------------------------------------------------------

interface SpamState {
  timestamps: number[];
  lastContent: string;
  repeatCount: number;
}

const spamTracker = new Map<string, SpamState>(); // key: `${guildId}:${userId}`
const SPAM_TRACKER_TTL = 5 * 60 * 1000;

function spamKey(guildId: string, userId: string) {
  return `${guildId}:${userId}`;
}

function getSpamState(key: string): SpamState {
  let s = spamTracker.get(key);
  if (!s) {
    s = { timestamps: [], lastContent: "", repeatCount: 0 };
    spamTracker.set(key, s);
  }
  return s;
}

// Anti-raid join tracking
const joinTracker = new Map<string, number[]>(); // guildId -> join timestamps
const raidLocks = new Map<string, NodeJS.Timeout>();

export async function trackJoin(guildId: string): Promise<{ raidDetected: boolean; count: number }> {
  const now = Date.now();
  const joins = (joinTracker.get(guildId) ?? []).filter((t) => now - t < 120_000);
  joins.push(now);
  joinTracker.set(guildId, joins);
  const config = await getGuildConfig(guildId);
  const raid = config.security?.antiRaid;
  if (!raid?.enabled) return { raidDetected: false, count: joins.length };
  const recent = joins.filter((t) => now - t <= raid.timeframeSec * 1000);
  if (recent.length >= raid.joinThreshold) return { raidDetected: true, count: recent.length };
  return { raidDetected: false, count: recent.length };
}

export async function handleRaid(guild: import("discord.js").Guild, count: number): Promise<void> {
  const config = await getGuildConfig(guild.id);
  const raid = config.security?.antiRaid;
  if (!raid?.enabled) return;

  const { createWarningEmbed } = await import("../utils/embeds");
  await sendLog(
    guild,
    "security",
    createWarningEmbed(
      "Raid Detected",
      `Unusual join activity detected: **${count}** joins within ${raid.timeframeSec}s (threshold: ${raid.joinThreshold}).`,
    ),
  );

  if (raid.action === "lockdown" && raid.lockdown) {
    // Never grant a permission that was absent before the first lockdown.
    if (!raidLocks.has(guild.id) && !guild.roles.everyone.permissions.has(PermissionFlagsBits.SendMessages, false)) return;
    try {
      await guild.roles.everyone.edit({
        permissions: guild.roles.everyone.permissions.remove(PermissionFlagsBits.SendMessages),
        reason: "HARDYX anti-raid lockdown",
      });
      // Auto-release lockdown after 10 minutes
      const existing = raidLocks.get(guild.id);
      if (existing) clearTimeout(existing);
      raidLocks.set(
        guild.id,
        setTimeout(async () => {
          try {
            await guild.roles.everyone.edit({
              permissions: guild.roles.everyone.permissions.add(PermissionFlagsBits.SendMessages),
              reason: "HARDYX anti-raid lockdown expired",
            });
            await sendLog(guild, "security", createWarningEmbed("Lockdown Lifted", "Anti-raid lockdown has been automatically lifted."));
          } catch { /* ignore */ }
          raidLocks.delete(guild.id);
        }, 10 * 60 * 1000),
      );
      await sendLog(guild, "security", createWarningEmbed("Server Locked Down", "@everyone SendMessages permission has been disabled for 10 minutes."));
    } catch {
      await sendLog(guild, "security", createWarningEmbed("Lockdown Failed", "HARDYX could not enable lockdown — check bot permissions."));
    }
  }
}

// ---------------------------------------------------------------------------
// Message automod
// ---------------------------------------------------------------------------

function exemptByRoleOrChannel(member: GuildMember | null, channelId: string, exemptRoles: string[] = [], exemptChannels: string[] = []): boolean {
  if (exemptChannels.includes(channelId)) return true;
  if (member && exemptRoles.some((r) => member.roles.cache.has(r))) return true;
  return false;
}

function isLinkAllowed(url: string, allowedDomains: string[]): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return allowedDomains.some((d) => {
      const domain = d.toLowerCase().replace(/^www\./, "");
      return host === domain || host.endsWith(`.${domain}`);
    });
  } catch {
    return false;
  }
}

const URL_REGEX = /(https?:\/\/[^\s]+|(?:www\.|[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)/gi;
const INVITE_REGEX = /(?:discord\.gg|discord\.com\/invite|discordapp\.com\/invite)\/([a-zA-Z0-9-]+)/i;

export interface AutomodResult {
  deleted?: boolean;
  timedOut?: boolean;
  warned?: boolean;
  reason?: string;
}

/**
 * Run all enabled automod checks against a message.
 * Returns the action taken, or null if the message is clean.
 */
export async function runAutomod(message: Message): Promise<AutomodResult | null> {
  if (!message.guild || message.author.bot) return null;
  const guild = message.guild;
  const config = await getGuildConfig(guild.id);
  const sec = config.security;
  if (sec?.masterEnabled === false) return null;

  const member = message.member ?? (await guild.members.fetch(message.author.id).catch((): null => null));
  if (member && isBotOwner(member.id)) return null;
  if (member?.permissions.has("ManageMessages") || member?.permissions.has("Administrator")) return null;

  const channelId = message.channelId;
  const content = message.content ?? "";

  // --- Anti-webhook-spam: flag/delete messages sent via webhooks when enabled ---
  if (sec?.antiWebhook?.enabled && message.webhookId) {
    await message.delete().catch((): null => null);
    await sendLog(guild, "security", createWarningEmbed("Anti-Webhook", `Deleted webhook message from webhook ${message.webhookId} in <#${channelId}>`));
    return { deleted: true, reason: "Webhook message blocked" };
  }

  // --- Anti-link ---
  const antiLink = sec?.antiLink;
  if (antiLink?.enabled && !exemptByRoleOrChannel(member, channelId, antiLink.exemptRoles, antiLink.exemptChannels)) {
    const urls = content.match(URL_REGEX) ?? [];
    for (const raw of urls) {
      const url = raw.startsWith("http") ? raw : `https://${raw}`;
      if (INVITE_REGEX.test(url)) {
        if (antiLink.blockInvites) {
          await message.delete().catch((): null => null);
          await sendLog(guild, "security", createWarningEmbed("Anti-Link", `Deleted Discord invite from ${message.author.tag} in <#${channelId}>`));
          return { deleted: true, reason: "Discord invite blocked" };
        }
      } else if (!isLinkAllowed(url, antiLink.allowedDomains)) {
        await message.delete().catch((): null => null);
        await sendLog(guild, "security", createWarningEmbed("Anti-Link", `Deleted link from ${message.author.tag} in <#${channelId}>: ${raw.slice(0, 100)}`));
        return { deleted: true, reason: "Link blocked" };
      }
    }
  }

  // --- Anti-mass-mention ---
  const mentions = sec?.antiMassMention;
  if (mentions?.enabled && message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 1 : 0) > mentions.maxMentions) {
    await message.delete().catch((): null => null);
    await sendLog(guild, "security", createWarningEmbed("Anti-Mass-Mention", `Deleted mass mention from ${message.author.tag} in <#${channelId}>`));
    return { deleted: true, reason: "Mass mention blocked" };
  }

  // --- Anti-caps ---
  const caps = sec?.antiCaps;
  const letters = content.replace(/[^a-zA-Z]/g, "");
  if (caps?.enabled && letters.length >= caps.minLength) {
    const upper = letters.replace(/[^A-Z]/g, "").length;
    const percent = (upper / letters.length) * 100;
    if (percent >= caps.maxPercent) {
      await message.delete().catch((): null => null);
      await sendLog(guild, "security", createWarningEmbed("Anti-Caps", `Deleted caps spam from ${message.author.tag} in <#${channelId}> (${Math.round(percent)}% caps)`));
      return { deleted: true, reason: "Caps spam blocked" };
    }
  }

  // --- Anti-repeat ---
  const repeat = sec?.antiRepeat;
  const spam = sec?.antiSpam;
  const key = spamKey(guild.id, message.author.id);
  const state = getSpamState(key);
  const now = Date.now();

  // Cleanup stale trackers occasionally
  if (spamTracker.size > 10000) {
    for (const [k, v] of spamTracker) {
      if (now - (v.timestamps[v.timestamps.length - 1] ?? 0) > SPAM_TRACKER_TTL) spamTracker.delete(k);
    }
  }

  if (content && content === state.lastContent && content.length > 0) {
    state.repeatCount += 1;
  } else {
    state.repeatCount = 0;
    state.lastContent = content;
  }

  if (repeat?.enabled && state.repeatCount >= 3 && content.length > 0) {
    await message.delete().catch((): null => null);
    await sendLog(guild, "security", createWarningEmbed("Anti-Repeat", `Deleted repeated message from ${message.author.tag} in <#${channelId}>`));
    return { deleted: true, reason: "Repeated message blocked" };
  }

  // --- Anti-spam (message frequency) ---
  if (spam?.enabled && !exemptByRoleOrChannel(member, channelId)) {
    state.timestamps = state.timestamps.filter((t) => now - t <= spam.intervalSec * 1000);
    state.timestamps.push(now);
    if (state.timestamps.length >= spam.maxMessages) {
      const reason = `Spam detected: ${spam.maxMessages} messages in ${spam.intervalSec}s`;
      if (spam.action === "delete" || spam.action === "timeout" || spam.action === "warn") {
        await message.delete().catch((): null => null);
      }
      let timedOut = false;
      if (spam.action === "timeout" && member?.moderatable) {
        await member.timeout(spam.timeoutMinutes * 60_000, reason).catch((): null => null);
        timedOut = true;
      }
      if (member) {
        await recordModAction({
          guild,
          moderator: guild.client.user!,
          target: member.user,
          action: timedOut ? "timeout" : "warn",
          reason,
          durationMs: timedOut ? spam.timeoutMinutes * 60_000 : undefined,
          extraFields: [{ name: "Automatic", value: "Anti-spam", inline: true }],
        });
        if (!timedOut) await applyWarnThresholds(guild, member.id, member.user.tag);
      }
      await sendLog(guild, "security", createWarningEmbed("Anti-Spam", `${message.author.tag} triggered anti-spam in <#${channelId}> — action: ${spam.action}`));
      return { deleted: true, timedOut, warned: !timedOut, reason };
    }
  }

  return null;
}

/** Exported for tests / future webhook auditing. */
export const _internals = { spamTracker, joinTracker, INVITE_REGEX, URL_REGEX };
