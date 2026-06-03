import type { ITAdminState, ITAppConfigDraft, ITCardFieldUpsertPayload, ITCardSectionUpsertPayload } from "./adminTypes";

const baseUrl = "http://127.0.0.1:8790/api/admin";

function normalizeCardDefinitionState<T extends { cardSections?: ITAdminState["cardSections"]; cardFieldDefinitions?: ITAdminState["cardFieldDefinitions"]; sections?: ITAdminState["cardSections"]; fieldDefinitions?: ITAdminState["cardFieldDefinitions"] }>(
  value: T,
): Pick<ITAdminState, "cardSections" | "cardFieldDefinitions"> {
  return {
    cardSections: value.cardSections ?? value.sections ?? [],
    cardFieldDefinitions: value.cardFieldDefinitions ?? value.fieldDefinitions ?? [],
  };
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `Admin API error: ${response.status} ${response.statusText}`);
  }

  return (await response.json()) as T;
}

export async function loadAdminState(): Promise<ITAdminState> {
  return requestJson<ITAdminState>("/state", { method: "GET" });
}

export async function saveAdminConfig(config: ITAppConfigDraft): Promise<ITAdminState> {
  return requestJson<ITAdminState>("/config", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function runAdminSync(): Promise<ITAdminState> {
  return requestJson<ITAdminState>("/sync", { method: "POST" });
}

export async function loadCardDefinitions(): Promise<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions">> {
  return normalizeCardDefinitionState(
    await requestJson<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions"> & { sections?: ITAdminState["cardSections"]; fieldDefinitions?: ITAdminState["cardFieldDefinitions"] }>(
      "/card-definitions",
      { method: "GET" }
    )
  );
}

export async function createCardSectionDefinition(payload?: {
  key?: string;
  title?: string;
  description?: string;
  sortOrder?: number;
  enabled?: boolean;
  icon?: string;
}): Promise<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions">> {
  return normalizeCardDefinitionState(
    await requestJson<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions"> & { sections?: ITAdminState["cardSections"]; fieldDefinitions?: ITAdminState["cardFieldDefinitions"] }>(
      "/card-definitions/sections",
      {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
      }
    )
  );
}

export async function updateCardSectionDefinition(
  sectionKey: string,
  payload: ITCardSectionUpsertPayload,
): Promise<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions">> {
  return normalizeCardDefinitionState(
    await requestJson<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions"> & { sections?: ITAdminState["cardSections"]; fieldDefinitions?: ITAdminState["cardFieldDefinitions"] }>(
      `/card-definitions/sections/${encodeURIComponent(sectionKey)}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      }
    )
  );
}

export async function createCardFieldDefinition(payload: ITCardFieldUpsertPayload): Promise<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions">> {
  return normalizeCardDefinitionState(
    await requestJson<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions"> & { sections?: ITAdminState["cardSections"]; fieldDefinitions?: ITAdminState["cardFieldDefinitions"] }>(
      "/card-definitions/fields",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    )
  );
}

export async function updateCardFieldDefinition(
  fieldId: string,
  payload: ITCardFieldUpsertPayload,
): Promise<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions">> {
  return normalizeCardDefinitionState(
    await requestJson<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions"> & { sections?: ITAdminState["cardSections"]; fieldDefinitions?: ITAdminState["cardFieldDefinitions"] }>(
      `/card-definitions/fields/${encodeURIComponent(fieldId)}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      }
    )
  );
}

export async function disableCardFieldDefinition(fieldId: string, enabled: boolean): Promise<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions">> {
  return normalizeCardDefinitionState(
    await requestJson<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions"> & { sections?: ITAdminState["cardSections"]; fieldDefinitions?: ITAdminState["cardFieldDefinitions"] }>(
      `/card-definitions/fields/${encodeURIComponent(fieldId)}/enabled`,
      {
        method: "PATCH",
        body: JSON.stringify({ enabled }),
      }
    )
  );
}

export async function deleteCardFieldDefinition(fieldId: string): Promise<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions">> {
  return normalizeCardDefinitionState(
    await requestJson<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions"> & { sections?: ITAdminState["cardSections"]; fieldDefinitions?: ITAdminState["cardFieldDefinitions"] }>(
      `/card-definitions/fields/${encodeURIComponent(fieldId)}`,
      {
        method: "DELETE",
      }
    )
  );
}

export async function deleteCardSectionDefinition(sectionKey: string): Promise<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions">> {
  return normalizeCardDefinitionState(
    await requestJson<Pick<ITAdminState, "cardSections" | "cardFieldDefinitions"> & { sections?: ITAdminState["cardSections"]; fieldDefinitions?: ITAdminState["cardFieldDefinitions"] }>(
      `/card-definitions/sections/${encodeURIComponent(sectionKey)}`,
      {
        method: "DELETE",
      }
    )
  );
}
