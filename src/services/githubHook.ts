import { createServer, IncomingMessage, Server, ServerResponse } from "http";
import { createHmac, timingSafeEqual } from "crypto";
import { Client } from "discord.js";
import { announceGithubPush, announceGithubRelease, releaseRepo } from "./releases";
import { techLog } from "./techlog";

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB — push payloads are small

let server: Server | null = null;

function hookPath(): string {
  const p = process.env.HARDYX_WEBHOOK_PATH || "/github-hook";
  return p.startsWith("/") ? p : `/${p}`;
}

function hookPort(): number {
  return Number(process.env.HARDYX_WEBHOOK_PORT) || 3000;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("payload too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** Constant-time HMAC-SHA256 check of X-Hub-Signature-256. */
function verifySignature(secret: string, rawBody: Buffer, signatureHeader: string | undefined): boolean {
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const provided = signatureHeader.slice(7);
  if (provided.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(provided, "utf8"), Buffer.from(expected, "utf8"));
  } catch {
    return false;
  }
}

function send(res: ServerResponse, status: number, body: object): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function handleRequest(client: Client, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== hookPath() || req.method !== "POST") {
    send(res, 404, { ok: false });
    return;
  }

  const secret = process.env.HARDYX_GITHUB_WEBHOOK_SECRET;
  if (!secret) {
    send(res, 503, { ok: false, error: "webhook not configured" });
    return;
  }

  let raw: Buffer;
  try {
    raw = await readBody(req);
  } catch {
    send(res, 413, { ok: false, error: "payload too large" });
    return;
  }

  if (!verifySignature(secret, raw, req.headers["x-hub-signature-256"] as string | undefined)) {
    techLog("WARNING", "github.hook_invalid", `Rejected webhook — bad signature (ip forwarded: ${req.headers["x-forwarded-for"] ?? "?"})`);
    send(res, 401, { ok: false, error: "invalid signature" });
    return;
  }

  const event = String(req.headers["x-github-event"] ?? "");
  if (event === "ping") {
    send(res, 200, { ok: true, zen: "HARDYX webhook alive" });
    return;
  }
  if (event !== "push" && event !== "release") {
    send(res, 202, { ok: true, ignored: event || "unknown" });
    return;
  }

  let payload: any;
  try {
    payload = JSON.parse(raw.toString("utf8"));
  } catch {
    send(res, 400, { ok: false, error: "invalid json" });
    return;
  }

  const expectedRepo = releaseRepo().trim().toLowerCase();
  if (!expectedRepo || payload?.repository?.private !== false ||
      String(payload.repository.full_name).toLowerCase() !== expectedRepo) {
    send(res, 202, { ok: true, ignored: "repository" });
    return;
  }

  if (event === "release") {
    techLog("INFO", "github.hook_release", `Release event: ${payload?.release?.tag_name ?? "?"}`);
    const announced = await announceGithubRelease(client, payload?.release);
    send(res, 200, { ok: true, announced });
    return;
  }

  techLog("INFO", "github.hook_push", `Push event: ${payload?.repository?.full_name ?? "?"} ref=${payload?.ref ?? "?"} commits=${Array.isArray(payload?.commits) ? payload.commits.length : 0}`);
  const announced = await announceGithubPush(client, payload);
  send(res, 200, { ok: true, announced });
}

/** Starts the GitHub webhook HTTP listener. No-op unless
 *  HARDYX_GITHUB_WEBHOOK_SECRET is configured. */
export function startGithubHook(client: Client): void {
  if (server) return;
  if (!process.env.HARDYX_GITHUB_WEBHOOK_SECRET) {
    techLog("INFO", "github.hook_disabled", "GitHub webhook disabled — set HARDYX_GITHUB_WEBHOOK_SECRET to enable.");
    return;
  }
  server = createServer((req, res) => {
    void handleRequest(client, req, res).catch((err) => {
      techLog("ERROR", "github.hook_error", String(err));
      if (!res.headersSent) send(res, 500, { ok: false });
    });
  });
  server.on("error", (err) => {
    techLog("ERROR", "github.hook_listen_failed", `Port ${hookPort()}: ${String(err).slice(0, 200)}`);
    server = null;
  });
  server.listen(hookPort(), () => {
    techLog("SUCCESS", "github.hook_listening", `GitHub webhook listening on :${hookPort()}${hookPath()}`);
  });
}
