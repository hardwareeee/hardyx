import { GatewayIntentBits, Partials } from "discord.js";
import { ExtendedClient } from "./structures/Client";
import { gracefulShutdown } from "./services/lifecycle";

export const client = new ExtendedClient({
  allowedMentions: { parse: [], repliedUser: false },
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildModeration,
  ],
  partials: [Partials.Message, Partials.Reaction, Partials.Channel, Partials.GuildMember],
  rest: {
    // Fail fast on stalled Discord API connections instead of hanging.
    timeout: 15_000,
  },
});

client.start();

// Graceful shutdown on termination signals. SIGQUIT is not delivered on
// Windows but is handled where the runtime supports it.
for (const signal of ["SIGINT", "SIGTERM", "SIGQUIT"] as const) {
  process.on(signal, () => {
    void gracefulShutdown(client, signal);
  });
}
