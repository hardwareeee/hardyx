import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { techLog } from "../services/techlog";
import { refreshStatusBoards } from "../services/statusboard";

export default class ShardResumeEvent extends BaseEvent {
  constructor() {
    super("shardResume");
  }
  async run(client: ExtendedClient, shardId?: number, replayedEvents?: number) {
    techLog("SUCCESS", "gateway.resume", `Discord gateway resumed (shard ${shardId ?? "?"}, ${replayedEvents ?? 0} replayed events)`);
    // Force-refresh the board so it flips back to ONLINE immediately.
    await refreshStatusBoards(client, true).catch((): number => 0);
  }
}
