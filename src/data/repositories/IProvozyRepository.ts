import type { Provoz } from "../../core/types";

export interface IProvozyRepository {
  list(): Promise<Provoz[]>;
}
