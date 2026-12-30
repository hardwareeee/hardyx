import mongoose from "mongoose";
import Logger from "./logger";

const logger = new Logger();

// Mongoose 6.x warns that strictQuery will default to false in v7.
// Set it explicitly to silence the deprecation warning.
mongoose.set("strictQuery", false);
// Operations queued while disconnected fail after 8s instead of buffering
// indefinitely — combined with the global query timeout in data.ts, no Mongo
// call can ever hang a Discord interaction.
mongoose.set("bufferTimeoutMS", 8_000);

/**
 * Establishes the single MongoDB connection and resolves only once the
 * connection is ready (readyState === 1). Callers must await this before
 * serving traffic so persisted settings are actually loaded from MongoDB.
 *
 * If the connection cannot be established the error is logged and the bot
 * keeps running — the data layer then refuses volatile memory writes for
 * configured databases instead of silently losing settings.
 */
export async function connect(): Promise<void> {
  if (!process.env.MONGODB_TOKEN) return;

  mongoose.connection.on("error", (err) => logger.error(`MongoDB connection error: ${err.message}`));
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  mongoose.connection.on("reconnected", () => logger.success("MongoDB reconnected"));

  try {
    await mongoose.connect(process.env.MONGODB_TOKEN, {
      serverSelectionTimeoutMS: 15_000,
      // Detect dead sockets quickly instead of letting queries hang for
      // minutes on a half-open connection.
      heartbeatFrequencyMS: 10_000,
      socketTimeoutMS: 20_000,
    });
    logger.success(`Successfully connected to MongoDB`);
  } catch (err) {
    logger.error(`Error connecting to MongoDB: ${err instanceof Error ? err.message : String(err)}`);
  }
}
