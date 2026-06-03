import type { Provoz } from "../../core/types";
import type { IProvozyRepository } from "../repositories/IProvozyRepository";
import { projectionItemToProvoz } from "./provozyMapper";
import { SharePointProvozyClient } from "./SharePointProvozyClient";
import type { SharePointAdapterConfig } from "./sharepointTypes";

export class SharePointProvozyRepository implements IProvozyRepository {
  private readonly client: SharePointProvozyClient;

  constructor(config: SharePointAdapterConfig) {
    this.client = new SharePointProvozyClient(config);
  }

  async list(): Promise<Provoz[]> {
    const projection = await this.client.readProjection();
    return projection.items.map(projectionItemToProvoz);
  }
}
