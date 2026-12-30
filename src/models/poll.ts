import mongoose from "mongoose";
import { getModelForClass, modelOptions, prop, Severity } from "@typegoose/typegoose";

@modelOptions({ options: { allowMixed: Severity.ALLOW } })
class Poll {
  @prop({ required: true }) guildId!: string;
  @prop({ required: true }) messageId!: string;
  @prop({ required: true }) channelId!: string;
  @prop({ required: true }) question!: string;
  @prop({ type: () => [String], default: [] }) options!: string[];
  @prop({ type: mongoose.Schema.Types.Mixed, default: {} }) votes!: Record<string, string[]>;
  @prop({ default: 0 }) endsAt!: number;
  @prop({ default: false }) ended!: boolean;
  @prop({ required: true }) authorId!: string;
  @prop({ default: Date.now }) createdAt!: Date;
}

export default getModelForClass(Poll);
