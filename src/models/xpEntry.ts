import { getModelForClass, index, prop } from "@typegoose/typegoose";

@index({ guildId: 1, userId: 1 }, { unique: true })
class XpEntry {
  @prop({ required: true }) guildId!: string;
  @prop({ required: true }) userId!: string;
  @prop({ default: 0 }) xp!: number;
  @prop({ default: 1 }) level!: number;
  @prop({ default: 0 }) messages!: number;
  @prop({ default: 0 }) lastMessageAt!: number;
}

export default getModelForClass(XpEntry);
