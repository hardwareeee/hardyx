import { canDelegate } from "../../guards/roles";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { createEmbed, createErrorEmbed, createSuccessEmbed, HARDYX_COLORS } from "../../utils/embeds";
import { getGuildConfig, updateGuildConfig } from "../../services/data";
import { audit } from "../../services/audit";

export default new Command({
  name: "staffrole",
  description: "Manage the staff role (bug reports, tickets, reviews, applications).",
  guildOnly: true,
  defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
  options: [
    { name: "set", description: "Set the staff role for this server", type: 1, options: [
      { name: "role", description: "The staff role", type: 8, required: true },
    ] },
    { name: "give", description: "Give the staff role to a member", type: 1, options: [
      { name: "user", description: "Member", type: 6, required: true },
    ] },
    { name: "remove", description: "Remove the staff role from a member", type: 1, options: [
      { name: "user", description: "Member", type: 6, required: true },
    ] },
    { name: "info", description: "Show the current staff role", type: 1 },
  ],
  run: async ({ interaction, client }) => {
    const guild = interaction.guild!;
    const sub = interaction.options.getSubcommand();

    if (sub === "set") {
      const role = interaction.options.getRole("role", true);
      if (!canDelegate(guild.roles.cache.get(role.id), interaction.member)) {
        return interaction.reply({ embeds: [createErrorEmbed("Invalid Staff Role")], flags: MessageFlags.Ephemeral });
      }
      await updateGuildConfig(guild.id, (c) => { c.staffRoleId = role.id; });
      await audit(client, { action: "staffrole.set", ownerId: interaction.user.id, guildId: guild.id, details: role.id });
      return interaction.reply({
        embeds: [createSuccessEmbed("Staff Role Set", `**${role.name}** is now the staff role. Its members can handle bug reports, tickets, reviews and applications.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const cfg = await getGuildConfig(guild.id);
    const staffRoleId = cfg.staffRoleId;
    const role = staffRoleId ? guild.roles.cache.get(staffRoleId) : null;

    if (sub === "info") {
      return interaction.reply({
        embeds: [createEmbed({
          color: HARDYX_COLORS.info,
          title: "Staff Role",
          description: role ? `Current staff role: ${role}` : "No staff role configured yet. Use `/staffrole set role:@Staff` first.",
        })],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!role) {
      return interaction.reply({ embeds: [createErrorEmbed("No Staff Role", "Set a staff role first with `/staffrole set role:@Staff`.")], flags: MessageFlags.Ephemeral });
    }

    const user = interaction.options.getUser("user", true);
    const member = await guild.members.fetch(user.id).catch((): null => null);
    if (!member) return interaction.reply({ embeds: [createErrorEmbed("Not Found", "That member is not in this server.")], flags: MessageFlags.Ephemeral });

    if (!canDelegate(role, interaction.member) || member.id === guild.ownerId ||
        (interaction.user.id !== guild.ownerId && member.roles.highest.comparePositionTo(interaction.member.roles.highest) >= 0)) {
      return interaction.reply({ embeds: [createErrorEmbed("Insufficient Role Permissions")], flags: MessageFlags.Ephemeral });
    }
    if (sub === "give") {
      if (member.roles.cache.has(role.id)) {
        return interaction.reply({ embeds: [createErrorEmbed("Already Has Role", `${user} already has ${role}.`)], flags: MessageFlags.Ephemeral });
      }
      await member.roles.add(role, `Staff role given by ${interaction.user.tag}`);
      await audit(client, { action: "staffrole.give", ownerId: interaction.user.id, guildId: guild.id, details: `${user.id} → ${role.id}` });
      return interaction.reply({ embeds: [createSuccessEmbed("Role Added", `Gave **${role.name}** to ${user}.`)], flags: MessageFlags.Ephemeral });
    }

    // remove
    if (!member.roles.cache.has(role.id)) {
      return interaction.reply({ embeds: [createErrorEmbed("No Role", `${user} does not have ${role}.`)], flags: MessageFlags.Ephemeral });
    }
    await member.roles.remove(role, `Staff role removed by ${interaction.user.tag}`);
    await audit(client, { action: "staffrole.remove", ownerId: interaction.user.id, guildId: guild.id, details: `${user.id} → ${role.id}` });
    return interaction.reply({ embeds: [createSuccessEmbed("Role Removed", `Removed **${role.name}** from ${user}.`)], flags: MessageFlags.Ephemeral });
  },
});
