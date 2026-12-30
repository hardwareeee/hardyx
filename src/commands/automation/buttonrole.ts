import { canPost } from "../../guards/channel";
import { canConfigureRole } from "../../guards/roles";
import { randomUUID } from "crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createInfoEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

const BUTTON_STYLES: Record<string, ButtonStyle> = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
};

export default new Command({
  name: "buttonrole",
  description: "Create a button that toggles a role.",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageRoles,
  options: [
    { name: "role", description: "Role to toggle", type: 8, required: false },
    { name: "label", description: "Button label", type: 3, required: false },
    { name: "channel", description: "Channel to post the button (default: current)", type: 7, required: false },
    { name: "emoji", description: "Button emoji (optional)", type: 3, required: false },
    { name: "style", description: "Button color", type: 3, required: false, choices: [
      { name: "Primary (blurple)", value: "primary" }, { name: "Secondary (grey)", value: "secondary" },
      { name: "Success (green)", value: "success" }, { name: "Danger (red)", value: "danger" },
    ]},
    { name: "message", description: "Existing message ID/link to attach the button to", type: 3, required: false },
    { name: "description", description: "Embed description for a new panel", type: 3, required: false },
    { name: "action", description: "List configured button roles", type: 3, required: false, choices: [{ name: "List", value: "list" }] },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const action = interaction.options.getString("action");
    const config = await getGuildConfig(guild.id);
    config.buttonRoles ??= [];

    if (action === "list") {
      const lines = config.buttonRoles.map((b) => `**${b.label}** → <@&${b.roleId}> (msg ${b.messageId})`);
      const embed = createEmbed({ color: HARDYX_COLORS.info, title: "Button Roles", description: lines.length ? lines.join("\n") : "No button roles configured." });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    const role = interaction.options.getRole("role");
    const label = interaction.options.getString("label")?.slice(0, 80);
    if (!role || !label) return interaction.reply({ embeds: [createErrorEmbed("Provide a role and label")], flags: MessageFlags.Ephemeral });
    const emoji = interaction.options.getString("emoji");
    const style = BUTTON_STYLES[interaction.options.getString("style") || "primary"] ?? ButtonStyle.Primary;
    const channel = interaction.options.getChannel("channel") ?? interaction.channel;

    if (!canConfigureRole(guild.roles.cache.get(role.id), interaction.member, config)) {
      return interaction.reply({ embeds: [createErrorEmbed("Invalid Role", "Choose an assignable role below HARDYX's highest role.")], flags: MessageFlags.Ephemeral });
    }
    if (!channel || !canPost(interaction.member, channel.id)) return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel")], flags: MessageFlags.Ephemeral });

    const id = randomUUID().slice(0, 8);
    const messageIdOpt = interaction.options.getString("message");
    const messageId = messageIdOpt ? messageIdOpt.split("/").filter(Boolean).pop() : null;

    const button = new ButtonBuilder().setCustomId(`role:toggle:${id}`).setLabel(label).setStyle(style);
    if (emoji) button.setEmoji(emoji);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button);

    try {
      let targetMessageId = messageId;
      if (targetMessageId) {
        const msg = await (channel as any).messages.fetch(targetMessageId);
        const comps = [...(msg.components ?? []), row];
        await msg.edit({ components: comps.slice(-5) as any });
      } else {
        const desc = interaction.options.getString("description") || `Click the button to toggle the **${role.name}** role.`;
        const msg = await (channel as any).send({
          embeds: [createEmbed({ color: HARDYX_COLORS.general, title: "Role Selection", description: desc })],
          components: [row],
        });
        targetMessageId = msg.id;
      }
      config.buttonRoles.push({ id, messageId: targetMessageId!, label, emoji: emoji ?? undefined, roleId: role.id, style: style });
      await saveGuildConfig(guild.id, config);
      await interaction.reply({ embeds: [createSuccessEmbed("Button Role Created", `Button **${label}** now toggles **${role.name}**.`)], flags: MessageFlags.Ephemeral });
    } catch {
      await interaction.reply({ embeds: [createErrorEmbed("Failed", "Could not post the button. Check the message ID and my permissions.")], flags: MessageFlags.Ephemeral });
    }
  },
});
