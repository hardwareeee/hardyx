const assert = require("node:assert/strict");
const { ExtendedClient } = require("../dist/src/structures/Client");
const { validateCommand } = require("../dist/src/services/commands");
const Interaction = require("../dist/src/events/interactionCreate").default;
const { InteractionType, PermissionsBitField } = require("discord.js");
const client = new ExtendedClient({ intents: [] });
function validateOptions(options = []) {
  assert.ok(options.length <= 25);
  assert.equal(new Set(options.map(o => o.name)).size, options.length);
  let optional = false;
  for (const opt of options) {
    assert.ok(!optional || !opt.required, opt.name);
    optional ||= !opt.required;
    assert.ok(opt.description?.length <= 100 && opt.name.length <= 32);
    validateOptions(opt.options);
  }
}
async function run() {
  await client.registerModules();
  await client.registerEvents("../events");
  assert.ok(client.events.has("clientReady"));
  assert.equal(client.commands.size, 59);
  let checked = 0;
  for (const [name, cmd] of client.commands) {
    assert.equal(validateCommand(cmd, checked), null);
    validateOptions(cmd.options);
    if (!cmd.defaultMemberPermissions && !cmd.ownerOnly) continue;
    let ran = false, response;
    const mock = { commands: new Map([[name, { ...cmd, run: () => { ran = true; } }]]) };
    await new Interaction().run(mock, {
      type: InteractionType.ApplicationCommand, guildId: "test", guild: {}, user: { id: "test-user" },
      commandName: name, memberPermissions: new PermissionsBitField(),
      isButton: () => false, isModalSubmit: () => false, inCachedGuild: () => true,
      reply: async payload => { response = payload; },
    });
    assert.equal(ran, false, name);
    assert.match(response.embeds[0].data.title, /Missing Permission|Owner Only/);
    checked++;
  }
  assert.ok(checked >= 36);
  console.log(client.commands.size, "command definitions,", client.events.size, "events,", checked, "denial checks");
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => client.destroy());
