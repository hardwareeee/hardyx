# Security and deployment

This branch is for testing. Use a separate Discord application and a test guild before connecting an existing bot. Startup synchronizes global commands and removes old guild commands for that application.

- Use Node.js 24 and a dedicated database account restricted to the bot database. Back up existing data and validate migrations against a copy first. The npm override selects Mongoose 9.14.2 beyond the declared peer range of Typegoose 13.6.0. Test with your own database before upgrading.
- The invite requests zero permissions. Grant only the permissions needed by the enabled features. Place the bot above roles it should manage and below administrators. Review channel overrides on every automatic role. The bot cannot infer which private channels a custom role can access.
- Keep ticket transcripts, applications, bug reports and operator logs in restricted channels. Check permissions as a regular member. Never reuse staff roles for automation.
- Use only public sources for announcements. Keep secrets in the hosting environment. Rotate exposed credentials immediately. Removing a file does not erase Git history.
- Report sensitive issues privately to the maintainer via [support](https://hardwarewtf.dev). Do not post credentials, user data or unredacted logs in a public issue.

## Verification

Run `npm ci --ignore-scripts`, `npm run check` and `npm audit`. The command checks simulate denied access, not successful Discord operations. For database tests, start an isolated MongoDB on 127.0.0.1:28147 and run `node tests/concurrency.cjs --mongo` after building. This creates and drops a randomly named test database.

Before release, verify command sync, role hierarchy, tickets and transcript visibility, review moderation, giveaway completion, poll expiry and raid recovery in a test guild. Verify persistence after restarting and test failed Discord requests. A timer-based lockdown may require manual recovery after a restart.
