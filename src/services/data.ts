import type { ReviewStatus } from "../models/review";
import type { BugReportStatus } from "../models/bugReport";
import mongoose from "mongoose";
import GuildConfigModel, { GuildConfigData } from "../models/guildConfig";
import ModCase from "../models/modCase";
import XpEntry from "../models/xpEntry";
import Ticket from "../models/ticket";
import Giveaway from "../models/giveaway";
import Poll from "../models/poll";
import Suggestion from "../models/suggestion";
import BotKV from "../models/botKV";
import Announcement from "../models/announcement";
import AuditEvent from "../models/auditEvent";
import CommandStat from "../models/commandStat";
import BugReportModel from "../models/bugReport";
import ReviewModel from "../models/review";

export type {
  GuildConfigData,
  LogEventType,
  SecurityConfig,
  WarnAction,
  LevelConfig,
  ReactionRoleEntry,
  ButtonRoleEntry,
  ScheduleEntry,
} from "../models/guildConfig";

/**
 * HARDYX data layer.
 *
 * When MONGODB_TOKEN is configured and mongoose is connected, all data is
 * persisted in MongoDB. Otherwise an in-memory store is used so every feature
 * still works on hosts without a database (data resets on restart).
 */

export function dbReady(): boolean {
  return mongoose.connection.readyState === 1;
}

/**
 * Decides whether the volatile in-memory store may be used.
 * - No MONGODB_TOKEN configured  → memory store (documented standalone mode).
 * - MONGODB_TOKEN configured but not connected → throw, so callers surface an
 *   error instead of silently persisting settings that vanish on restart.
 */
export function useMemory(): boolean {
  if (!process.env.MONGODB_TOKEN) return true;
  if (!dbReady()) {
    throw new Error("MongoDB is configured but not connected — refusing to use volatile memory storage.");
  }
  return false;
}

/**
 * Races a MongoDB operation against a timeout so a half-open connection
 * can't leave Discord interactions hanging on "thinking…" forever.
 */
const DB_TIMEOUT_MS = 8_000;
function timeoutReject(): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(() => reject(new Error("Database operation timed out")), DB_TIMEOUT_MS),
  );
}
function withDbTimeout<T>(p: PromiseLike<T>): Promise<T> {
  return Promise.race([Promise.resolve(p), timeoutReject()]);
}

// ---------------------------------------------------------------------------
// Global MongoDB timeout — patches every query, aggregate and document save
// so NO mongoose call can hang a Discord interaction, even on a half-open
// connection where readyState still reports "connected".
// ---------------------------------------------------------------------------

const origQueryExec = mongoose.Query.prototype.exec;
mongoose.Query.prototype.exec = function (this: any, ...args: any[]) {
  return Promise.race([origQueryExec.apply(this, args), timeoutReject()]) as any;
};

const origAggregate = mongoose.Model.aggregate;
mongoose.Model.aggregate = function (this: any, ...args: any[]) {
  return Promise.race([origAggregate.apply(this, args) as any, timeoutReject()]) as any;
};

const origSave = mongoose.Document.prototype.save;
mongoose.Document.prototype.save = function (this: any, ...args: any[]) {
  return Promise.race([origSave.apply(this, args), timeoutReject()]) as any;
};

// ---------------------------------------------------------------------------
// In-memory fallback store
// ---------------------------------------------------------------------------

const memory = new Map<string, any[]>();

function memAll<T>(key: string): T[] {
  if (!memory.has(key)) memory.set(key, []);
  return memory.get(key) as T[];
}

function memPush<T>(key: string, item: T): T {
  const arr = memAll<T>(key);
  arr.push(item);
  return item;
}

// ---------------------------------------------------------------------------
// Guild configuration
// ---------------------------------------------------------------------------

export function defaultGuildConfig(): Required<Pick<GuildConfigData, "logs" | "welcome" | "goodbye" | "autorole" | "verification" | "tickets" | "community" | "security" | "levels" | "reactionRoles" | "buttonRoles" | "schedules" | "warnActions">> & GuildConfigData {
  return {
    logs: {},
    welcome: { enabled: false, message: "Welcome {user} to **{server}**! You are member #{memberCount}." },
    goodbye: { enabled: false, message: "{user} has left **{server}**. We now have {memberCount} members." },
    autorole: { enabled: false, roleIds: [] },
    verification: { enabled: false, message: "Click the button below to verify and gain access to the server.", verifiedRoleId: undefined, unverifiedRoleId: undefined },
    tickets: { enabled: false, supportRoleIds: [], categoryId: undefined, transcriptChannelId: undefined },
    community: { suggestionChannelId: undefined },
    security: {
      masterEnabled: true,
      antiRaid: { enabled: false, joinThreshold: 5, timeframeSec: 10, action: "lockdown", lockdown: true },
      antiLink: { enabled: false, blockInvites: true, allowedDomains: [], exemptRoles: [], exemptChannels: [] },
      antiSpam: { enabled: false, maxMessages: 5, intervalSec: 5, action: "timeout", timeoutMinutes: 5 },
      antiMassMention: { enabled: false, maxMentions: 5 },
      antiCaps: { enabled: false, maxPercent: 70, minLength: 10 },
      antiRepeat: { enabled: false },
      antiWebhook: { enabled: false },
    },
    warnActions: [],
    levels: {
      enabled: true,
      minXp: 15,
      maxXp: 25,
      cooldownSec: 60,
      excludedChannels: [],
      excludedRoles: [],
      levelUpChannelId: undefined,
      xpMultiplier: 1,
    },
    reactionRoles: [],
    buttonRoles: [],
    schedules: [],
    caseCounter: 0,
    modLogChannelId: undefined,
  };
}

export async function getGuildConfig(guildId: string): Promise<GuildConfigData> {
  const defaults = defaultGuildConfig();
  if (useMemory()) {
    const found = memAll<any>("guildConfig").find((d) => d.guildId === guildId);
    return { ...defaults, ...(found?.data ?? {}) };
  }
  const doc = await withDbTimeout(GuildConfigModel.findOne({ guildId }).lean());
  return { ...defaults, ...((doc?.data as GuildConfigData) ?? {}) };
}

export async function saveGuildConfig(guildId: string, data: GuildConfigData): Promise<void> {
  if (useMemory()) {
    const arr = memAll<any>("guildConfig");
    const existing = arr.find((d) => d.guildId === guildId);
    if (existing) existing.data = { ...data, caseCounter: existing.data.caseCounter ?? 0 };
    else memPush("guildConfig", { guildId, data });
    return;
  }
  // Settings snapshots must never roll back an independently allocated case ID.
  const fields: Record<string, unknown> = { updatedAt: new Date() };
  for (const [key, value] of Object.entries(data)) {
    if (key !== "caseCounter") fields[`data.${key}`] = value;
  }
  await withDbTimeout(GuildConfigModel.updateOne({ guildId }, { $set: fields },
    { upsert: true, setDefaultsOnInsert: false }));
}

export async function updateGuildConfig(guildId: string, updater: (data: GuildConfigData) => void): Promise<GuildConfigData> {
  const data = await getGuildConfig(guildId);
  updater(data);
  await saveGuildConfig(guildId, data);
  return data;
}

// ---------------------------------------------------------------------------
// Moderation cases / warnings
// ---------------------------------------------------------------------------

export interface ModCaseData {
  guildId: string;
  caseId: number;
  userId: string;
  moderatorId: string;
  action: string;
  reason: string;
  cleared: boolean;
  createdAt: number;
}

export async function nextCaseId(guildId: string): Promise<number> {
  if (useMemory()) {
    const row = memAll<{ guildId: string; data: GuildConfigData }>("guildConfig").find(x => x.guildId === guildId)
      ?? memPush("guildConfig", { guildId, data: defaultGuildConfig() });
    return row.data.caseCounter = (row.data.caseCounter ?? 0) + 1;
  }
  const doc = await withDbTimeout(GuildConfigModel.findOneAndUpdate({ guildId },
    { $inc: { "data.caseCounter": 1 } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: false }).lean());
  if (!doc?.data?.caseCounter) throw new Error("Missing case counter");
  return doc.data.caseCounter;
}

export async function createCase(entry: Omit<ModCaseData, "caseId" | "createdAt" | "cleared"> & { cleared?: boolean }): Promise<ModCaseData> {
  const caseId = await nextCaseId(entry.guildId);
  const data: ModCaseData = { ...entry, caseId, cleared: entry.cleared ?? false, createdAt: Date.now() };
  if (useMemory()) {
    memPush("modCase", data);
    return data;
  }
  await ModCase.create({ ...data, createdAt: new Date(data.createdAt) });
  return data;
}

export async function getCases(guildId: string, userId?: string, limit = 50): Promise<ModCaseData[]> {
  if (useMemory()) {
    return memAll<ModCaseData>("modCase")
      .filter((c) => c.guildId === guildId && (!userId || c.userId === userId))
      .sort((a, b) => b.caseId - a.caseId)
      .slice(0, limit);
  }
  const docs = await ModCase.find({ guildId, ...(userId ? { userId } : {}) }).sort({ caseId: -1 }).limit(limit).lean();
  return docs.map((d) => ({ ...d, createdAt: new Date(d.createdAt).getTime() }) as unknown as ModCaseData);
}

export async function countActiveWarnings(guildId: string, userId: string): Promise<number> {
  const cases = await getCases(guildId, userId, 500);
  return cases.filter((c) => c.action === "warn" && !c.cleared).length;
}

export async function clearWarning(guildId: string, userId: string): Promise<ModCaseData | null> {
  const cases = await getCases(guildId, userId, 500);
  const target = cases.find((c) => c.action === "warn" && !c.cleared);
  if (!target) return null;
  if (useMemory()) {
    const stored = memAll<ModCaseData>("modCase").find((c) => c.guildId === guildId && c.caseId === target.caseId);
    if (stored) stored.cleared = true;
    return { ...target, cleared: true };
  }
  await ModCase.updateOne({ guildId, caseId: target.caseId }, { cleared: true });
  return { ...target, cleared: true };
}

// ---------------------------------------------------------------------------
// XP / levels
// ---------------------------------------------------------------------------

export interface XpData {
  guildId: string;
  userId: string;
  xp: number;
  level: number;
  messages: number;
  lastMessageAt: number;
}

export function xpForLevel(level: number): number {
  return 5 * level * level + 50 * level + 100;
}

export function levelForXp(xp: number): number {
  let level = 0;
  while (xpForLevel(level + 1) <= xp) level++;
  return level;
}

export async function getXp(guildId: string, userId: string): Promise<XpData> {
  const empty: XpData = { guildId, userId, xp: 0, level: 1, messages: 0, lastMessageAt: 0 };
  if (useMemory()) {
    return memAll<XpData>("xp").find((x) => x.guildId === guildId && x.userId === userId) ?? empty;
  }
  const doc = await XpEntry.findOne({ guildId, userId }).lean();
  return doc ? ({ ...doc } as XpData) : empty;
}

export async function addXp(guildId: string, userId: string, amount: number): Promise<{ entry: XpData; leveledUp: boolean; newLevel: number }> {
  const entry = await getXp(guildId, userId);
  const oldLevel = entry.level || 1;
  entry.xp += amount;
  entry.messages += 1;
  entry.lastMessageAt = Date.now();
  entry.level = Math.max(1, levelForXp(entry.xp));
  if (useMemory()) {
    const arr = memAll<XpData>("xp");
    const existing = arr.find((x) => x.guildId === guildId && x.userId === userId);
    if (existing) Object.assign(existing, entry);
    else memPush("xp", entry);
  } else {
    await XpEntry.findOneAndUpdate({ guildId, userId }, entry, { upsert: true });
  }
  return { entry, leveledUp: entry.level > oldLevel, newLevel: entry.level };
}

export async function getLeaderboard(guildId: string, limit = 10): Promise<XpData[]> {
  if (useMemory()) {
    return memAll<XpData>("xp")
      .filter((x) => x.guildId === guildId)
      .sort((a, b) => b.xp - a.xp)
      .slice(0, limit);
  }
  const docs = await XpEntry.find({ guildId }).sort({ xp: -1 }).limit(limit).lean();
  return docs as unknown as XpData[];
}

export async function getAllXp(guildId: string): Promise<XpData[]> {
  if (useMemory()) return memAll<XpData>("xp").filter((x) => x.guildId === guildId);
  return (await XpEntry.find({ guildId }).lean()) as unknown as XpData[];
}

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------

export interface TicketData {
  guildId: string;
  channelId: string;
  ownerId: string;
  claimedBy: string;
  closed: boolean;
  openedAt: number;
}

export async function getTicketByChannel(channelId: string): Promise<TicketData | null> {
  if (useMemory()) return memAll<TicketData>("ticket").find((t) => t.channelId === channelId && !t.closed) ?? null;
  const doc = await Ticket.findOne({ channelId, closed: false }).lean();
  return doc ? ({ ...doc, openedAt: new Date(doc.openedAt).getTime() } as unknown as TicketData) : null;
}

export async function getOpenTicket(guildId: string, ownerId: string): Promise<TicketData | null> {
  if (useMemory()) return memAll<TicketData>("ticket").find((t) => t.guildId === guildId && t.ownerId === ownerId && !t.closed) ?? null;
  const doc = await Ticket.findOne({ guildId, ownerId, closed: false }).lean();
  return doc ? ({ ...doc, openedAt: new Date(doc.openedAt).getTime() } as unknown as TicketData) : null;
}

export async function createTicket(data: Omit<TicketData, "openedAt" | "claimedBy" | "closed">): Promise<TicketData> {
  const ticket: TicketData = { ...data, claimedBy: "", closed: false, openedAt: Date.now() };
  if (useMemory()) {
    memPush("ticket", ticket);
    return ticket;
  }
  await Ticket.create({ ...ticket, openedAt: new Date(ticket.openedAt) });
  return ticket;
}

export async function updateTicket(channelId: string, patch: Partial<TicketData>): Promise<void> {
  if (useMemory()) {
    const t = memAll<TicketData>("ticket").find((x) => x.channelId === channelId);
    if (t) Object.assign(t, patch);
    return;
  }
  await Ticket.updateOne({ channelId }, patch);
}

export async function getOpenTickets(guildId: string): Promise<TicketData[]> {
  if (useMemory()) return memAll<TicketData>("ticket").filter((t) => t.guildId === guildId && !t.closed);
  const docs = await Ticket.find({ guildId, closed: false }).lean();
  return docs.map((d) => ({ ...d, openedAt: new Date(d.openedAt).getTime() }) as unknown as TicketData);
}

// ---------------------------------------------------------------------------
// Giveaways
// ---------------------------------------------------------------------------

export interface GiveawayData {
  guildId: string;
  messageId: string;
  channelId: string;
  prize: string;
  winners: number;
  endsAt: number;
  participants: string[];
  ended: boolean;
  hostId: string;
  winnerIds?: string[];
  createdAt: number;
}

export async function createGiveaway(data: Omit<GiveawayData, "createdAt" | "participants" | "ended">): Promise<GiveawayData> {
  const g: GiveawayData = { ...data, participants: [], ended: false, createdAt: Date.now() };
  if (useMemory()) {
    memPush("giveaway", g);
    return g;
  }
  await Giveaway.create({ ...g, createdAt: new Date(g.createdAt) });
  return g;
}

export async function getGiveawayByMessage(messageId: string): Promise<GiveawayData | null> {
  if (useMemory()) return memAll<GiveawayData>("giveaway").find((g) => g.messageId === messageId) ?? null;
  const doc = await Giveaway.findOne({ messageId }).lean();
  return doc ? ({ ...doc, createdAt: new Date(doc.createdAt).getTime() } as unknown as GiveawayData) : null;
}

export async function getGiveaways(guildId: string, includeEnded = false): Promise<GiveawayData[]> {
  if (useMemory()) {
    return memAll<GiveawayData>("giveaway")
      .filter((g) => g.guildId === guildId && (includeEnded || !g.ended))
      .sort((a, b) => b.endsAt - a.endsAt);
  }
  const docs = await Giveaway.find({ guildId, ...(includeEnded ? {} : { ended: false }) }).lean();
  return docs.map((d) => ({ ...d, createdAt: new Date(d.createdAt).getTime() }) as unknown as GiveawayData);
}

export async function updateGiveaway(messageId: string, patch: Partial<GiveawayData>): Promise<void> {
  if (useMemory()) {
    const g = memAll<GiveawayData>("giveaway").find((x) => x.messageId === messageId);
    if (g) Object.assign(g, patch);
    return;
  }
  await Giveaway.updateOne({ messageId }, patch);
}

export async function getActiveGiveaways(): Promise<GiveawayData[]> {
  if (useMemory()) return memAll<GiveawayData>("giveaway").filter((g) => !g.ended);
  const docs = await Giveaway.find({ ended: false }).lean();
  return docs.map((d) => ({ ...d, createdAt: new Date(d.createdAt).getTime() }) as unknown as GiveawayData);
}

// ---------------------------------------------------------------------------
// Polls
// ---------------------------------------------------------------------------

export interface PollData {
  guildId: string;
  messageId: string;
  channelId: string;
  question: string;
  options: string[];
  votes: Record<string, string[]>;
  endsAt: number;
  ended: boolean;
  authorId: string;
  createdAt: number;
}

export async function createPoll(data: Omit<PollData, "createdAt" | "votes" | "ended">): Promise<PollData> {
  const p: PollData = { ...data, votes: {}, ended: false, createdAt: Date.now() };
  if (useMemory()) {
    memPush("poll", p);
    return p;
  }
  await Poll.create({ ...p, createdAt: new Date(p.createdAt) });
  return p;
}

export async function getPollByMessage(messageId: string): Promise<PollData | null> {
  if (useMemory()) return memAll<PollData>("poll").find((p) => p.messageId === messageId) ?? null;
  const doc = await Poll.findOne({ messageId }).lean();
  return doc ? ({ ...doc, createdAt: new Date(doc.createdAt).getTime() } as unknown as PollData) : null;
}

export async function updatePoll(messageId: string, patch: Partial<PollData>): Promise<void> {
  if (useMemory()) {
    const p = memAll<PollData>("poll").find((x) => x.messageId === messageId);
    if (p) Object.assign(p, patch);
    return;
  }
  await Poll.updateOne({ messageId }, patch);
}

export async function getEndedPolls(): Promise<PollData[]> {
  if (useMemory()) return memAll<PollData>("poll").filter((p) => !p.ended && p.endsAt > 0 && p.endsAt <= Date.now());
  const docs = await Poll.find({ ended: false, endsAt: { $gt: 0, $lte: Date.now() } }).lean();
  return docs.map((d) => ({ ...d, createdAt: new Date(d.createdAt).getTime() }) as unknown as PollData);
}

export async function getPolls(guildId: string, includeEnded = false): Promise<PollData[]> {
  if (useMemory()) {
    return memAll<PollData>("poll")
      .filter((p) => p.guildId === guildId && (includeEnded || !p.ended))
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  const docs = await Poll.find({ guildId, ...(includeEnded ? {} : { ended: false }) }).lean();
  return docs.map((d) => ({ ...d, createdAt: new Date(d.createdAt).getTime() }) as unknown as PollData);
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

export interface SuggestionData {
  guildId: string;
  messageId: string;
  channelId: string;
  authorId: string;
  content: string;
  status: string;
  reviewerId: string;
  reviewedAt: number;
  createdAt: number;
}

export async function createSuggestion(data: Omit<SuggestionData, "createdAt" | "status" | "reviewerId" | "reviewedAt">): Promise<SuggestionData> {
  const s: SuggestionData = { ...data, status: "pending", reviewerId: "", reviewedAt: 0, createdAt: Date.now() };
  if (useMemory()) {
    memPush("suggestion", s);
    return s;
  }
  await Suggestion.create({ ...s, createdAt: new Date(s.createdAt) });
  return s;
}

export async function getSuggestionByMessage(messageId: string): Promise<SuggestionData | null> {
  if (useMemory()) return memAll<SuggestionData>("suggestion").find((s) => s.messageId === messageId) ?? null;
  const doc = await Suggestion.findOne({ messageId }).lean();
  return doc ? ({ ...doc, createdAt: new Date(doc.createdAt).getTime() } as unknown as SuggestionData) : null;
}

export async function updateSuggestion(messageId: string, patch: Partial<SuggestionData>): Promise<void> {
  if (useMemory()) {
    const s = memAll<SuggestionData>("suggestion").find((x) => x.messageId === messageId);
    if (s) Object.assign(s, patch);
    return;
  }
  await Suggestion.updateOne({ messageId }, patch);
}

export async function getSuggestions(guildId: string, status?: string): Promise<SuggestionData[]> {
  if (useMemory()) {
    return memAll<SuggestionData>("suggestion")
      .filter((s) => s.guildId === guildId && (!status || s.status === status))
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  const docs = await Suggestion.find({ guildId, ...(status ? { status } : {}) }).lean();
  return docs.map((d) => ({ ...d, createdAt: new Date(d.createdAt).getTime() }) as unknown as SuggestionData);
}

// ---------------------------------------------------------------------------
// Bot-wide key/value (presence config, maintenance mode, etc.)
// ---------------------------------------------------------------------------

export async function getKV<T>(key: string): Promise<T | null> {
  if (useMemory()) {
    return (memAll<any>("kv").find((k) => k.key === key)?.value as T) ?? null;
  }
  const doc = await BotKV.findOne({ key }).lean();
  return (doc?.value as T) ?? null;
}

export async function setKV(key: string, value: unknown): Promise<void> {
  if (useMemory()) {
    const arr = memAll<any>("kv");
    const existing = arr.find((k) => k.key === key);
    if (existing) existing.value = value;
    else memPush("kv", { key, value });
    return;
  }
  await BotKV.findOneAndUpdate({ key }, { key, value }, { upsert: true });
}

// ---------------------------------------------------------------------------
// Announcements (status + changelog metadata — dashboard-ready)
// ---------------------------------------------------------------------------

export interface AnnouncementData {
  guildId: string;
  type: string;
  dedupKey: string;
  title: string;
  state: string;
  channelId: string;
  messageId: string;
  publishedBy: string;
  publishStatus: string;
  error: string;
  publishedAt: number;
}

export async function createAnnouncement(data: Omit<AnnouncementData, "publishedAt">): Promise<AnnouncementData> {
  const a: AnnouncementData = { ...data, publishedAt: Date.now() };
  if (useMemory()) {
    memPush("announcement", a);
    return a;
  }
  await Announcement.create({ ...a, publishedAt: new Date(a.publishedAt) });
  return a;
}

export async function findAnnouncement(guildId: string, type: string, dedupKey: string): Promise<AnnouncementData | null> {
  if (useMemory()) {
    return memAll<AnnouncementData>("announcement").find((a) => a.guildId === guildId && a.type === type && a.dedupKey === dedupKey) ?? null;
  }
  const doc = await Announcement.findOne({ guildId, type, dedupKey }).lean();
  return doc ? ({ ...doc, publishedAt: new Date(doc.publishedAt).getTime() } as unknown as AnnouncementData) : null;
}

export async function getAnnouncements(guildId: string, type?: string, limit = 20): Promise<AnnouncementData[]> {
  if (useMemory()) {
    return memAll<AnnouncementData>("announcement")
      .filter((a) => a.guildId === guildId && (!type || a.type === type))
      .sort((a, b) => b.publishedAt - a.publishedAt)
      .slice(0, limit);
  }
  const docs = await Announcement.find({ guildId, ...(type ? { type } : {}) }).sort({ publishedAt: -1 }).limit(limit).lean();
  return docs.map((d) => ({ ...d, publishedAt: new Date(d.publishedAt).getTime() }) as unknown as AnnouncementData);
}

export async function updateAnnouncement(guildId: string, type: string, dedupKey: string, patch: Partial<AnnouncementData>): Promise<void> {
  if (useMemory()) {
    const a = memAll<AnnouncementData>("announcement").find((x) => x.guildId === guildId && x.type === type && x.dedupKey === dedupKey);
    if (a) Object.assign(a, patch);
    return;
  }
  await Announcement.updateOne({ guildId, type, dedupKey }, patch);
}

// ---------------------------------------------------------------------------
// Owner audit events (private)
// ---------------------------------------------------------------------------

export interface AuditEventData {
  action: string;
  ownerId: string;
  guildId: string;
  details: string;
  success: boolean;
  createdAt: number;
}

export async function recordAuditEvent(data: Omit<AuditEventData, "createdAt">): Promise<void> {
  const entry: AuditEventData = { ...data, createdAt: Date.now() };
  if (useMemory()) {
    memPush("auditEvent", entry);
    return;
  }
  await AuditEvent.create({ ...entry, createdAt: new Date(entry.createdAt) });
  // Retention: keep the newest ~1000 audit events.
  void (async () => {
    const excess = (await AuditEvent.countDocuments()) - 1000;
    if (excess <= 0) return;
    const oldest = await AuditEvent.find().sort({ createdAt: 1 }).limit(excess).select("_id").lean();
    await AuditEvent.deleteMany({ _id: { $in: oldest.map((d) => d._id) } });
  })().catch((): null => null);
}

// ---------------------------------------------------------------------------
// Command usage statistics
// ---------------------------------------------------------------------------

export interface CommandStatData {
  command: string;
  userId: string;
  guildId: string;
  success: boolean;
  durationMs: number;
  createdAt: number;
}

export async function recordCommandStat(data: Omit<CommandStatData, "createdAt">): Promise<void> {
  const entry: CommandStatData = { ...data, createdAt: Date.now() };
  if (useMemory()) {
    memPush("commandStat", entry);
    return;
  }
  await CommandStat.create({ ...entry, createdAt: new Date(entry.createdAt) });
}

export interface CommandStatSummary {
  command: string;
  uses: number;
  successes: number;
  failures: number;
  avgDurationMs: number;
  lastUsedAt: number;
}

export async function getCommandStats(limit = 10): Promise<CommandStatSummary[]> {
  if (useMemory()) {
    const map = new Map<string, CommandStatSummary>();
    for (const s of memAll<CommandStatData>("commandStat")) {
      const cur = map.get(s.command) ?? { command: s.command, uses: 0, successes: 0, failures: 0, avgDurationMs: 0, lastUsedAt: 0 };
      cur.uses++;
      if (s.success) cur.successes++; else cur.failures++;
      cur.avgDurationMs = (cur.avgDurationMs * (cur.uses - 1) + s.durationMs) / cur.uses;
      cur.lastUsedAt = Math.max(cur.lastUsedAt, s.createdAt);
      map.set(s.command, cur);
    }
    return [...map.values()].sort((a, b) => b.uses - a.uses).slice(0, limit);
  }
  const docs = await CommandStat.aggregate<{ _id: string; uses: number; successes: number; failures: number; avgMs: number; last: Date }>([
    { $group: { _id: "$command", uses: { $sum: 1 }, successes: { $sum: { $cond: ["$success", 1, 0] } }, failures: { $sum: { $cond: ["$success", 0, 1] } }, avgMs: { $avg: "$durationMs" }, last: { $max: "$createdAt" } } },
    { $sort: { uses: -1 } },
    { $limit: limit },
  ]);
  return docs.map((d) => ({ command: d._id, uses: d.uses, successes: d.successes, failures: d.failures, avgDurationMs: Math.round(d.avgMs), lastUsedAt: new Date(d.last).getTime() }));
}

/** Retention: drop command stats older than `maxAgeMs` (keeps the collection bounded). */
export async function trimCommandStats(maxAgeMs = 30 * 24 * 60 * 60 * 1000): Promise<void> {
  if (useMemory()) {
    const cutoff = Date.now() - maxAgeMs;
    memory.set("commandStat", memAll<CommandStatData>("commandStat").filter((s) => s.createdAt > cutoff));
    return;
  }
  await CommandStat.deleteMany({ createdAt: { $lt: new Date(Date.now() - maxAgeMs) } });
}

// ---------------------------------------------------------------------------
// Bug reports
// ---------------------------------------------------------------------------

export interface BugReportData {
  reportId: string;
  guildId: string;
  userId: string;
  username: string;
  title: string;
  description: string;
  steps: string;
  expected: string;
  actual: string;
  additional: string;
  status: BugReportStatus;
  staffMessageId: string;
  staffChannelId: string;
  reporterNotified: boolean;
  createdAt: number;
  updatedAt: number;
}

export async function createBugReport(data: Omit<BugReportData, "createdAt" | "updatedAt" | "status" | "staffMessageId" | "staffChannelId" | "reporterNotified"> & Partial<BugReportData>): Promise<BugReportData> {
  const now = Date.now();
  const entry: BugReportData = {
    status: "OPEN", staffMessageId: "", staffChannelId: "", reporterNotified: false,
    createdAt: now, updatedAt: now, ...data,
  } as BugReportData;
  if (useMemory()) {
    memPush("bugReport", entry);
    return entry;
  }
  await withDbTimeout(BugReportModel.create({ ...entry, createdAt: new Date(now), updatedAt: new Date(now) }));
  return entry;
}

export async function getBugReport(reportId: string): Promise<BugReportData | null> {
  if (useMemory()) return memAll<BugReportData>("bugReport").find((b) => b.reportId === reportId) ?? null;
  const doc = await withDbTimeout(BugReportModel.findOne({ reportId }).lean());
  return doc ? ({ ...doc, createdAt: new Date(doc.createdAt).getTime(), updatedAt: new Date(doc.updatedAt).getTime() } as unknown as BugReportData) : null;
}

export async function updateBugReport(reportId: string, patch: Partial<BugReportData>): Promise<void> {
  if (useMemory()) {
    const b = memAll<BugReportData>("bugReport").find((x) => x.reportId === reportId);
    if (b) Object.assign(b, patch, { updatedAt: Date.now() });
    return;
  }
  await withDbTimeout(BugReportModel.updateOne({ reportId }, { ...patch, updatedAt: new Date() }));
}

export async function getBugReports(guildId: string, status?: BugReportStatus, limit = 20): Promise<BugReportData[]> {
  if (useMemory()) {
    return memAll<BugReportData>("bugReport")
      .filter((b) => b.guildId === guildId && (!status || b.status === status))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }
  const docs = await withDbTimeout(BugReportModel.find({ guildId, ...(status ? { status } : {}) }).sort({ createdAt: -1 }).limit(limit).lean());
  return docs.map((d) => ({ ...d, createdAt: new Date(d.createdAt).getTime(), updatedAt: new Date(d.updatedAt).getTime() }) as unknown as BugReportData);
}

// ---------------------------------------------------------------------------
// Reviews — one per user, enforced by a unique index on userId
// ---------------------------------------------------------------------------

export interface ReviewData {
  reviewId: string;
  userId: string;
  guildId: string;
  username: string;
  rating: number;
  text: string;
  status: ReviewStatus; // active | hidden | removed
  messageId: string;
  channelId: string;
  createdAt: number;
  updatedAt: number;
}

export async function getReviewByUser(userId: string): Promise<ReviewData | null> {
  if (useMemory()) return memAll<ReviewData>("review").find((r) => r.userId === userId) ?? null;
  const doc = await withDbTimeout(ReviewModel.findOne({ userId }).lean());
  return doc ? ({ ...doc, createdAt: new Date(doc.createdAt).getTime(), updatedAt: new Date(doc.updatedAt).getTime() } as unknown as ReviewData) : null;
}

export async function getReview(reviewId: string): Promise<ReviewData | null> {
  if (useMemory()) return memAll<ReviewData>("review").find((r) => r.reviewId === reviewId) ?? null;
  const doc = await withDbTimeout(ReviewModel.findOne({ reviewId }).lean());
  return doc ? ({ ...doc, createdAt: new Date(doc.createdAt).getTime(), updatedAt: new Date(doc.updatedAt).getTime() } as unknown as ReviewData) : null;
}

/**
 * Creates a review. Returns { ok:false, reason:"duplicate" } if the user
 * already has one — the unique index makes this safe against races and
 * restarts. Other DB errors propagate.
 */
export async function createReview(data: Omit<ReviewData, "createdAt" | "updatedAt" | "status" | "messageId" | "channelId"> & Partial<ReviewData>): Promise<{ ok: boolean; review?: ReviewData; reason?: string }> {
  const existing = await getReviewByUser(data.userId);
  if (existing) return { ok: false, reason: "duplicate", review: existing };

  const now = Date.now();
  const entry: ReviewData = {
    status: "active", messageId: "", channelId: "",
    createdAt: now, updatedAt: now, ...data,
  } as ReviewData;

  if (useMemory()) {
    memPush("review", entry);
    return { ok: true, review: entry };
  }
  try {
    await withDbTimeout(ReviewModel.create({ ...entry, createdAt: new Date(now), updatedAt: new Date(now) }));
    return { ok: true, review: entry };
  } catch (err: any) {
    if (err?.code === 11000) {
      const dup = await getReviewByUser(data.userId);
      return { ok: false, reason: "duplicate", review: dup ?? undefined };
    }
    throw err;
  }
}

export async function updateReview(reviewId: string, patch: Partial<ReviewData>): Promise<void> {
  if (useMemory()) {
    const r = memAll<ReviewData>("review").find((x) => x.reviewId === reviewId);
    if (r) Object.assign(r, patch, { updatedAt: Date.now() });
    return;
  }
  await withDbTimeout(ReviewModel.updateOne({ reviewId }, { ...patch, updatedAt: new Date() }));
}

export async function getReviews(guildId: string, status?: ReviewStatus, limit = 50): Promise<ReviewData[]> {
  if (useMemory()) {
    return memAll<ReviewData>("review")
      .filter((r) => r.guildId === guildId && (!status || r.status === status))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }
  const docs = await withDbTimeout(ReviewModel.find({ guildId, ...(status ? { status } : {}) }).sort({ createdAt: -1 }).limit(limit).lean());
  return docs.map((d) => ({ ...doc_date(d) }) as unknown as ReviewData);
}

function doc_date(d: any) {
  return { ...d, createdAt: new Date(d.createdAt).getTime(), updatedAt: new Date(d.updatedAt).getTime() };
}

export interface RatingStats {
  total: number;
  sum: number;
  average: number | null; // null when no reviews — never show 0.0
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

/** Live rating calculated ONLY from active reviews. */
export async function getRatingStats(guildId: string): Promise<RatingStats> {
  const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let sum = 0;
  if (useMemory()) {
    for (const r of memAll<ReviewData>("review")) {
      if (r.guildId !== guildId || r.status !== "active") continue;
      total++; sum += r.rating; dist[r.rating] = (dist[r.rating] ?? 0) + 1;
    }
  } else {
    const docs = await withDbTimeout(ReviewModel.find({ guildId, status: "active" }).select("rating").lean());
    for (const d of docs) { total++; sum += d.rating; dist[d.rating] = (dist[d.rating] ?? 0) + 1; }
  }
  return {
    total,
    sum,
    average: total > 0 ? Math.round((sum / total) * 10) / 10 : null,
    distribution: dist as RatingStats["distribution"],
  };
}

// Test helper
export function _memoryStore() {
  return memory;
}

export async function claimOpenTicket(channelId: string, userId: string): Promise<boolean> {
  if (useMemory()) {
    const t = memAll<TicketData>("ticket").find(x => x.channelId === channelId && !x.closed);
    if (!t || t.claimedBy) return false;
    t.claimedBy = userId;
    return true;
  }
  const result = await Ticket.updateOne({ channelId, closed: false, claimedBy: "" }, { $set: { claimedBy: userId } });
  return result.modifiedCount === 1;
}

export async function joinGiveaway(messageId: string, userId: string): Promise<boolean> {
  if (useMemory()) {
    const g = memAll<GiveawayData>("giveaway").find(x => x.messageId === messageId);
    if (!g || g.ended || g.endsAt <= Date.now() || g.participants.includes(userId)) return false;
    g.participants.push(userId);
    return true;
  }
  const result = await Giveaway.updateOne({ messageId, ended: false, endsAt: { $gt: Date.now() } },
    { $addToSet: { participants: userId } });
  return result.modifiedCount === 1;
}

export async function castVote(p: PollData, choice: number, userId: string): Promise<PollData["votes"] | null> {
  if (p.ended || (p.endsAt && p.endsAt <= Date.now()) ||
      !Number.isInteger(choice) || choice < 0 || choice >= p.options.length) return null;
  if (useMemory()) {
    for (const key of Object.keys(p.votes)) p.votes[key] = p.votes[key].filter(id => id !== userId);
    (p.votes[String(choice)] ??= []).push(userId);
    return p.votes;
  }
  // Update every option in a single document write, preserving concurrent voters.
  const remove: Record<string, string> = {};
  p.options.forEach((_, i) => { if (i !== choice) remove[`votes.${i}`] = userId; });
  const doc = await Poll.findOneAndUpdate({
    messageId: p.messageId, ended: false, $or: [{ endsAt: 0 }, { endsAt: { $gt: Date.now() } }],
  }, { $pull: remove, $addToSet: { [`votes.${choice}`]: userId } }, { returnDocument: "after" }).lean();
  return doc?.votes ?? null;
}
