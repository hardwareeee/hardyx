import { canConfigureRole } from "../../guards/roles";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, saveGuildConfig } from "../../services/data";

export default new Command({
  name: "autorole",
  description: "Manage automatic roles for new members.",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageRoles,
  options: [
    { name: "action", description: "Action", type: 3, required: true, choices: [
      { name: "Add Role", value: "add" }, { name: "Remove Role", value: "remove" },
      { name: "Enable", value: "enable" }, { name: "Disable", value: "disable" }, { name: "List", value: "list" },
    ]},
    { name: "role", description: "Role (for add/remove)", type: 8, required: false },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild!;
    const action = interaction.options.getString("action", true);
    const config = await getGuildConfig(guild.id);
    config.autorole ??= { enabled: false, roleIds: [] };

    if (action === "list") {
      const roles = config.autorole.roleIds.map((id) => `<@&${id}>`).join(", ") || "*(none)*";
      const embed = createEmbed({ color: HARDYX_COLORS.info, title: "Autorole Configuration", fields: [
        { name: "Enabled", value: String(config.autorole.enabled), inline: true },
        { name: "Roles", value: roles, inline: false },
      ]});
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
    if (action === "enable" || action === "disable") {
      config.autorole.enabled = action === "enable";
      await saveGuildConfig(guild.id, config);
      return interaction.reply({ embeds: [createSuccessEmbed(`Autorole ${action === "enable" ? "Enabled" : "Disabled"}`, "Automatic role assignment updated.")], flags: MessageFlags.Ephemeral });
    }

    const role = interaction.options.getRole("role");
    if (!role) return interaction.reply({ embeds: [createErrorEmbed("Missing Role", "Provide a role.")], flags: MessageFlags.Ephemeral });
    if (action === "add" && !canConfigureRole(guild.roles.cache.get(role.id), interaction.member, config)) {
      return interaction.reply({ embeds: [createErrorEmbed("Invalid Role", "Choose a regular assignable role.")], flags: MessageFlags.Ephemeral });
    }
    if (action === "add" && (role as any).comparePositionTo(guild.members.me!.roles.highest) >= 0) {
      return interaction.reply({ embeds: [createErrorEmbed("Role Too High", "That role is above HARDYX's highest role.")], flags: MessageFlags.Ephemeral });
    }

    if (action === "add") {
      if (!config.autorole.roleIds.includes(role.id)) config.autorole.roleIds.push(role.id);
    } else {
      config.autorole.roleIds = config.autorole.roleIds.filter((id) => id !== role.id);
    }
    await saveGuildConfig(guild.id, config);
    await interaction.reply({ embeds: [createSuccessEmbed("Autorole Updated", `**${role.name}** ${action === "add" ? "added to" : "removed from"} the autorole list.`)], flags: MessageFlags.Ephemeral });
  },
});
