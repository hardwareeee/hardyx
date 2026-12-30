import { PermissionFlagsBits } from "discord.js";
import { Command } from "../../structures/Command";
import { runMemberMod } from "./_shared";

export default new Command({
  name: "nick",
  description: "Change or reset a member's nickname.",
  defaultMemberPermissions: PermissionFlagsBits.ManageNicknames,
  options: [
    { name: "user", description: "Member", type: 6, required: true },
    { name: "nickname", description: "New nickname (leave empty to reset)", type: 3, required: false },
    { name: "reason", description: "Reason", type: 3, required: false },
  ],
  run: async ({ interaction }) => {
    const nick = interaction.options.getString("nickname");
    await runMemberMod(interaction, {
      permission: PermissionFlagsBits.ManageNicknames,
      botPermission: PermissionFlagsBits.ManageNicknames,
      action: "nick",
      successTitle: "Nickname Updated",
      failureTitle: "Nick Failed",
    }, async (member) => {
      await member.setNickname(nick && nick.length ? nick.slice(0, 32) : null, `By ${interaction.user.tag}: ${interaction.options.getString("reason") || "No reason"}`);
    }, [{ name: "New Nickname", value: nick || "*(reset)*", inline: true }]);
  },
});
