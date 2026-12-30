import { CommandInteraction } from "discord.js";
import emojis from "../utils/emojis";

export function isBotOwner(userId: string): boolean {
  const configured = (process.env.OWNER || "").split(",").map((id) => id.trim()).filter(Boolean);
  return configured.includes(userId);
}

export async function ownerCheck(interaction: CommandInteraction) {
  if (!isBotOwner(interaction.user.id)) {
    await interaction.reply({ content: `${emojis.error} | You can't use this.`, ephemeral: true });
    return false;
  }
  return true;
}
