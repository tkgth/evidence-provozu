import type { ProvozyProjectionItem } from "../../core/provozyProjection";
import { syncProvozyProjection } from "./provozySync";
import { SharePointProvozyClient } from "./SharePointProvozyClient";
import type { SharePointAdapterConfig, SharePointProvozySyncRequest, SharePointProvozySyncResult } from "./sharepointTypes";

export class SharePointProvozySyncService {
  private readonly client: SharePointProvozyClient;

  constructor(config: SharePointAdapterConfig) {
    this.client = new SharePointProvozyClient(config);
  }

  async sync(sourceItems: ProvozyProjectionItem[], request: SharePointProvozySyncRequest): Promise<SharePointProvozySyncResult> {
    const existing = await this.client.readProjection();
    const result = syncProvozyProjection({
      ...request,
      sourceItems,
      existingItems: existing.items,
    });

    await this.client.writeProjection(result.payload);
    return result;
  }
}
