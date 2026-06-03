import { FileProvozyRepository } from "./FileProvozyRepository";
import { SharePointProvozyRepository } from "../sharepoint/SharePointProvozyRepository";
import { getProvozyProviderConfig } from "../sharepoint/sharepointConfig";

export function createProvozyRepository() {
  const config = getProvozyProviderConfig();

  if (config.provider === "sharepoint" && config.sharepoint) {
    return new SharePointProvozyRepository(config.sharepoint);
  }

  return new FileProvozyRepository();
}
