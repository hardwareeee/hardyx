import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

const VARIABLES = "{user}, {username}, {server}, {memberCount}";

export default new Command({
  name: "goodbye",
  description: "Configure goodbye messages.",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  options: [
    {
      name: "setup", description: "Enable goodbye messages", type: 1, options: [
        { name: "channel", description: "Channel for goodbye messages", type: 7, required: true },
        { name: "message", description: `Goodbye message. Variables: ${VARIABLES}`, type: 3, required: false },
      ],
    },
    { name: "disable", description: "Disable goodbye messages", type: 1 },
    { name: "config", description: "Show goodbye configuration", type: 1 },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();
    const config = await getGuildConfig(guild.id);
    config.goodbye ??= { enabled: false, message: "Goodbye {user} from **{server}**." };

    if (sub === "disable") {
      config.goodbye.enabled = false;
      await saveGuildConfig(guild.id, config);
      return interaction.reply({ embeds: [createSuccessEmbed("Goodbye Disabled", "Goodbye messages are now off.")], flags: MessageFlags.Ephemeral });
    }
    if (sub === "config") {
      const g = config.goodbye;
      const embed = createEmbed({
        color: HARDYX_COLORS.info, title: "Goodbye Configuration",
        fields: [
          { name: "Enabled", value: String(g.enabled), inline: true },
          { name: "Channel", value: g.channelId ? `<#${g.channelId}>` : "*(not set)*", inline: true },
          { name: "Message", value: g.message.slice(0, 256), inline: false },
          { name: "Variables", value: VARIABLES, inline: false },
        ],
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    const channel = interaction.options.getChannel("channel", true);
    const message = interaction.options.getString("message");
    if (!(channel as any).isTextBased?.()) return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel", "Choose a text channel.")], flags: MessageFlags.Ephemeral });
    config.goodbye.enabled = true;
    config.goodbye.channelId = channel.id;
    if (message) config.goodbye.message = message.slice(0, 1000);
    await saveGuildConfig(guild.id, config);
    await interaction.reply({ embeds: [createSuccessEmbed("Goodbye Enabled", `Goodbye messages will be sent to <#${channel.id}>.`)], flags: MessageFlags.Ephemeral });
  },
});
