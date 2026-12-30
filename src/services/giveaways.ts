import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, EmbedBuilder } from "discord.js";
import { createEmbed, createInfoEmbed, HARDYX_COLORS, sanitizeContent } from "../utils/embeds";
import { getGiveaways, getActiveGiveaways, updateGiveaway, GiveawayData } from "./data";

export function giveawayEmbed(g: GiveawayData, ended = false, winners: string[] = []): EmbedBuilder {
  const ends = ended ? "Ended" : `<t:${Math.floor(g.endsAt / 1000)}:R>`;
  const embed = createEmbed({
    color: ended ? HARDYX_COLORS.log : HARDYX_COLORS.general,
    title: `🎉 Giveaway: ${sanitizeContent(g.prize).slice(0, 200)}`,
    description: ended
      ? `This giveaway has ended.\n\n**Winners:** ${winners.length ? winners.map((id) => `<@${id}>`).join(", ") : "No valid entries."}`
      : `React with the button below to enter!\n\n**Winners:** ${g.winners}\n**Ends:** ${ends}\n**Entries:** ${g.participants.length}`,
    fields: [
      { name: "Hosted by", value: `<@${g.hostId}>`, inline: true },
      { name: "Prize", value: sanitizeContent(g.prize).slice(0, 100), inline: true },
    ],
  });
  return embed;
}

export function giveawayComponents(g: GiveawayData, ended = false): ActionRowBuilder<ButtonBuilder>[] {
  if (ended) return [];
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`giveaway:enter:${g.messageId}`).setLabel("Enter Giveaway").setStyle(ButtonStyle.Success).setEmoji("🎉"),
  );
  return [row];
}

function pickWinners(participants: string[], count: number): string[] {
  const pool = [...participants];
  const winners: string[] = [];
  while (winners.length < count && pool.length) {
    const idx = Math.floor(Math.random() * pool.length);
    winners.push(pool.splice(idx, 1)[0]);
  }
  return winners;
}

export async function endGiveaway(client: Client, g: GiveawayData): Promise<void> {
  if (g.ended) return;
  const winners = pickWinners(g.participants, g.winners);
  await updateGiveaway(g.messageId, { ended: true, winnerIds: winners });

  const guild = client.guilds.cache.get(g.guildId);
  const channel = guild?.channels.cache.get(g.channelId);
  if (channel?.isTextBased()) {
    try {
      const message = await (channel as any).messages.fetch(g.messageId);
      await message.edit({ embeds: [giveawayEmbed(g, true, winners)], components: [] });
    } catch { /* message may be deleted */ }
    await (channel as any).send({
      embeds: [createInfoEmbed("Giveaway Ended", `**${sanitizeContent(g.prize)}** — Winners: ${winners.length ? winners.map((id) => `<@${id}>`).join(", ") : "none"}`)],
    }).catch((): null => null);
  }
}

export async function rerollGiveaway(client: Client, g: GiveawayData): Promise<string[]> {
  const winners = pickWinners(g.participants, g.winners);
  await updateGiveaway(g.messageId, { winnerIds: winners, ended: false });
  const guild = client.guilds.cache.get(g.guildId);
  const channel = guild?.channels.cache.get(g.channelId);
  if (channel?.isTextBased()) {
    await (channel as any).send({
      embeds: [createInfoEmbed("Giveaway Rerolled", `New winners for **${sanitizeContent(g.prize)}**: ${winners.length ? winners.map((id) => `<@${id}>`).join(", ") : "none"}`)],
    }).catch((): null => null);
  }
  return winners;
}

/** Called periodically (and on startup) to end giveaways whose time has come. */
export async function processEndedGiveaways(client: Client): Promise<number> {
  const active = await getActiveGiveaways();
  const now = Date.now();
  let ended = 0;
  for (const g of active) {
    if (g.endsAt <= now) {
      await endGiveaway(client, g);
      ended++;
    }
  }
  return ended;
}

export { getGiveaways };
