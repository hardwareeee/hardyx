import axios from "axios";
import { Client } from "discord.js";
import { getKV, setKV } from "./data";
import { techLog } from "./techlog";

const STATE_KEY = "uptime:state";
const FAIL_KEY = "uptime:consecutiveFailures";

export interface HeartbeatPayload {
  bot: string;
  status: "online" | "degraded";
  ts: number;
  uptimeSec: number;
  pingMs: number;
  mongo: string;
  maintenance: boolean;
}

let timer: NodeJS.Timeout | null = null;
let inFlight = false;

function config() {
  const url = process.env.HARDYX_HEARTBEAT_URL || "";
  const secret = process.env.HARDYX_HEARTBEAT_SECRET || "";
  const intervalSec = Math.max(15, Number(process.env.HARDYX_HEARTBEAT_INTERVAL_SEC ?? 60) || 60);
  return { url, secret, intervalSec };
}

export function heartbeatConfigured(): boolean {
  return Boolean(config().url);
}

/** Sends one authenticated heartbeat to the configured monitor endpoint. */
export async function sendHeartbeat(client: Client, degraded = false): Promise<boolean> {
  const { url, secret } = config();
  if (!url) return false;
  if (inFlight) return false;
  inFlight = true;
  try {
    const { dbReady } = await import("./data");
    const { isMaintenanceMode } = await import("./scheduler");
    const payload: HeartbeatPayload = {
      bot: "hardyx",
      status: degraded || !dbReady() ? "degraded" : "online",
      ts: Date.now(),
      uptimeSec: Math.floor(process.uptime()),
      pingMs: Math.round(client.ws.ping),
      mongo: dbReady() ? "connected" : process.env.MONGODB_TOKEN ? "disconnected" : "not_configured",
      maintenance: await isMaintenanceMode().catch(() => false),
    };
    await axios.post(url, payload, {
      timeout: 10_000,
      headers: {
        "Content-Type": "application/json",
        ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
      },
    });
    await setKV(FAIL_KEY, 0).catch((): null => null);
    return true;
  } catch (err) {
    const failures = (Number(await getKV<number>(FAIL_KEY).catch((): number => 0)) || 0) + 1;
    await setKV(FAIL_KEY, failures).catch((): null => null);
    // Log the first failure and every 10th — avoids flooding on outages.
    if (failures === 1 || failures % 10 === 0) {
      techLog("WARNING", "uptime.heartbeat_failed", `External monitor unreachable (${failures} consecutive failures)`, { error: String(err).slice(0, 200) });
    }
    return false;
  } finally {
    inFlight = false;
  }
}

/**
 * Starts the outbound heartbeat loop for external uptime monitoring.
 * Does nothing unless HARDYX_HEARTBEAT_URL is configured.
 */
export function startUptimeHeartbeat(client: Client): void {
  if (timer) return;
  const { url, intervalSec } = config();
  if (!url) {
    techLog("INFO", "uptime.disabled", "HARDYX_HEARTBEAT_URL is not set — external uptime monitoring is off.");
    return;
  }
  let host = "configured endpoint";
  try {
    host = new URL(url).host;
  } catch {
    techLog("ERROR", "uptime.bad_url", "HARDYX_HEARTBEAT_URL is not a valid URL — heartbeat disabled.");
    return;
  }
  techLog("INFO", "uptime.enabled", `Heartbeat every ${intervalSec}s → ${host}`);
  timer = setInterval(() => {
    void (async () => {
      const degraded = !client.ws || client.ws.status !== 0; // 0 = READY
      await sendHeartbeat(client, degraded);
      await setKV(STATE_KEY, Date.now()).catch((): null => null);
    })();
  }, intervalSec * 1000);
  timer.unref?.();
  // Send an immediate first heartbeat.
  void sendHeartbeat(client).catch((): null => null);
}
