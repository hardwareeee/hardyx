import Logger from "../logger";
import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { applyPresence, startPresenceRotation, startScheduler } from "../services/scheduler";
import { processEndedGiveaways } from "../services/giveaways";
import { processEndedPolls } from "../services/polls";
import { startStatusHeartbeat } from "../services/status";
import { startStatusBoard, monitorDatabase } from "../services/statusboard";
import { startUptimeHeartbeat } from "../services/uptime";
import { startReleaseChecker } from "../services/releases";
import { startGithubHook } from "../services/githubHook";
import { initLifecycle } from "../services/lifecycle";
import { ensureAllSupportPanels } from "../services/support";
import { bindTechLogClient, techLog } from "../services/techlog";

const logger = new Logger();

export default class ReadyEvent extends BaseEvent {
  constructor() {
    super("clientReady");
  }
  async run(client: ExtendedClient) {
    logger.success(`Logged in as ${client.user.tag}`);
    bindTechLogClient(client);
    techLog("SUCCESS", "bot.ready", `Logged in as ${client.user.tag}`, {
      userId: client.user.id,
      uptime: `${Math.floor(process.uptime())}s`,
      node: process.version,
      guilds: client.guilds.cache.size,
    });

    // 1) Restore persisted presence — overridden to "Maintenance Mode" while
    //    maintenance mode is active.
    await applyPresence(client);

    // 2) Start background services.
    startScheduler(client);
    startPresenceRotation(client);
    startStatusHeartbeat(client);
    startStatusBoard(client);
    startUptimeHeartbeat(client);
    startReleaseChecker(client);
    startGithubHook(client);
    monitorDatabase(client);

    // 3) Lifecycle: classify restart, send RESTART (if any) + ONLINE
    //    notifications, and post a NEW status board message for this session.
    //    Runs only after Discord is connected and services are initialized.
    await initLifecycle(client).catch((err) => {
      techLog("ERROR", "lifecycle.init_failed", String(err));
    });

    // 4) Ensure support panels (bug reports + reviews) exist, then sweep
    //    ended giveaways/polls.
    await ensureAllSupportPanels(client).catch((): null => null);
    await processEndedGiveaways(client).catch(() => 0);
    await processEndedPolls(client).catch(() => 0);
  }
}
