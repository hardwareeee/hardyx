import { getModelForClass, index, prop } from "@typegoose/typegoose";

/** Per-execution command usage record (no command arguments are stored). */
@index({ command: 1, createdAt: -1 })
@index({ createdAt: -1 })
class CommandStat {
  @prop({ required: true }) command!: string;
  @prop({ required: true }) userId!: string;
  @prop({ default: "" }) guildId!: string;
  @prop({ default: true }) success!: boolean;
  @prop({ default: 0 }) durationMs!: number;
  @prop({ default: Date.now }) createdAt!: Date;
}

export default getModelForClass(CommandStat);
