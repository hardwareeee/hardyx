import { getModelForClass, index, prop } from "@typegoose/typegoose";

/**
 * Announcement metadata for status updates and changelog posts.
 * This is the dashboard-ready record: a future web dashboard can list,
 * filter and display every published announcement from this collection.
 */
@index({ guildId: 1, type: 1, publishedAt: -1 })
@index({ guildId: 1, type: 1, dedupKey: 1 })
class Announcement {
  @prop({ required: true }) guildId!: string;
  @prop({ required: true }) type!: string; // "status" | "changelog"
  @prop({ required: true }) dedupKey!: string;
  @prop({ default: "" }) title!: string;
  @prop({ default: "" }) state!: string; // status state or changelog version
  @prop({ default: "" }) channelId!: string;
  @prop({ default: "" }) messageId!: string;
  @prop({ default: "" }) publishedBy!: string;
  @prop({ default: "published" }) publishStatus!: string; // published | failed
  @prop({ default: "" }) error!: string;
  @prop({ default: Date.now }) publishedAt!: Date;
}

export default getModelForClass(Announcement);
