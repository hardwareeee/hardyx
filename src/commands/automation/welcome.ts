import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

const VARIABLES = "{user}, {username}, {server}, {memberCount}";

export default new Command({
  name: "welcome",
  description: "Configure welcome messages.",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  options: [
    {
      name: "setup", description: "Enable welcome messages", type: 1, options: [
        { name: "channel", description: "Channel for welcome messages", type: 7, required: true },
        { name: "message", description: `Welcome message. Variables: ${VARIABLES}`, type: 3, required: false },
      ],
    },
    { name: "disable", description: "Disable welcome messages", type: 1 },
    { name: "config", description: "Show welcome configuration", type: 1 },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();
    const config = await getGuildConfig(guild.id);
    config.welcome ??= { enabled: false, message: "Welcome {user} to **{server}**!" };

    if (sub === "disable") {
      config.welcome.enabled = false;
      await saveGuildConfig(guild.id, config);
      return interaction.reply({ embeds: [createSuccessEmbed("Welcome Disabled", "Welcome messages are now off.")], flags: MessageFlags.Ephemeral });
    }
    if (sub === "config") {
      const w = config.welcome;
      const embed = createEmbed({
        color: HARDYX_COLORS.info, title: "Welcome Configuration",
        fields: [
          { name: "Enabled", value: String(w.enabled), inline: true },
          { name: "Channel", value: w.channelId ? `<#${w.channelId}>` : "*(not set)*", inline: true },
          { name: "Message", value: w.message.slice(0, 256), inline: false },
          { name: "Variables", value: VARIABLES, inline: false },
        ],
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    const channel = interaction.options.getChannel("channel", true);
    const message = interaction.options.getString("message");
    if (!(channel as any).isTextBased?.()) return interaction.reply({ embeds: [createErrorEmbed("Invalid Channel", "Choose a text channel.")], flags: MessageFlags.Ephemeral });
    config.welcome.enabled = true;
    config.welcome.channelId = channel.id;
    if (message) config.welcome.message = message.slice(0, 1000);
    await saveGuildConfig(guild.id, config);
    await interaction.reply({ embeds: [createSuccessEmbed("Welcome Enabled", `Welcome messages will be sent to <#${channel.id}>.`)], flags: MessageFlags.Ephemeral });
  },
});
