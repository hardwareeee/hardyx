import { getModelForClass, index, prop } from "@typegoose/typegoose";

/** Private owner audit trail — never contains secrets or sensitive args. */
@index({ createdAt: -1 })
class AuditEvent {
  @prop({ required: true }) action!: string;
  @prop({ required: true }) ownerId!: string;
  @prop({ default: "" }) guildId!: string;
  @prop({ default: "" }) details!: string;
  @prop({ default: true }) success!: boolean;
  @prop({ default: Date.now }) createdAt!: Date;
}

export default getModelForClass(AuditEvent);
