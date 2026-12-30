import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { runMemberMod } from "./_shared";

export default new Command({
  name: "softban",
  description: "Ban a member and immediately unban them (deletes recent messages).",
  defaultMemberPermissions: PermissionFlagsBits.BanMembers,
  options: [
    { name: "user", description: "Member to softban", type: 6, required: true },
    { name: "reason", description: "Reason", type: 3, required: false },
  ],
  run: async ({ interaction }) => {
    await runMemberMod(interaction, {
      permission: PermissionFlagsBits.BanMembers,
      botPermission: PermissionFlagsBits.BanMembers,
      action: "softban",
      successTitle: "Member Softbanned",
      failureTitle: "Softban Failed",
    }, async (member) => {
      const reason = `Softbanned by ${interaction.user.tag}: ${interaction.options.getString("reason") || "No reason"}`;
      await member.ban({ reason, deleteMessageSeconds: 86400 });
      await member.guild.members.unban(member.id, "Softban completed").catch((): null => null);
    });
  },
});
