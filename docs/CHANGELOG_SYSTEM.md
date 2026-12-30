# HARDYX Changelog System

## Overview

HARDYX publishes announcements to `#changelogs` automatically — no commands
needed. Everything is configured via environment variables.

1. **GitHub commit watcher** — polls the configured repository every 5
   minutes and announces every new push to the default branch (commit
   messages become the changelog entries).
2. **GitHub release watcher** — announces newly published GitHub Releases
   (non-draft, non-prerelease) with their structured release notes.
3. **RSS/Atom feed override** — optional `HARDYX_RELEASE_FEED_URL` replaces
   the release source entirely.

## Configuration

```env
# Public GitHub repo in "owner/repo" format (no token needed for public repos)
HARDYX_RELEASE_REPO=your-org/hardyx
# Alias — either variable works
HARDYX_GITHUB_REPO=

# Optional: override with any RSS/Atom release feed URL
HARDYX_RELEASE_FEED_URL=

# Channel that receives the announcements (falls back to a #changelogs channel)
HARDYX_CHANGELOG_CHANNEL_ID=
```

Only set endpoints you control or trust — HARDYX sends no data to the
release source beyond the fetch request itself.

## Detection rules

- First run after configuration **baselines silently**: the current HEAD
  commit (`github:lastCommitSha` KV) and latest release tag
  (`release:lastTag` KV) are recorded without announcing, so existing
  history is never spammed.
- Commit announcements group all commits since the last seen SHA
  (oldest → newest, max 15 entries per post).
- Only a *different* tag/sha triggers an announcement — identical state is
  skipped.
- Drafts and prereleases are ignored (GitHub API).
- Checks run every 5 min — far below GitHub's 60 req/hour unauthenticated
  limit. A `release:lastCheck` KV timestamp prevents overlapping polls.
- If the source is unreachable, a `release.fetch_failed` warning is written
  to `#hardyx-logs` and the bot continues normally.

## Duplicate prevention

Two layers:

1. `release:lastTag` / `github:lastCommitSha` KV — the same release or
   commit is never announced twice, even across restarts.
2. Announcement `dedupKey = changelog:<version>:<title>` in the Announcement
   collection — a repeated publish of identical content returns the existing
   record instead of posting again.

Announcement history (version, title, timestamp, publish status, errors) is
stored in MongoDB.

## Changelog embed

Branded dark-blue embed containing: title, version/commit reference, date,
structured sections (**Added / Changed / Fixed / Security / Removed** for
releases; commit list for pushes), official source link, and a HARDYX
footer + timestamp.

## Troubleshooting

- **Nothing announced** — verify `HARDYX_RELEASE_REPO` format is
  `owner/repo` and that new commits were actually pushed. The first check
  after configuration only baselines; the *next* push is announced.
  Check `#hardyx-logs` for `github.*` / `release.*` events.
- **Private repo** — the public GitHub API cannot read private repos;
  use `HARDYX_RELEASE_FEED_URL` pointing at a feed you control.
