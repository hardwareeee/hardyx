import { canDelegate } from "../../guards/roles";
import { GuildMember, MessageFlags, PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { canModerate } from "../../utils/helpers";
import { createEmbed, createErrorEmbed, createModerationEmbed, embedWithUser, HARDYX_COLORS } from "../../utils/embeds";
import { recordModAction } from "../../services/moderation";
import { isBotOwner } from "../../guards/owner";

export default new Command({
  name: "role",
  description: "Add or remove a role from a member.",
  defaultMemberPermissions: PermissionFlagsBits.ManageRoles,
  guildOnly: true,
  options: [
    {
      name: "add", description: "Add a role to a member", type: 1, options: [
        { name: "user", description: "Member", type: 6, required: true },
        { name: "role", description: "Role", type: 8, required: true },
        { name: "reason", description: "Reason", type: 3, required: false },
      ],
    },
    {
      name: "remove", description: "Remove a role from a member", type: 1, options: [
        { name: "user", description: "Member", type: 6, required: true },
        { name: "role", description: "Role", type: 8, required: true },
        { name: "reason", description: "Reason", type: 3, required: false },
      ],
    },
  ],
  run: async ({ interaction }) => {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ embeds: [createErrorEmbed("Server Only")], flags: MessageFlags.Ephemeral });
    const sub = interaction.options.getSubcommand() as "add" | "remove";
    const targetUser = interaction.options.getUser("user", true);
    const role = interaction.options.getRole("role", true) as import("discord.js").Role;
    const reason = interaction.options.getString("reason") || "No reason provided";

    if (role.managed || role.id === guild.roles.everyone.id) {
      return interaction.reply({ embeds: [createErrorEmbed("Invalid Role", "That role cannot be managed by HARDYX.")], flags: MessageFlags.Ephemeral });
    }
    if (role.comparePositionTo(guild.members.me!.roles.highest) >= 0) {
      return interaction.reply({ embeds: [createErrorEmbed("Role Too High", "That role is at or above HARDYX's highest role.")], flags: MessageFlags.Ephemeral });
    }
    if (isBotOwner(targetUser.id)) return interaction.reply({ embeds: [createErrorEmbed("Protected", "The HARDYX owner cannot be moderated.")], flags: MessageFlags.Ephemeral });

    const member = (await guild.members.fetch(targetUser.id).catch((): null => null)) as GuildMember | null;
    const check = await canModerate(interaction.member as GuildMember, member, PermissionFlagsBits.ManageRoles, guild.members.me, guild.ownerId);
    if (!check.ok) return interaction.reply({ embeds: [createErrorEmbed("Role Action Failed", check.error!)], flags: MessageFlags.Ephemeral });
    if (!canDelegate(role, interaction.member)) {
      return interaction.reply({ embeds: [createErrorEmbed("Role Too High", "You cannot manage a role outside your own permissions.")], flags: MessageFlags.Ephemeral });
    }

    try {
      if (sub === "add") await member!.roles.add(role.id, `By ${interaction.user.tag}: ${reason}`);
      else await member!.roles.remove(role.id, `By ${interaction.user.tag}: ${reason}`);
    } catch {
      return interaction.reply({ embeds: [createErrorEmbed("Role Action Failed", "Discord rejected this action.")], flags: MessageFlags.Ephemeral });
    }

    await recordModAction({
      guild, moderator: interaction.user, target: member!.user,
      action: sub === "add" ? "role add" : "role remove", reason,
      extraFields: [{ name: "Role", value: `<@&${role.id}> (${role.name})`, inline: true }],
    });

    const embed = createModerationEmbed(sub === "add" ? "Role Added" : "Role Removed", `**${role.name}** was ${sub === "add" ? "added to" : "removed from"} **${member!.user.tag}**.\nReason: ${reason}`);
    embedWithUser(embed, member!.user);
    await interaction.reply({ embeds: [embed] });
  },
});
