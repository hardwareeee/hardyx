import { ExtendedClient } from "../structures/Client";
import { BaseEvent } from "../structures/Event";
import { techLog } from "../services/techlog";

export default class ClientErrorEvent extends BaseEvent {
  constructor() {
    super("error");
  }
  async run(_client: ExtendedClient, error: unknown) {
    techLog("ERROR", "client.error", error instanceof Error ? error.message : String(error));
  }
}
