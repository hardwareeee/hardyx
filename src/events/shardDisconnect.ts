import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { techLog } from "../services/techlog";
import { refreshStatusBoards } from "../services/statusboard";

export default class ShardDisconnectEvent extends BaseEvent {
  constructor() {
    super("shardDisconnect");
  }
  async run(client: ExtendedClient, event: unknown, shardId?: number) {
    techLog("ERROR", "gateway.disconnect", `Discord gateway disconnected (shard ${shardId ?? "?"})`, { event: String(event).slice(0, 200) });
    // #status shows only the persistent board — force an immediate refresh so
    // it flips to DEGRADED in real time.
    await refreshStatusBoards(client, true).catch((): number => 0);
  }
}
