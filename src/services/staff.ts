import { Guild, GuildMember, PermissionFlagsBits } from "discord.js";
import { getGuildConfig } from "./data";

/** The configured staff role ID for a guild (set via /staffrole set). */
export async function getStaffRoleId(guildId: string): Promise<string | null> {
  try {
    const cfg = await getGuildConfig(guildId);
    return cfg.staffRoleId ?? null;
  } catch {
    return null;
  }
}

type MemberLike = GuildMember | { roles?: { cache?: { has(id: string): boolean }; includes?(id: string): boolean } } | null | undefined;

function memberHasRole(member: MemberLike, roleId: string): boolean {
  const roles = (member as any)?.roles;
  if (!roles) return false;
  if (roles.cache?.has) return roles.cache.has(roleId);
  if (typeof roles.includes === "function") return roles.includes(roleId);
  return false;
}

/** True when the member counts as staff: configured staff role,
 *  ManageMessages/ManageGuild permission, guild owner, or bot owner. */
export async function isStaff(guild: Guild, member: MemberLike, userId?: string, client?: { owners?: string[] } | null): Promise<boolean> {
  const uid = userId ?? (member as any)?.user?.id ?? (member as any)?.id;
  if (client?.owners?.[0] && uid === client.owners[0]) return true;
  if ((member as any)?.id === guild.ownerId || uid === guild.ownerId) return true;
  const perms = (member as any)?.permissions;
  if (perms?.has?.(PermissionFlagsBits.ManageMessages) || perms?.has?.(PermissionFlagsBits.ManageGuild)) return true;
  const roleId = await getStaffRoleId(guild.id);
  return !!roleId && roleId !== guild.id && memberHasRole(member, roleId);
}

export async function isTicketStaff(guild: Guild, member: MemberLike, userId: string): Promise<boolean> {
  if (await isStaff(guild, member, userId)) return true;
  const config = await getGuildConfig(guild.id);
  return !!config.tickets?.supportRoleIds?.some(id => id !== guild.id && memberHasRole(member, id));
}
