import { Client, Guild } from "discord.js";
import axios from "axios";
import { fetchLatestGithubRelease, githubHeaders, parseReleaseBody, publishChangelog, ChangelogSection, ChangelogInput, GithubRelease } from "./changelog";
import { getKV, setKV } from "./data";
import { findChangelogChannel } from "./status";
import { techLog } from "./techlog";

const LAST_TAG_KEY = "release:lastTag";
const LAST_COMMIT_KEY = "github:lastCommitSha";
const LAST_CHECK_KEY = "release:lastCheck";
/** Poll interval — configurable via HARDYX_GITHUB_POLL_MINUTES (default 5).
 *  Unauthenticated GitHub allows 60 req/hr; each poll uses ~2 requests, so
 *  5 min ≈ 24 req/hr — safe. Set HARDYX_GITHUB_TOKEN for 5000 req/hr headroom. */
function checkIntervalMs(): number {
  const minutes = Number(process.env.HARDYX_GITHUB_POLL_MINUTES) || 5;
  return Math.max(1, minutes) * 60_000;
}

let timer: NodeJS.Timeout | null = null;
let checking = false;

export function releaseRepo(): string {
  return process.env.HARDYX_RELEASE_REPO || process.env.HARDYX_GITHUB_REPO || "";
}

export function releasesConfigured(): boolean {
  return Boolean(releaseRepo() || process.env.HARDYX_RELEASE_FEED_URL);
}

function parseRepo(repo: string): { owner: string; name: string } | null {
  const m = repo.trim().match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  return m ? { owner: m[1], name: m[2] } : null;
}

/** Fetches the latest release from the configured source. */
export async function fetchConfiguredRelease(): Promise<GithubRelease | null> {
  const feedUrl = process.env.HARDYX_RELEASE_FEED_URL;
  if (feedUrl) {
    // Optional RSS/Atom feed override — parse <entry> or <item> title/link.
    try {
      const axios = (await import("axios")).default;
      const { data } = await axios.get(feedUrl, { timeout: 10_000, responseType: "text" });
      const title = String(data).match(/<title>(?:<!\[CDATA\[)?([^<\]]+?)(?:\]\]>)?<\/title>/)?.[1]?.trim();
      const link = String(data).match(/<link[^>]*href="([^"]+)"/)?.[1] ?? "";
      if (!title) return null;
      return { tag: title, name: title, publishedAt: new Date().toISOString(), htmlUrl: link, body: "" };
    } catch {
      return null;
    }
  }
  const repo = parseRepo(releaseRepo());
  if (!repo) return null;
  return fetchLatestGithubRelease(repo.owner, repo.name);
}

function releaseToInput(release: GithubRelease): ChangelogInput {
  const version = release.tag || "latest";
  const date = release.publishedAt ? new Date(release.publishedAt).toISOString().slice(0, 10) : "";
  const sections: ChangelogSection[] = parseReleaseBody(release.body);
  if (sections.length === 0 && release.body.trim()) {
    sections.push({ category: "Changed", items: [release.body.trim().slice(0, 900)] });
  }
  return { version, title: release.name || `HARDYX ${version}`, date, sections, source: release.htmlUrl ? `github:${release.htmlUrl}` : "release-feed" };
}

/** Announces a changelog input to every guild that has a changelogs channel. */
async function announceChangelog(client: Client, input: ChangelogInput, logKey: string, logTitle: string): Promise<number> {
  let announced = 0;
  const targets: string[] = [];
  const misses: string[] = [];
  for (const guild of client.guilds.cache.values() as Iterable<Guild>) {
    try {
      const channel = await findChangelogChannel(guild);
      if (!channel) { misses.push(guild.name); continue; }
      const result = await publishChangelog(client, guild, input, "auto-github");
      if (result?.publishStatus === "published") {
        announced++;
        targets.push(`${guild.name}#${channel.name}(${channel.id})`);
      } else {
        misses.push(`${guild.name}#${channel.name}:publish_failed`);
      }
    } catch {
      misses.push(`${guild.name}:error`);
    }
  }
  if (announced > 0 || client.guilds.cache.size === 0) {
    techLog("SUCCESS", logKey, `Announced ${logTitle} to ${announced} server(s)`, { title: input.title, targets: targets.join(", ") || "none" });
  } else {
    techLog("WARNING", "release.no_channel", `New ${logTitle} found but no guild has a changelogs channel.`, { misses: misses.join(", ") || "no guilds" });
  }
  return announced;
}

// ---------------------------------------------------------------------------
// GitHub commit watcher — announces every push to the repo's default branch.
// ---------------------------------------------------------------------------

interface GithubCommit {
  sha: string;
  message: string;
  htmlUrl: string;
  date: string;
}

async function fetchRecentCommits(owner: string, repo: string): Promise<GithubCommit[]> {
  try {
    const { data } = await axios.get(`https://api.github.com/repos/${owner}/${repo}/commits?per_page=15`, {
      timeout: 10_000,
      headers: githubHeaders(),
    });
    if (!Array.isArray(data)) return [];
    return data.map((c: any) => ({
      sha: String(c.sha ?? ""),
      message: String(c.commit?.message ?? "").split("\n")[0].trim(),
      htmlUrl: String(c.html_url ?? ""),
      date: String(c.commit?.author?.date ?? c.commit?.committer?.date ?? ""),
    })).filter((c: GithubCommit) => c.sha && c.message);
  } catch {
    return [];
  }
}

export function unseenCommits<T extends { sha: string }>(commits: T[], lastSha: string): T[] {
  const index = commits.findIndex(c => c.sha === lastSha);
  return commits.slice(0, index < 0 ? commits.length : index).reverse();
}

/** Checks for new commits on the configured repo and announces them. */
export async function checkForNewCommits(client: Client): Promise<boolean> {
  const repo = parseRepo(releaseRepo());
  if (!repo) return false;

  const commits = await fetchRecentCommits(repo.owner, repo.name);
  if (commits.length === 0) return false;

  const lastSha = await getKV<string>(LAST_COMMIT_KEY);
  if (!lastSha) {
    // First run — baseline without announcing.
    await setKV(LAST_COMMIT_KEY, commits[0].sha).catch((): null => null);
    techLog("INFO", "github.baseline", `Baseline commit set to ${commits[0].sha.slice(0, 7)}`);
    return false;
  }

  const latest = commits[0];
  if (latest.sha === lastSha) return false;

  // Collect commit messages newer than the last seen SHA (oldest -> newest).
  const newCommits = unseenCommits(commits, lastSha);
  if (newCommits.length === 0) return false;

  const items = newCommits.slice(0, 15).map((c) => `${c.message} — \`${c.sha.slice(0, 7)}\``);
  const input: ChangelogInput = {
    version: `main@${latest.sha.slice(0, 7)}`,
    title: newCommits.length === 1 ? newCommits[0].message.slice(0, 200) : `HARDYX Update — ${newCommits.length} commits`,
    date: latest.date ? new Date(latest.date).toISOString().slice(0, 10) : "",
    sections: [{ category: "Changed", items }],
    source: `github:${latest.htmlUrl || `https://github.com/${repo.owner}/${repo.name}/commits`}`,
  };

  const announced = await announceChangelog(client, input, "github.commits_announced", `commit ${latest.sha.slice(0, 7)}`);
  if (announced > 0 || client.guilds.cache.size === 0) {
    await setKV(LAST_COMMIT_KEY, latest.sha).catch((): null => null);
  }
  return announced > 0;
}

/**
 * Checks the configured release source for a new release and announces it in
 * every guild that has a #changelogs channel. Baselines silently on first run
 * so old releases are not spammed. Dedup is enforced both by the stored
 * last-tag KV and by the announcement dedupKey (version+title).
 */
export async function checkForNewRelease(client: Client): Promise<boolean> {
  if (checking) return false;
  checking = true;
  try {
    const lastCheck = Number(await getKV<number>(LAST_CHECK_KEY)) || 0;
    if (Date.now() - lastCheck < checkIntervalMs()) return false;
    await setKV(LAST_CHECK_KEY, Date.now()).catch((): null => null);

    if (!releasesConfigured()) return false;
    const release = await fetchConfiguredRelease();
    if (!release) {
      techLog("WARNING", "release.fetch_failed", "Configured release source returned no release.");
      return false;
    }

    const tag = release.tag || release.name;
    const lastTag = await getKV<string>(LAST_TAG_KEY);
    if (!lastTag) {
      // First run — baseline without announcing.
      await setKV(LAST_TAG_KEY, tag).catch((): null => null);
      techLog("INFO", "release.baseline", `Baseline release set to ${tag}`);
      return false;
    }
    if (tag === lastTag) return false;

    const input = releaseToInput(release);
    const announced = await announceChangelog(client, input, "release.announced", `release ${tag}`);
    if (announced > 0 || client.guilds.cache.size === 0) {
      await setKV(LAST_TAG_KEY, tag).catch((): null => null);
    }
    return announced > 0;
  } catch (err) {
    techLog("ERROR", "release.check_failed", String(err));
    return false;
  } finally {
    checking = false;
  }
}

/** Announces a GitHub `push` webhook payload instantly (no polling delay).
 *  Only reacts to pushes on the repository's default branch. */
export async function announceGithubPush(client: Client, payload: any): Promise<number> {
  try {
    const repo = payload?.repository;
    const fullName = String(repo?.full_name ?? "");
    const defaultBranch = String(repo?.default_branch ?? "main");
    const ref = String(payload?.ref ?? "");
    if (!fullName || ref !== `refs/heads/${defaultBranch}`) return 0;

    const rawCommits: any[] = Array.isArray(payload?.commits) ? payload.commits : [];
    if (rawCommits.length === 0) return 0;

    const commits: GithubCommit[] = rawCommits
      .map((c) => ({
        sha: String(c?.id ?? ""),
        message: String(c?.message ?? "").split("\n")[0].trim(),
        htmlUrl: String(c?.url ?? ""),
        date: String(c?.timestamp ?? ""),
      }))
      .filter((c) => c.sha && c.message);
    if (commits.length === 0) return 0;
    // Order oldest -> newest by timestamp (fall back to payload order).
    commits.sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());
    const latest = commits[commits.length - 1];
    const shown = commits.slice(-15);
    const items = shown.map((c) => `${c.message} — \`${c.sha.slice(0, 7)}\``);
    const input: ChangelogInput = {
      version: `${defaultBranch}@${latest.sha.slice(0, 7)}`,
      title: shown.length === 1 ? shown[0].message.slice(0, 200) : `HARDYX Update — ${shown.length} commits`,
      date: latest.date ? new Date(latest.date).toISOString().slice(0, 10) : "",
      sections: [{ category: "Changed", items }],
      source: `github:${latest.htmlUrl || `https://github.com/${fullName}/commits`}`,
    };

    const announced = await announceChangelog(client, input, "github.hook_announced", `push ${latest.sha.slice(0, 7)}`);
    if (announced > 0 || client.guilds.cache.size === 0) {
      await setKV(LAST_COMMIT_KEY, latest.sha).catch((): null => null);
    }
    return announced;
  } catch (err) {
    techLog("ERROR", "github.hook_failed", String(err));
    return 0;
  }
}

// In-flight guard — GitHub fires release.created/released/published nearly
// simultaneously; without this all three would pass the lastTag dedup check
// before any of them writes it back.
const pendingReleases = new Set<string>();

/** Announces a GitHub `release` webhook payload instantly. */
export async function announceGithubRelease(client: Client, release: any): Promise<number> {
  try {
    if (!release) {
      techLog("WARNING", "github.hook_release_empty", "Release event had no release payload");
      return 0;
    }
    if (release.draft || release.prerelease) {
      techLog("INFO", "github.release_skipped", `Release ${release.tag_name ?? "?"} skipped (draft=${Boolean(release.draft)} prerelease=${Boolean(release.prerelease)})`);
      return 0;
    }
    const tag = String(release.tag_name ?? "");
    if (!tag) {
      techLog("WARNING", "github.release_no_tag", "Release event had no tag_name");
      return 0;
    }

    if (pendingReleases.has(tag)) {
      techLog("INFO", "github.release_inflight", `Release ${tag} announcement already in flight — skipped`);
      return 0;
    }
    pendingReleases.add(tag);
    try {
      const lastTag = await getKV<string>(LAST_TAG_KEY);
      if (tag === lastTag) {
        techLog("INFO", "github.release_dedup", `Release ${tag} already announced (lastTag match) — skipped`);
        return 0;
      }

      const fake: GithubRelease = {
        tag,
        name: String(release.name ?? release.tag_name ?? ""),
        publishedAt: String(release.published_at ?? ""),
        htmlUrl: String(release.html_url ?? ""),
        body: String(release.body ?? ""),
      };
      const announced = await announceChangelog(client, releaseToInput(fake), "github.hook_release", `release ${tag}`);
      if (announced > 0 || client.guilds.cache.size === 0) {
        await setKV(LAST_TAG_KEY, tag).catch((): null => null);
      }
      return announced;
    } finally {
      pendingReleases.delete(tag);
    }
  } catch (err) {
    techLog("ERROR", "github.hook_release_failed", String(err));
    return 0;
  }
}

/** Runs both the release check and the commit watcher (shared interval gate). */
async function checkAll(client: Client): Promise<void> {
  await checkForNewRelease(client).catch((): false => false);
  await checkForNewCommits(client).catch((): false => false);
}

/** Starts the periodic GitHub checker (interval via HARDYX_GITHUB_POLL_MINUTES, default 5 min). */
export function startReleaseChecker(client: Client): void {
  if (timer) return;
  if (!releasesConfigured()) {
    techLog("INFO", "release.disabled", "No release source configured (HARDYX_RELEASE_REPO / HARDYX_GITHUB_REPO / HARDYX_RELEASE_FEED_URL).");
    return;
  }
  timer = setInterval(() => void checkAll(client), checkIntervalMs());
  timer.unref?.();
  // First check shortly after startup.
  setTimeout(() => void checkAll(client), 60_000).unref?.();
}
