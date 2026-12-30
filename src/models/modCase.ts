import { getModelForClass, index, prop } from "@typegoose/typegoose";

@index({ guildId: 1, caseId: -1 })
class ModCase {
  @prop({ required: true }) guildId!: string;
  @prop({ required: true }) caseId!: number;
  @prop({ required: true }) userId!: string;
  @prop({ required: true }) moderatorId!: string;
  @prop({ required: true }) action!: string;
  @prop({ default: "No reason provided" }) reason!: string;
  @prop({ default: false }) cleared!: boolean;
  @prop({ default: Date.now }) createdAt!: Date;
}

export default getModelForClass(ModCase);
