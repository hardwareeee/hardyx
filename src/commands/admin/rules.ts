import { MessageFlags, PermissionFlagsBits, TextChannel } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createSuccessEmbed, createWarningEmbed, HARDYX_COLORS, sanitizeContent, truncate } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";
import { audit } from "../../services/audit";
import { techLog } from "../../services/techlog";

function isTextChannel(ch: unknown): ch is TextChannel {
  return !!ch && typeof (ch as any).isTextBased === "function" && (ch as any).isTextBased() && "send" in (ch as object);
}

/** Builds the public rules panel embed (server icon + per-rule emoji). */
export function rulesPanelEmbed(guild: import("discord.js").Guild, rules: { text: string; emoji: string }[]) {
  const icon = guild.iconURL({ size: 256 }) ?? undefined;
  const list = rules.length
    ? rules.map((r, i) => `${i + 1}. ${r.emoji || "▫️"} ${sanitizeContent(r.text)}`).join("\n")
    : "*No rules configured yet.*";
  return createEmbed({
    color: HARDYX_COLORS.general,
    title: `📜 ${guild.name} — Server Rules`,
    description: `${list}\n\nReact with ✅ to acknowledge that you have read and agree to these rules.`,
    author: { name: guild.name, iconURL: icon },
    thumbnail: icon,
    footer: "HARDYX Rules",
  });
}

/** Creates or updates the persistent rules panel message. */
export async function refreshRulesPanel(guild: import("discord.js").Guild): Promise<boolean> {
  const config = await getGuildConfig(guild.id);
  const rulesCfg = config.rules;
  if (!rulesCfg?.channelId) return false;
  const channel = guild.channels.cache.get(rulesCfg.channelId);
  if (!isTextChannel(channel)) return false;
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has("SendMessages") || !perms?.has("EmbedLinks")) return false;

  const embed = rulesPanelEmbed(guild, rulesCfg.rules ?? []);
  if (rulesCfg.messageId) {
    const msg = await channel.messages.fetch(rulesCfg.messageId).catch((): null => null);
    if (msg) {
      await msg.edit({ embeds: [embed] }).catch((): null => null);
      return true;
    }
  }
  const msg = await channel.send({ embeds: [embed] });
  // Pre-react so members only have to click ✅ to acknowledge.
  await msg.react("✅").catch((): null => null);
  config.rules = { ...(config.rules ?? { rules: [] }), messageId: msg.id, channelId: channel.id };
  await saveGuildConfig(guild.id, config);
  techLog("INFO", "rules.panel", `Rules panel ${rulesCfg.messageId ? "updated" : "created"} in guild ${guild.id}`, { channel: channel.id });
  return true;
}

export default new Command({
  name: "rules",
  description: "Manage the server rules panel (Manage Messages).",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageMessages,
  options: [
    {
      name: "channel", description: "Set the channel for the rules panel", type: 1, options: [
        { name: "channel", description: "Rules channel (default: current)", type: 7, required: false },
      ],
    },
    {
      name: "add", description: "Add a rule to the panel", type: 1, options: [
        { name: "rule", description: "The rule text", type: 3, required: true },
        { name: "emoji", description: "Emoji shown next to the rule (default: 📌)", type: 3, required: false },
      ],
    },
    {
      name: "remove", description: "Remove a rule by its number", type: 1, options: [
        { name: "index", description: "Rule number (see /rules list)", type: 4, required: true },
      ],
    },
    { name: "list", description: "List all configured rules", type: 1 },
    { name: "panel", description: "Repost/refresh the rules panel in the configured channel", type: 1 },
    { name: "clear", description: "Remove ALL rules", type: 1 },
  ],
  run: async ({ interaction, client }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();
    const config = await getGuildConfig(guild.id);
    config.rules ??= { rules: [] };

    if (sub === "channel") {
      const ch = (interaction.options.getChannel("channel") ?? interaction.channel) as any;
      if (!isTextChannel(ch)) {
        return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel", "Choose a text channel.")], flags: MessageFlags.Ephemeral });
      }
      config.rules.channelId = ch.id;
      config.rules.messageId = undefined;
      await saveGuildConfig(guild.id, config);
      await audit(client, { action: "rules.channel", ownerId: interaction.user.id, guildId: guild.id, details: `<#${ch.id}>` });
      const ok = await refreshRulesPanel(guild);
      return interaction.reply({
        embeds: [ok
          ? createSuccessEmbed("Rules Channel Set", `Rules panel posted in <#${ch.id}>.`)
          : createWarningEmbed("Channel Set", `Rules channel set to <#${ch.id}>, but the panel could not be posted — check HARDYX permissions (Send Messages + Embed Links).`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === "add") {
      const text = interaction.options.getString("rule", true).trim();
      const emoji = (interaction.options.getString("emoji") ?? "📌").trim() || "📌";
      if (!text) return interaction.reply({ embeds: [createErrorEmbed("Empty Rule", "Rule text cannot be empty.")], flags: MessageFlags.Ephemeral });
      config.rules.rules.push({ text: truncate(text, 500), emoji: truncate(emoji, 64) });
      await saveGuildConfig(guild.id, config);
      await refreshRulesPanel(guild).catch((): boolean => false);
      await audit(client, { action: "rules.add", ownerId: interaction.user.id, guildId: guild.id, details: text.slice(0, 150) });
      return interaction.reply({ embeds: [createSuccessEmbed("Rule Added", `Rule #${config.rules.rules.length} added. The panel was updated.`)], flags: MessageFlags.Ephemeral });
    }

    if (sub === "remove") {
      const idx = interaction.options.getInteger("index", true);
      const rules = config.rules.rules;
      if (idx < 1 || idx > rules.length) {
        return interaction.reply({ embeds: [createErrorEmbed("Invalid Index", `Use a number between 1 and ${rules.length}.`)], flags: MessageFlags.Ephemeral });
      }
      const removed = rules.splice(idx - 1, 1)[0];
      await saveGuildConfig(guild.id, config);
      await refreshRulesPanel(guild).catch((): boolean => false);
      await audit(client, { action: "rules.remove", ownerId: interaction.user.id, guildId: guild.id, details: `#${idx} ${removed.text.slice(0, 100)}` });
      return interaction.reply({ embeds: [createSuccessEmbed("Rule Removed", `Removed rule #${idx}: ${truncate(removed.text, 100)}`)], flags: MessageFlags.Ephemeral });
    }

    if (sub === "list") {
      const rules = config.rules.rules;
      const embed = createEmbed({
        color: HARDYX_COLORS.info,
        title: `📜 Rules — ${guild.name} (${rules.length})`,
        description: rules.length
          ? rules.map((r, i) => `**${i + 1}.** ${r.emoji || "▫️"} ${sanitizeContent(r.text)}`).join("\n")
          : "No rules configured yet. Use `/rules add` to add one.",
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === "clear") {
      config.rules.rules = [];
      await saveGuildConfig(guild.id, config);
      await refreshRulesPanel(guild).catch((): boolean => false);
      await audit(client, { action: "rules.clear", ownerId: interaction.user.id, guildId: guild.id });
      return interaction.reply({ embeds: [createSuccessEmbed("Rules Cleared", "All rules were removed and the panel updated.")], flags: MessageFlags.Ephemeral });
    }

    // panel
    if (!config.rules.channelId) {
      return interaction.reply({ embeds: [createErrorEmbed("No Channel", "Set a rules channel first with `/rules channel`.")], flags: MessageFlags.Ephemeral });
    }
    const ok = await refreshRulesPanel(guild);
    return interaction.reply({
      embeds: [ok
        ? createSuccessEmbed("Panel Updated", "The rules panel was refreshed.")
        : createErrorEmbed("Panel Failed", "Could not update the panel — check the channel and HARDYX permissions.")],
      flags: MessageFlags.Ephemeral,
    });
  },
});
