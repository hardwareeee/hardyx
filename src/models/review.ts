import { getModelForClass, index, prop } from "@typegoose/typegoose";

export type ReviewStatus = "active" | "hidden" | "removed";

// ONE review per Discord user — enforced at the database level.
@index({ userId: 1 }, { unique: true })
@index({ guildId: 1, status: 1 })
@index({ createdAt: -1 })
class Review {
  @prop({ required: true }) reviewId!: string;
  @prop({ required: true }) userId!: string; // unique — one review per user
  @prop({ required: true }) guildId!: string;
  @prop({ default: "" }) username!: string;
  @prop({ required: true, min: 1, max: 5 }) rating!: number;
  @prop({ default: "" }) text!: string;
  @prop({ default: "active" }) status!: ReviewStatus;
  @prop({ default: "" }) messageId!: string;
  @prop({ default: "" }) channelId!: string;
  @prop({ default: Date.now }) createdAt!: Date;
  @prop({ default: Date.now }) updatedAt!: Date;
}

export default getModelForClass(Review);
