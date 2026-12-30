# HARDYX changelog

## 1.0.1

### Operator checklist

- Use Node.js 24 and run `npm ci --ignore-scripts`, then `npm run build` and `npm start`.
- Move owner IDs to `OWNER` (comma-separated). The bot no longer reads owner.json.
- Set `HARDYX_LOG_CHANNEL_ID` and `HARDYX_OWNER_LOG_CHANNEL_ID` to private channels. Without explicit channel IDs, technical and owner logs are no longer sent to Discord.
- Back up MongoDB and test on a staging database before upgrading. The driver now uses Mongoose 9.14.2. The npm override selects a patched version beyond Typegoose 13.6.0's declared Mongoose peer range.
- Only use public release sources. Signed push and release webhooks require the configured public repository. Commit messages and release notes can be announced across servers.

### Fixed

- Stop the changelog watcher at the last announced commit so older entries do not reappear.
- Restore emojis in bug reports and support buttons.
- Remove the broken server invite generated from a guild ID. The bot invitation remains available.
- Wait for nested event registration and use the current Discord clientReady event.
- Build Docker images from an explicit file list and pass secrets at runtime.

### Added

- [Support website](https://hardwarewtf.dev), setup template and regression tests for log routing, bot ownership and changelog selection.
