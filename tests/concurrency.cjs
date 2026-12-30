// Run after npm run build. Only an isolated local test database can be used.
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const mongo = process.argv.includes("--mongo");
delete process.env.MONGODB_TOKEN;
const db = require("../dist/src/services/data");
const { recordPollVote } = require("../dist/src/services/polls");
const users = Array.from({ length: 50 }, (_, i) => String(i + 1));
const parallel = fn => Promise.all(users.map(fn));
async function run() {
  if (mongo) {
    const uri = "mongodb://127.0.0.1:28147/hardyx_test_" + require("crypto").randomUUID().replaceAll("-", "");
    process.env.MONGODB_TOKEN = uri;
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  }
  const guildId = "test";
  const channelId = "channel";
  const stale = await db.getGuildConfig(guildId);
  const ids = await parallel(() => db.nextCaseId(guildId));
  assert.deepEqual(ids.sort((a,b) => a-b), users.map(Number));
  await db.saveGuildConfig(guildId, stale);
  assert.equal(await db.nextCaseId(guildId), 51);
  assert.equal(await db.nextCaseId("other"), 1);
  await db.createTicket({ guildId, channelId, ownerId: "owner" });
  assert.equal((await parallel(id => db.claimOpenTicket(channelId, id))).filter(Boolean).length, 1);
  await db.createGiveaway({ guildId, channelId, messageId: "g", hostId: "host", prize: "test", winners: 1, endsAt: Date.now()+60000 });
  assert.ok((await parallel(id => db.joinGiveaway("g", id))).every(Boolean));
  assert.equal(await db.joinGiveaway("g","1"), false);
  assert.equal((await db.getGiveawayByMessage("g")).participants.length, 50);
  await db.createPoll({ guildId, channelId, messageId: "p", authorId: "author", question: "test", options: ["a","b"], endsAt: 0 });
  assert.ok((await parallel(id => recordPollVote("p", 0, id))).every(v => v.ok));
  await parallel(id => recordPollVote("p", Number(id)%2, id));
  const { votes } = await db.getPollByMessage("p");
  assert.deepEqual(Object.values(votes).map(v => v.length), [25,25]);
  assert.equal(new Set(Object.values(votes).flat()).size, 50);
  assert.equal((await recordPollVote("p", 2, "1")).ok, false);
  await db.updatePoll("p", { endsAt: Date.now()-1 });
  assert.equal((await recordPollVote("p", 1, "1")).ok, false);
  console.log(mongo ? "MongoDB" : "Memory", "passed: case IDs, ticket claims, giveaway joins, poll voting");
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (mongo && mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
