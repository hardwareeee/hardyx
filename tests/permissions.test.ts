import { GuildMember, Role, PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { canConfigureRole, canDelegate, safeAutomaticRole } from "../src/guards/roles";
import { canPost } from "../src/guards/channel";
import { defaultGuildConfig } from "../src/services/data";

const guild = { id: "g", ownerId: "owner" };
const actor = { guild, id: "mod", permissions: new PermissionsBitField([P.ManageRoles,P.ViewChannel]), roles: {} } as GuildMember;
function role(bits = P.ViewChannel, position = -1) {
  return { guild, editable: true, id: "r", permissions: new PermissionsBitField(bits), comparePositionTo: () => position } as unknown as Role;
}

test("delegation requires role hierarchy and permission ownership", () => {
  expect(canConfigureRole(role(), actor, defaultGuildConfig())).toBe(true);
  expect(canDelegate(role(P.ViewChannel, 0), actor)).toBe(false);
  expect(canDelegate(role(P.KickMembers), actor)).toBe(false);
  expect(canDelegate(undefined, actor)).toBe(false);
});

test.each([P.ManageRoles, P.ManageGuild, P.Administrator, P.BanMembers, P.ManageWebhooks, P.ManageMessages])("blocks privileged automatic roles %s", bit => {
  expect(safeAutomaticRole(role(bit), defaultGuildConfig())).toBe(false);
});

test("staff and ticket roles cannot become self-service roles", () => {
  const config = defaultGuildConfig();
  config.tickets.supportRoleIds = ["r"];
  expect(safeAutomaticRole(role(), config)).toBe(false);
  config.tickets.supportRoleIds = [];
  config.staffRoleId = "r";
  expect(safeAutomaticRole(role(), config)).toBe(false);
});

test("destination channel permissions apply to both author and bot", () => {
  const bot = {};
  const perms = new PermissionsBitField([P.ViewChannel, P.SendMessages, P.EmbedLinks]);
  const channel = { isSendable: () => true, isThread: () => false, permissionsFor: (who: unknown) =>
    who === bot ? new PermissionsBitField(P.Administrator) : perms };
  const author = { guild: { channels: { cache: new Map([["c",channel]]) }, members: { me: bot } } } as unknown as GuildMember;
  expect(canPost(author, "c")).toBe(true);
  perms.remove(P.SendMessages);
  expect(canPost(author, "c")).toBe(false);
  expect(canPost(author, "other")).toBe(false);
});

test("operator logs redact credentials before console output", async () => {
  const { techLog } = await import("../src/services/techlog");
  const original = process.env;
  const log = jest.spyOn(console, "error").mockImplementation((): void => {});
  try {
    process.env = { ...original, TOKEN: "sample-secret-value" };
    techLog("WARNING", "test", "sample-secret-value Authorization: Bearer example-password");
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/sample-secret-value|example-password/);
  } finally { process.env = original; log.mockRestore(); }
});
