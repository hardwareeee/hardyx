import { getModelForClass, index, prop } from "@typegoose/typegoose";

@index({ guildId: 1, ownerId: 1, closed: 1 })
class Ticket {
  @prop({ required: true }) guildId!: string;
  @prop({ required: true }) channelId!: string;
  @prop({ required: true }) ownerId!: string;
  @prop({ default: "" }) claimedBy!: string;
  @prop({ default: false }) closed!: boolean;
  @prop({ default: Date.now }) openedAt!: Date;
}

export default getModelForClass(Ticket);
