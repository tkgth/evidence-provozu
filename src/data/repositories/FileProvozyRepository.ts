import seed from "../../../assets/mock/provozy.seed.json";
import projection from "../../../assets/mock/provozy.projection.json";
import type { Provoz } from "../../core/types";
import type { ProvozyProjectionItem, ProvozyProjectionPayload } from "../../core/provozyProjection";
import { projectionItemToProvoz } from "../sharepoint/provozyMapper";
import type { IProvozyRepository } from "./IProvozyRepository";

const fileSeed = seed as Provoz[];
const projectionPayload = projection as ProvozyProjectionPayload;

export class FileProvozyRepository implements IProvozyRepository {
  async list(): Promise<Provoz[]> {
    if (Array.isArray(projectionPayload?.items) && projectionPayload.items.length > 0) {
      return projectionPayload.items.map(projectionItemToProvoz);
    }

    return fileSeed;
  }
}
