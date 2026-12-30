import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { runMemberMod } from "./_shared";

export default new Command({
  name: "kick",
  description: "Kick a member from the server.",
  defaultMemberPermissions: PermissionFlagsBits.KickMembers,
  options: [
    { name: "user", description: "Member to kick", type: 6, required: true },
    { name: "reason", description: "Reason", type: 3, required: false },
  ],
  run: async ({ interaction }) => {
    await runMemberMod(interaction, {
      permission: PermissionFlagsBits.KickMembers,
      botPermission: PermissionFlagsBits.KickMembers,
      action: "kick",
      successTitle: "Member Kicked",
      failureTitle: "Kick Failed",
    }, async (member) => {
      await member.kick(`Kicked by ${interaction.user.tag}: ${interaction.options.getString("reason") || "No reason"}`);
    });
  },
});
