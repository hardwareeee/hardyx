import { findBotChannel } from "../src/services/channels";
import { isBotOwner } from "../src/guards/owner";
jest.mock("../src/services/data", () => ({ getKV: async (): Promise<null> => null }));

const original = process.env;
beforeEach(() => { process.env = { ...original }; });
afterEach(() => { process.env = original; });

test.each(["log", "ownerlog"] as const)("requires an explicit %s channel ID", async kind => {
  const channel = { name: "logs", isTextBased: () => true, send: jest.fn() };
  const cache = { find: () => channel, get: (id: string) => id === "selected" ? channel : undefined };
  const client = { guilds: { cache: new Map([["guild", { channels: { cache } }]]) } } as any;
  const key = kind === "log" ? "HARDYX_LOG_CHANNEL_ID" : "HARDYX_OWNER_LOG_CHANNEL_ID";
  delete process.env[key];
  expect(await findBotChannel(client, kind, "logs")).toBeNull();
  process.env[key] = "unknown";
  expect(await findBotChannel(client, kind, "logs")).toBeNull();
  process.env[key] = "selected";
  expect(await findBotChannel(client, kind, "logs")).toBe(channel);
});

test("only configured users are owners", () => {
  delete process.env.OWNER;
  expect(isBotOwner("123")).toBe(false);
  process.env.OWNER = "123, 456";
  expect(isBotOwner("456")).toBe(true);
  expect(isBotOwner("45")).toBe(false);
});
