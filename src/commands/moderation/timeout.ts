import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { runMemberMod } from "./_shared";

export default new Command({
  name: "timeout",
  description: "Timeout a member (up to 28 days).",
  defaultMemberPermissions: PermissionFlagsBits.ModerateMembers,
  options: [
    { name: "user", description: "Member", type: 6, required: true },
    { name: "minutes", description: "Duration in minutes (1-40320)", type: 4, required: true, minValue: 1, maxValue: 40320 },
    { name: "reason", description: "Reason", type: 3, required: false },
  ],
  run: async ({ interaction }) => {
    const minutes = interaction.options.getInteger("minutes", true);
    await runMemberMod(interaction, {
      permission: PermissionFlagsBits.ModerateMembers,
      botPermission: PermissionFlagsBits.ModerateMembers,
      action: "timeout",
      successTitle: "Member Timed Out",
      failureTitle: "Timeout Failed",
    }, async (member) => {
      await member.timeout(minutes * 60_000, `Timed out by ${interaction.user.tag}: ${interaction.options.getString("reason") || "No reason"}`);
    }, [{ name: "Duration", value: `${minutes} minute(s)`, inline: true }]);
  },
});
