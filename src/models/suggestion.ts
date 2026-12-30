import { getModelForClass, index, prop } from "@typegoose/typegoose";

@index({ guildId: 1, status: 1 })
class Suggestion {
  @prop({ required: true }) guildId!: string;
  @prop({ required: true }) messageId!: string;
  @prop({ required: true }) channelId!: string;
  @prop({ required: true }) authorId!: string;
  @prop({ required: true }) content!: string;
  @prop({ default: "pending" }) status!: string;
  @prop({ default: "" }) reviewerId!: string;
  @prop({ default: 0 }) reviewedAt!: number;
  @prop({ default: Date.now }) createdAt!: Date;
}

export default getModelForClass(Suggestion);
