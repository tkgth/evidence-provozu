import { buildProjectionPayload, coerceProjectionItem, projectionItemToGraphFields } from "./provozyProjection.js";

const GRAPH_BASE_URL = "https://graph.microsoft.com/v1.0";
const SELECTED_FIELDS = [
  "Title",
  "SourceKey",
  "Firma",
  "CisloProvozu",
  "NazevProvozu",
  "Ulice",
  "Mesto",
  "Kraj",
  "PSC",
  "ManazerProvozu",
  "EmailProvozu",
  "MobilProvozu",
  "OblastniManazer",
  "FinancniUcetni",
  "MzdovaUcetni",
  "Hygienik",
  "ICP",
  "DatumZahajeni",
  "DatumUkonceni",
  "StavProvozu",
  "IsActive",
  "SearchText",
  "SourceHash",
];

function toUrl(base, path) {
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return new URL(path.replace(/^\/+/, ""), normalizedBase);
}

function readTextField(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length ? text : null;
}

function readBooleanField(value) {
  return Boolean(value);
}

function readDateField(value) {
  return readTextField(value);
}

export class SharePointGraphClient {
  constructor(config) {
    this.config = config;
    this.tokenCache = null;
  }

  hasCredentials() {
    return Boolean(this.config.tenantId && this.config.clientId && this.config.clientSecret && this.config.siteId && this.config.listId);
  }

  async getAccessToken() {
    if (!this.hasCredentials()) {
      throw new Error("SharePoint Graph credentials are missing.");
    }

    const cached = this.tokenCache;
    const now = Date.now();
    if (cached && cached.expiresAtMs - 60000 > now) {
      return cached.token;
    }

    const body = new URLSearchParams({
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      grant_type: "client_credentials",
      scope: "https://graph.microsoft.com/.default",
    });

    const response = await fetch(`https://login.microsoftonline.com/${this.config.tenantId}/oauth2/v2.0/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Failed to get Graph token: ${response.status} ${response.statusText} ${text}`);
    }

    const payload = await response.json();
    const expiresInMs = Number(payload.expires_in ?? 3600) * 1000;
    this.tokenCache = {
      token: payload.access_token,
      expiresAtMs: now + expiresInMs,
    };
    return payload.access_token;
  }

  async graphRequest(path, init = {}) {
    const token = await this.getAccessToken();
    const response = await fetch(toUrl(GRAPH_BASE_URL, path), {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(init.headers ?? {}),
      },
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Graph request failed: ${response.status} ${response.statusText} ${text}`);
    }

    if (response.status === 204) {
      return null;
    }

    return response.json();
  }

  async listSharePointItems() {
    const items = [];
    let nextPath = `/sites/${this.config.siteId}/lists/${this.config.listId}/items?$expand=fields($select=${SELECTED_FIELDS.join(",")})&$top=200`;

    while (nextPath) {
      const payload = await this.graphRequest(nextPath, { method: "GET" });
      for (const item of payload.value ?? []) {
        items.push({
          id: item.id,
          fields: item.fields ?? {},
        });
      }

      nextPath = payload["@odata.nextLink"]
        ? payload["@odata.nextLink"].replace(GRAPH_BASE_URL, "")
        : null;
    }

    return items;
  }

  toProjectionItem(listItem) {
    const fields = listItem.fields ?? {};
    const projection = {
      title: readTextField(fields.Title) ?? `${readTextField(fields.CisloProvozu) ?? ""}${readTextField(fields.NazevProvozu) ? ` - ${readTextField(fields.NazevProvozu)}` : ""}`.trim(),
      sourceKey: readTextField(fields.SourceKey) ?? "",
      firma: readTextField(fields.Firma),
      cisloProvozu: readTextField(fields.CisloProvozu),
      nazevProvozu: readTextField(fields.NazevProvozu),
      ulice: readTextField(fields.Ulice),
      mesto: readTextField(fields.Mesto),
      kraj: readTextField(fields.Kraj),
      psc: readTextField(fields.PSC),
      manazerProvozu: readTextField(fields.ManazerProvozu),
      emailProvozu: readTextField(fields.EmailProvozu),
      mobilProvozu: readTextField(fields.MobilProvozu),
      oblastniManazer: readTextField(fields.OblastniManazer),
      financniUcetni: readTextField(fields.FinancniUcetni),
      mzdovaUcetni: readTextField(fields.MzdovaUcetni),
      hygienik: readTextField(fields.Hygienik),
      icp: readTextField(fields.ICP),
      datumZahajeni: readDateField(fields.DatumZahajeni),
      datumUkonceni: readDateField(fields.DatumUkonceni),
      stavProvozu: readTextField(fields.StavProvozu) ?? "Aktivni",
      isActive: readBooleanField(fields.IsActive),
      searchText: readTextField(fields.SearchText) ?? "",
      sourceHash: readTextField(fields.SourceHash) ?? "",
    };

    return coerceProjectionItem(projection);
  }

  async readProjection() {
    const items = await this.listSharePointItems();
    const projectionItems = items.map((item) => this.toProjectionItem(item)).filter(Boolean);
    return buildProjectionPayload(projectionItems, {
      sourceWorkbook: this.config.sourceWorkbook ?? "",
      worksheet: this.config.worksheet ?? "GTH Provozy",
      mode: this.config.mode ?? "manual",
      syncedAt: new Date().toISOString(),
    });
  }

  async createListItem(item) {
    await this.graphRequest(`/sites/${this.config.siteId}/lists/${this.config.listId}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fields: projectionItemToGraphFields(item),
      }),
    });
  }

  async updateListItem(itemId, item) {
    await this.graphRequest(`/sites/${this.config.siteId}/lists/${this.config.listId}/items/${itemId}/fields`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(projectionItemToGraphFields(item)),
    });
  }

  async writeProjection(payload) {
    const existingItems = await this.listSharePointItems();
    const existingByKey = new Map();
    for (const item of existingItems) {
      const projectionItem = this.toProjectionItem(item);
      if (projectionItem) {
        existingByKey.set(projectionItem.sourceKey, { id: item.id, item: projectionItem });
      }
    }

    for (const item of payload.items) {
      const existing = existingByKey.get(item.sourceKey);
      if (!existing) {
        await this.createListItem(item);
        continue;
      }

      if (existing.item.sourceHash === item.sourceHash && existing.item.stavProvozu === item.stavProvozu && String(existing.item.isActive) === String(item.isActive)) {
        continue;
      }

      await this.updateListItem(existing.id, item);
    }
  }
}
