import { GuildMember, PermissionFlagsBits as P, Role } from "discord.js";
import type { GuildConfigData } from "../models/guildConfig";

const privileged = [
  P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks,
  P.ManageMessages, P.KickMembers, P.BanMembers, P.ModerateMembers, P.MentionEveryone,
  P.ManageNicknames, P.ManageThreads, P.ViewAuditLog, P.ManageEvents, P.MoveMembers,
  P.DeafenMembers, P.MuteMembers, P.ManageGuildExpressions,
];

export function canDelegate(role: Role | undefined, actor: GuildMember): boolean {
  if (!role?.editable || role.id === role.guild.id || role.guild.id !== actor.guild.id || !actor.permissions.has(P.ManageRoles)) return false;
  return actor.id === actor.guild.ownerId || (role.comparePositionTo(actor.roles.highest) < 0 &&
    actor.permissions.has(role.permissions));
}

export function safeAutomaticRole(role: Role | undefined, config: GuildConfigData): boolean {
  return !!role?.editable && role.id !== role.guild.id && role.id !== config.staffRoleId &&
    !config.tickets?.supportRoleIds?.includes(role.id) && !role.permissions.any(privileged);
}

export function canConfigureRole(role: Role | undefined, actor: GuildMember, config: GuildConfigData): boolean {
  return canDelegate(role, actor) && safeAutomaticRole(role, config);
}
