import { getModelForClass, index, prop } from "@typegoose/typegoose";

export type BugReportStatus = "OPEN" | "INVESTIGATING" | "FIXED" | "REJECTED";

@index({ reportId: 1 }, { unique: true })
@index({ guildId: 1, createdAt: -1 })
@index({ userId: 1, createdAt: -1 })
class BugReport {
  @prop({ required: true }) reportId!: string;
  @prop({ required: true }) guildId!: string;
  @prop({ required: true }) userId!: string;
  @prop({ default: "" }) username!: string;
  @prop({ required: true }) title!: string;
  @prop({ required: true }) description!: string;
  @prop({ default: "" }) steps!: string;
  @prop({ default: "" }) expected!: string;
  @prop({ default: "" }) actual!: string;
  @prop({ default: "" }) additional!: string;
  @prop({ default: "OPEN" }) status!: BugReportStatus;
  @prop({ default: "" }) staffMessageId!: string;
  @prop({ default: "" }) staffChannelId!: string;
  @prop({ default: false }) reporterNotified!: boolean;
  @prop({ default: Date.now }) createdAt!: Date;
  @prop({ default: Date.now }) updatedAt!: Date;
}

export default getModelForClass(BugReport);
