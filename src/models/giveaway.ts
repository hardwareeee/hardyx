import mongoose from "mongoose";
import { getModelForClass, index, modelOptions, prop, Severity } from "@typegoose/typegoose";

@index({ guildId: 1, ended: 1 })
@modelOptions({ options: { allowMixed: Severity.ALLOW } })
class Giveaway {
  @prop({ required: true }) guildId!: string;
  @prop({ required: true }) messageId!: string;
  @prop({ required: true }) channelId!: string;
  @prop({ required: true }) prize!: string;
  @prop({ default: 1 }) winners!: number;
  @prop({ required: true }) endsAt!: number;
  @prop({ type: () => [String], default: [] }) participants!: string[];
  @prop({ default: false }) ended!: boolean;
  @prop({ required: true }) hostId!: string;
  @prop({ type: mongoose.Schema.Types.Mixed }) winnerIds?: string[];
  @prop({ default: Date.now }) createdAt!: Date;
}

export default getModelForClass(Giveaway);
