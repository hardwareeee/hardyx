import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, EmbedBuilder } from "discord.js";
import { createEmbed, HARDYX_COLORS } from "../utils/embeds";
import { getEndedPolls, getPolls, updatePoll, PollData } from "./data";

export function pollEmbed(p: PollData, results = false): EmbedBuilder {
  const totalVotes = Object.values(p.votes).reduce((n, v) => n + v.length, 0);
  let description = `**${p.question}**\n\n`;
  p.options.forEach((opt, i) => {
    const votes = p.votes[String(i)]?.length ?? 0;
    const pct = totalVotes ? Math.round((votes / totalVotes) * 100) : 0;
    const bar = "█".repeat(Math.round(pct / 10)) + "░".repeat(10 - Math.round(pct / 10));
    description += results ? `**${i + 1}.** ${opt} — ${votes} vote(s) (${pct}%)\n` : `**${i + 1}.** ${opt}\n`;
    if (results) description += `\`${bar}\` ${pct}%\n`;
  });
  description += results
    ? `\nTotal votes: **${totalVotes}**`
    : `\nVote with the buttons below!${p.endsAt ? `\nEnds <t:${Math.floor(p.endsAt / 1000)}:R>` : ""}`;
  return createEmbed({ color: HARDYX_COLORS.info, title: "📊 Poll", description });
}

export function pollComponents(p: PollData): ActionRowBuilder<ButtonBuilder>[] {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < p.options.length; i += 5) {
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (let j = i; j < Math.min(i + 5, p.options.length); j++) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`poll:vote:${p.messageId}:${j}`)
          .setLabel(p.options[j].slice(0, 80) || `Option ${j + 1}`)
          .setStyle(ButtonStyle.Primary),
      );
    }
    rows.push(row);
  }
  return rows;
}

export async function recordPollVote(pollId: string, optionIndex: number, userId: string): Promise<{ ok: boolean; error?: string; counts?: number[] }> {
  const { getPollByMessage } = await import("./data");
  const p = await getPollByMessage(pollId);
  if (!p) return { ok: false, error: "Poll not found." };
  if (p.ended) return { ok: false, error: "This poll has ended." };
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= p.options.length)
    return { ok: false, error: "Invalid option." };
  const { castVote } = await import("./data");
  const votes = await castVote(p, optionIndex, userId);
  if (!votes) return { ok: false, error: "This poll has ended." };
  const counts = p.options.map((_, i) => votes[String(i)]?.length ?? 0);
  return { ok: true, counts };
}

export async function endPoll(client: Client, p: PollData): Promise<void> {
  if (p.ended) return;
  await updatePoll(p.messageId, { ended: true });
  const guild = client.guilds.cache.get(p.guildId);
  const channel = guild?.channels.cache.get(p.channelId);
  if (channel?.isTextBased()) {
    try {
      const message = await (channel as any).messages.fetch(p.messageId);
      await message.edit({ embeds: [pollEmbed(p, true)], components: [] });
    } catch { /* ignore */ }
    await (channel as any).send({ embeds: [pollEmbed({ ...p, ended: true }, true)] }).catch((): null => null);
  }
}

export async function processEndedPolls(client: Client): Promise<number> {
  const ended = await getEndedPolls();
  for (const p of ended) await endPoll(client, p);
  return ended.length;
}
