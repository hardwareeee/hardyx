import mongoose from "mongoose";
import { getModelForClass, index, modelOptions, prop, Severity } from "@typegoose/typegoose";

export interface GuildConfigData {
  modLogChannelId?: string;
  logs?: Partial<Record<LogEventType, string>>;
  welcome?: { enabled: boolean; channelId?: string; message: string };
  goodbye?: { enabled: boolean; channelId?: string; message: string };
  autorole?: { enabled: boolean; roleIds: string[] };
  verification?: {
    enabled: boolean;
    channelId?: string;
    message: string;
    verifiedRoleId?: string;
    unverifiedRoleId?: string;
  };
  tickets?: {
    enabled: boolean;
    categoryId?: string;
    supportRoleIds: string[];
    transcriptChannelId?: string;
  };
  community?: { suggestionChannelId?: string };
  staffRoleId?: string;
  rules?: {
    channelId?: string;
    messageId?: string;
    rules: { text: string; emoji: string }[];
  };
  support?: {
    bugReportsChannelId?: string;
    reviewsChannelId?: string;
    reviewPanelChannelId?: string;
    bugPanelMessageId?: string;
    reviewPanelMessageId?: string;
    reviewOverviewMessageId?: string;
    supportChannelId?: string;
    supportPanelMessageId?: string;
    staffChannelId?: string;
    staffAppPanelMessageId?: string;
    staffAppPanelChannelId?: string;
    supportCategoryId?: string;
  };
  announcements?: {
    statusChannelId?: string;
    changelogChannelId?: string;
    statusState?: string;
    maintenanceSchedule?: { startAt: number; endAt?: number; message: string } | null;
  };
  security?: SecurityConfig;
  warnActions?: WarnAction[];
  levels?: LevelConfig;
  reactionRoles?: ReactionRoleEntry[];
  buttonRoles?: ButtonRoleEntry[];
  schedules?: ScheduleEntry[];
  caseCounter?: number;
}

export type LogEventType =
  | "join"
  | "leave"
  | "messageDelete"
  | "messageEdit"
  | "memberRoleChange"
  | "channelChange"
  | "moderation"
  | "ticket"
  | "verification"
  | "security";

export interface SecurityConfig {
  masterEnabled?: boolean;
  antiRaid?: { enabled: boolean; joinThreshold: number; timeframeSec: number; action: "lockdown" | "alert"; lockdown: boolean };
  antiLink?: {
    enabled: boolean;
    blockInvites: boolean;
    allowedDomains: string[];
    exemptRoles: string[];
    exemptChannels: string[];
  };
  antiSpam?: {
    enabled: boolean;
    maxMessages: number;
    intervalSec: number;
    action: "warn" | "timeout" | "delete";
    timeoutMinutes: number;
  };
  antiMassMention?: { enabled: boolean; maxMentions: number };
  antiCaps?: { enabled: boolean; maxPercent: number; minLength: number };
  antiRepeat?: { enabled: boolean };
  antiWebhook?: { enabled: boolean };
}

export interface WarnAction {
  count: number;
  action: "timeout" | "kick" | "ban";
  durationMinutes?: number;
}

export interface LevelConfig {
  enabled: boolean;
  minXp: number;
  maxXp: number;
  cooldownSec: number;
  excludedChannels: string[];
  excludedRoles: string[];
  levelUpChannelId?: string;
  xpMultiplier: number;
}

export interface ReactionRoleEntry {
  messageId: string;
  channelId: string;
  emoji: string;
  roleId: string;
}

export interface ButtonRoleEntry {
  id: string;
  messageId: string;
  label: string;
  emoji?: string;
  roleId: string;
  style: number;
}

export interface ScheduleEntry {
  id: string;
  channelId: string;
  content: string;
  intervalMinutes: number;
  lastRun: number;
}

@modelOptions({ options: { allowMixed: Severity.ALLOW } })
@index({ guildId: 1 }, { unique: true })
class GuildConfig {
  @prop({ required: true }) guildId!: string;
  @prop({ type: mongoose.Schema.Types.Mixed, default: {} }) data!: GuildConfigData;
  @prop({ default: Date.now }) updatedAt!: Date;
}

const GuildConfigModel = getModelForClass(GuildConfig);

export default GuildConfigModel;
