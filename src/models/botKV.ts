import mongoose from "mongoose";
import { getModelForClass, index, modelOptions, prop, Severity } from "@typegoose/typegoose";

@index({ key: 1 }, { unique: true })
@modelOptions({ options: { allowMixed: Severity.ALLOW } })
class BotKV {
  @prop({ required: true }) key!: string;
  @prop({ type: mongoose.Schema.Types.Mixed }) value!: unknown;
}

export default getModelForClass(BotKV);
