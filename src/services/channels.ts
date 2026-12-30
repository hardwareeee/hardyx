import { Client, Guild, TextChannel } from "discord.js";
import { getKV } from "./data";

function isTextChannel(ch: unknown): ch is TextChannel {
  return !!ch && typeof (ch as TextChannel).isTextBased === "function" && (ch as TextChannel).isTextBased() && "send" in (ch as object);
}

/**
 * Resolves a bot-wide text channel.
 * Priority: KV override → env var → name search (in the support guild first,
 * then other guilds). Logs require an explicit ID.
 */
export async function findBotChannel(
  client: Client,
  kind: "log" | "ownerlog" | "status" | "changelogs",
  name: string,
): Promise<TextChannel | null> {
  const kvKey = `channel:${kind}`;
  const envKey = {
    log: "HARDYX_LOG_CHANNEL_ID",
    ownerlog: "HARDYX_OWNER_LOG_CHANNEL_ID",
    status: "HARDYX_STATUS_CHANNEL_ID",
    changelogs: "HARDYX_CHANGELOG_CHANNEL_ID",
  }[kind];

  try {
    const kvId = await getKV<string>(kvKey);
    if (kvId) {
      for (const guild of client.guilds.cache.values()) {
        const ch = guild.channels.cache.get(kvId);
        if (isTextChannel(ch)) return ch;
      }
    }
  } catch {
    // KV unavailable — fall through to env/name resolution
  }

  const envId = process.env[envKey];
  if (envId) {
    for (const guild of client.guilds.cache.values()) {
      const ch = guild.channels.cache.get(envId);
      if (isTextChannel(ch)) return ch;
    }
  }

  // Operator data must never be routed by a user-controlled channel name.
  if (kind === "log" || kind === "ownerlog") return null;

  const lower = name.toLowerCase();
  const supportGuildId = process.env.HARDYX_SUPPORT_GUILD_ID;
  const guilds = [...client.guilds.cache.values()].sort((a, b) =>
    (a.id === supportGuildId ? -1 : 0) - (b.id === supportGuildId ? -1 : 0),
  );
  for (const guild of guilds) {
    const found = guild.channels.cache.find((c) => c.name.toLowerCase() === lower && isTextChannel(c));
    if (found) return found as TextChannel;
  }
  return null;
}

/** Sets a bot-wide channel override (persisted in KV). */
export async function setBotChannel(kind: "log" | "ownerlog" | "status" | "changelogs", channelId: string): Promise<void> {
  const { setKV } = await import("./data");
  await setKV(`channel:${kind}`, channelId);
}
