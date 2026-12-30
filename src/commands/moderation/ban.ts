import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { runMemberMod } from "./_shared";

export default new Command({
  name: "ban",
  description: "Ban a member from the server.",
  defaultMemberPermissions: PermissionFlagsBits.BanMembers,
  options: [
    { name: "user", description: "Member to ban", type: 6, required: true },
    { name: "reason", description: "Reason", type: 3, required: false },
    { name: "delete_days", description: "Delete their messages from the past N days (0-7)", type: 4, required: false, minValue: 0, maxValue: 7 },
  ],
  run: async ({ interaction }) => {
    const days = interaction.options.getInteger("delete_days") ?? 0;
    await runMemberMod(interaction, {
      permission: PermissionFlagsBits.BanMembers,
      botPermission: PermissionFlagsBits.BanMembers,
      action: "ban",
      successTitle: "Member Banned",
      failureTitle: "Ban Failed",
    }, async (member) => {
      await member.ban({ reason: `Banned by ${interaction.user.tag}: ${interaction.options.getString("reason") || "No reason"}`, deleteMessageSeconds: days * 86400 });
    }, [{ name: "Deleted Messages", value: `${days} day(s)`, inline: true }]);
  },
});
