import { Client, Guild } from "discord.js";
import axios from "axios";
import { createAnnouncement, findAnnouncement, getAnnouncements, AnnouncementData } from "./data";
import { createEmbed, HARDYX_COLORS, truncate } from "../utils/embeds";
import { findChangelogChannel } from "./status";

export const CHANGELOG_CATEGORIES = ["Added", "Changed", "Fixed", "Security", "Removed"] as const;
export type ChangelogCategory = (typeof CHANGELOG_CATEGORIES)[number];

export interface ChangelogSection {
  category: ChangelogCategory;
  items: string[];
}

export interface ChangelogInput {
  version: string;
  title: string;
  date?: string;
  sections: ChangelogSection[];
  source?: string; // e.g. "github" — recorded for verification/audit
}

const MAX_FIELD = 1024;

function sectionValue(items: string[]): string {
  return truncate(items.map((i) => `• ${i}`).join("\n"), MAX_FIELD) || "-";
}

/** Builds the branded changelog embed (shared by preview + publish). */
export function changelogEmbed(input: ChangelogInput): ReturnType<typeof createEmbed> {
  const fields = input.sections
    .filter((s) => s.items.length > 0)
    .map((s) => ({ name: s.category, value: sectionValue(s.items), inline: false }));

  return createEmbed({
    title: `📦 ${input.title}`,
    description: `**Version** ${input.version}${input.date ? ` • Released ${input.date}` : ""}${input.source ? ` • Source: ${input.source}` : ""}`,
    color: HARDYX_COLORS.info,
    fields: fields.length ? fields : [{ name: "Changes", value: "-", inline: false }],
  });
}

function dedupKeyFor(input: ChangelogInput): string {
  return `changelog:${input.version}:${input.title}`.slice(0, 200);
}

/**
 * Publishes a changelog announcement to the guild's changelogs channel.
 * Deduplicates on version+title so the same release cannot be posted twice.
 */
export async function publishChangelog(
  client: Client,
  guild: Guild,
  input: ChangelogInput,
  publishedBy: string,
): Promise<AnnouncementData | null> {
  const dedupKey = dedupKeyFor(input);
  try {
    const channel = await findChangelogChannel(guild);
    if (!channel) return null;

    const existing = await findAnnouncement(guild.id, "changelog", dedupKey);
    if (existing?.publishStatus === "published") return existing;

    const me = guild.members.me;
    const perms = me ? channel.permissionsFor(me) : null;
    if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) {
      throw new Error("Missing SendMessages/EmbedLinks permission in the changelogs channel");
    }

    const embed = changelogEmbed(input);
    const msg = await channel.send({ embeds: [embed] });

    return await createAnnouncement({
      guildId: guild.id,
      type: "changelog",
      dedupKey,
      title: input.title,
      state: input.version,
      channelId: channel.id,
      messageId: msg.id,
      publishedBy,
      publishStatus: "published",
      error: "",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await createAnnouncement({
      guildId: guild.id,
      type: "changelog",
      dedupKey: `${dedupKey}:failed:${Date.now()}`,
      title: input.title,
      state: input.version,
      channelId: "",
      messageId: "",
      publishedBy,
      publishStatus: "failed",
      error: message.slice(0, 500),
    }).catch((): undefined => undefined);
    console.error(`[HARDYX] Changelog publish failed in guild ${guild.id}: ${message}`);
    return null;
  }
}

export async function listChangelogs(guildId: string, limit = 10): Promise<AnnouncementData[]> {
  return getAnnouncements(guildId, "changelog", limit);
}

// ---------------------------------------------------------------------------
// Verified GitHub releases — data comes straight from the GitHub API, never
// fabricated. Publishing still requires an explicit command invocation.
// ---------------------------------------------------------------------------

export interface GithubRelease {
  tag: string;
  name: string;
  publishedAt: string;
  htmlUrl: string;
  body: string;
}

/** Shared GitHub API headers — includes auth when HARDYX_GITHUB_TOKEN is set. */
export function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "HARDYX-Bot" };
  const token = process.env.HARDYX_GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/** Fetches the latest published GitHub release. Returns null on any failure. */
export async function fetchLatestGithubRelease(owner: string, repo: string): Promise<GithubRelease | null> {
  try {
    const { data } = await axios.get(`https://api.github.com/repos/${owner}/${repo}/releases/latest`, {
      timeout: 10_000,
      headers: githubHeaders(),
    });
    if (!data || data.draft || data.prerelease) return null;
    return {
      tag: String(data.tag_name ?? ""),
      name: String(data.name ?? data.tag_name ?? ""),
      publishedAt: String(data.published_at ?? ""),
      htmlUrl: String(data.html_url ?? ""),
      body: String(data.body ?? ""),
    };
  } catch {
    return null;
  }
}

/** Converts a GitHub release body into changelog sections by markdown headings. */
export function parseReleaseBody(body: string): ChangelogSection[] {
  const sections: ChangelogSection[] = [];
  const headingMap: Record<string, ChangelogCategory> = {
    added: "Added",
    new: "Added",
    changed: "Changed",
    changes: "Changed",
    fixed: "Fixed",
    fixes: "Fixed",
    bug: "Fixed",
    security: "Security",
    removed: "Removed",
    removed_features: "Removed",
  };

  let current: ChangelogSection | null = null;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      const raw = heading[1].toLowerCase().replace(/[^a-z]/g, "_").replace(/_+/g, "_");
      const cat = headingMap[raw] ?? headingMap[heading[1].toLowerCase()] ?? null;
      if (cat) {
        current = sections.find((s) => s.category === cat) ?? { category: cat, items: [] };
        if (!sections.includes(current)) sections.push(current);
      } else {
        current = null;
      }
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.+)$/) ?? line.match(/^\d+[.)]\s+(.+)$/);
    if (bullet && current) {
      current.items.push(bullet[1].trim());
    } else if (line && !current && sections.length === 0) {
      // leading prose — attach to a general "Changed" note
      let sec = sections.find((s) => s.category === "Changed");
      if (!sec) {
        sec = { category: "Changed" as ChangelogCategory, items: [] };
        sections.push(sec);
      }
      sec.items.push(line.slice(0, 200));
    }
  }
  return sections.filter((s) => s.items.length > 0);
}
