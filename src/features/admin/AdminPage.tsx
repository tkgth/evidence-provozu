import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { Icon } from "../../ui/Icon";
import {
  createCardFieldDefinition,
  createCardSectionDefinition,
  deleteCardFieldDefinition,
  deleteCardSectionDefinition,
  disableCardFieldDefinition,
  loadAdminState,
  runAdminSync,
  saveAdminConfig,
  updateCardSectionDefinition,
  updateCardFieldDefinition,
} from "../../admin/adminApi";
import type {
  ITAdminState,
  ITAdminAuditEntry,
  ITAppConfigDraft,
  ITCardFieldDraft,
  ITCardFieldUpsertPayload,
  ITSyncLogLevel,
  ITSyncRun,
  ITSyncRunLog,
  ITSyncRunStatus,
} from "../../admin/adminTypes";
import type { ProvozCardSectionDefinition, ProvozCardFieldType } from "../../core/provozCardMeta";

function toDraft(config: ITAdminState["config"]): ITAppConfigDraft {
  return {
    sourceWorkbook: config.sourceWorkbook,
    provider: config.provider,
    syncMode: config.syncMode,
    worksheetName: config.worksheetName,
    runtimeFlags: { ...config.runtimeFlags },
    housekeeping: { ...config.housekeeping },
  };
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("cs-CZ", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatDuration(value: number | null) {
  if (value === null) return "—";
  if (value < 1000) return `${value} ms`;
  return `${(value / 1000).toFixed(1)} s`;
}

function statusLabel(status: ITSyncRunStatus) {
  return {
    running: "Běží",
    success: "Hotovo",
    failed: "Chyba",
  }[status];
}

function statusClass(status: ITSyncRunStatus) {
  return {
    running: "status-chip--running",
    success: "status-chip--good",
    failed: "status-chip--bad",
  }[status];
}

function logClass(level: ITSyncLogLevel) {
  return {
    info: "admin-log-item--info",
    warn: "admin-log-item--warn",
    error: "admin-log-item--error",
  }[level];
}

function normalizeWorkbookPath(value: string) {
  return value.trim();
}

function isValidDateInput(value: string) {
  return !value || /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function toFieldDraft(entry?: ITAdminState["cardFieldDefinitions"][number] | null): ITCardFieldDraft {
  return {
    id: entry?.id ?? "",
    key: entry?.key ?? "",
    sectionKey: entry?.sectionKey ?? "other",
    label: entry?.label ?? "",
    type: entry?.type ?? "text",
    required: entry?.required ?? false,
    placeholder: entry?.placeholder ?? "",
    helpText: entry?.helpText ?? "",
    sortOrder: entry?.sortOrder ?? 0,
    enabled: entry?.enabled ?? true,
    defaultValue:
      typeof entry?.defaultValue === "boolean"
        ? String(entry.defaultValue)
        : entry?.defaultValue ?? "",
    selectOptions: entry?.selectOptions?.map((option) => `${option.value}|${option.label}`).join("\n") ?? "",
  };
}

function fieldDraftToPayload(draft: ITCardFieldDraft): ITCardFieldUpsertPayload {
  const defaultValue =
    draft.type === "boolean"
      ? draft.defaultValue === "true"
      : draft.type === "date"
        ? draft.defaultValue.trim()
        : draft.defaultValue.trim();

  return {
    id: draft.id || undefined,
    key: draft.key.trim(),
    sectionKey: draft.sectionKey,
    label: draft.label.trim(),
    type: draft.type,
    required: draft.required,
    placeholder: draft.placeholder.trim(),
    helpText: draft.helpText.trim(),
    sortOrder: Number(draft.sortOrder) || 0,
    enabled: draft.enabled,
    defaultValue,
    selectOptions: draft.selectOptions
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [value, label] = line.split("|").map((part) => part.trim());
        return { value, label: label || value };
      }),
  };
}

function validateFieldDraft(draft: ITCardFieldDraft, definitions: ITAdminState["cardFieldDefinitions"]) {
  const key = draft.key.trim();
  const label = draft.label.trim();
  const sortOrder = Number(draft.sortOrder);
  const keyPattern = /^[A-Za-z][A-Za-z0-9_-]*$/;
  const duplicate = definitions.find((field) => field.id !== draft.id && field.key === key);

  if (!key) return "Klíč pole je povinný.";
  if (!keyPattern.test(key)) return "Klíč musí začínat písmenem a může obsahovat jen písmena, čísla, - a _.";
  if (duplicate) return `Klíč "${key}" už existuje.`;
  if (!label) return "Label pole je povinný.";
  if (!Number.isInteger(sortOrder) || sortOrder < 0) return "Pořadí musí být celé nezáporné číslo.";
  if (!["text", "textarea", "boolean", "date", "select"].includes(draft.type)) return "Nepovolený typ pole.";

  if (draft.type === "date" && !isValidDateInput(draft.defaultValue.trim())) {
    return "Date default musí být ve formátu YYYY-MM-DD.";
  }

  if (draft.type === "boolean" && !["true", "false", ""].includes(draft.defaultValue.trim())) {
    return "Boolean default musí být true nebo false.";
  }

  if (draft.type === "select") {
    const options = draft.selectOptions
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (!options.length) return "Select musí mít alespoň jednu možnost.";

    const values = new Set<string>();
    for (const option of options) {
      const [value, optionLabel] = option.split("|").map((part) => part.trim());
      if (!value) return "Každá select možnost musí mít hodnotu.";
      if (values.has(value)) return `Duplicitní select hodnota "${value}".`;
      values.add(value);
      if (!optionLabel) return "Každá select možnost musí mít label.";
    }

    const defaultValue = draft.defaultValue.trim();
    if (defaultValue && !values.has(defaultValue)) return "Default value musí být jednou z možností selectu.";
  }

  return null;
}

function validateSectionDraft(
  draft: CreateSectionDraft,
  sections: ITAdminState["cardSections"],
) {
  const key = draft.key.trim();
  const title = draft.title.trim();
  const description = draft.description.trim();
  const sortOrder = Number(draft.sortOrder);
  const keyPattern = /^[A-Za-z][A-Za-z0-9_-]*$/;
  const duplicate = sections.find((section) => section.key === key);

  if (!key) return "Klíč sekce je povinný.";
  if (!keyPattern.test(key)) return "Klíč sekce musí začínat písmenem a může obsahovat jen písmena, čísla, - a _.";
  if (duplicate) return `Sekce "${key}" už existuje.`;
  if (!title) return "Název sekce je povinný.";
  if (description.length > 240) return "Popis sekce je příliš dlouhý.";
  if (!Number.isInteger(sortOrder) || sortOrder < 0) return "Pořadí musí být celé nezáporné číslo.";
  if (!sectionIconOptions.includes(draft.icon)) return "Nepovolená ikona sekce.";

  return null;
}

function normalizeText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function sortCardFieldsByPosition(fields: ITAdminState["cardFieldDefinitions"]) {
  return [...fields].sort((left, right) => {
    if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
    return left.key.localeCompare(right.key, "cs");
  });
}

function getNextSectionSortOrder(sections: ITAdminState["cardSections"]) {
  const maxSortOrder = sections.reduce((max, section) => Math.max(max, Number(section.sortOrder) || 0), 0);
  return maxSortOrder + 10;
}

type AdminIconName = Parameters<typeof Icon>[0]["name"];

const sectionIconOptions: AdminIconName[] = [
  "section",
  "spark",
  "building",
  "phone",
  "mapPin",
  "hash",
  "calendar",
  "image",
  "play",
  "history",
  "shield",
  "settings",
  "mail",
];

const sectionIconMap: Record<string, AdminIconName> = {
  access: "shield",
  itContact: "phone",
  network: "mapPin",
  credit: "settings",
  creditDetails: "history",
  creditHw: "building",
  officeHwSw: "section",
  other: "spark",
};

const fieldTypeIconMap: Record<ITCardFieldDraft["type"], AdminIconName> = {
  text: "settings",
  textarea: "section",
  boolean: "shield",
  date: "calendar",
  select: "spark",
};

function getSectionIcon(sectionKey: string) {
  return sectionIconMap[sectionKey] ?? "section";
}

function getSectionIconName(section: ProvozCardSectionDefinition) {
  return section.icon && sectionIconOptions.includes(section.icon as AdminIconName)
    ? (section.icon as AdminIconName)
    : getSectionIcon(section.key);
}

function getNextSectionIcon(currentIcon: string | undefined, direction: -1 | 1 = 1) {
  const currentIndex = sectionIconOptions.indexOf((currentIcon ?? "") as AdminIconName);
  const normalizedIndex = currentIndex >= 0 ? currentIndex : 0;
  const nextIndex = (normalizedIndex + direction + sectionIconOptions.length) % sectionIconOptions.length;
  return sectionIconOptions[nextIndex] ?? "section";
}

function toSectionDraft(section?: ProvozCardSectionDefinition | null, nextSortOrder = 0): CreateSectionDraft {
  return {
    key: section?.key ?? "",
    title: section?.title ?? "",
    description: section?.description ?? "",
    sortOrder: section?.sortOrder ?? nextSortOrder,
    enabled: section?.enabled ?? true,
    icon: (section?.icon && sectionIconOptions.includes(section.icon as AdminIconName) ? (section.icon as AdminIconName) : getSectionIcon(section?.key ?? "section")),
  };
}

function getFieldTypeIcon(type: ITCardFieldDraft["type"]) {
  return fieldTypeIconMap[type] ?? "settings";
}

function getLogIcon(level: ITSyncLogLevel): AdminIconName {
  return {
    info: "spark",
    warn: "calendar",
    error: "shield",
  }[level] as AdminIconName;
}

function getAuditIcon(action: ITAdminAuditEntry["action"]): AdminIconName {
  return {
    update: "settings",
    create: "spark",
    disable: "shield",
    upsert: "history",
    upload: "calendar",
    delete: "section",
  }[action] as AdminIconName;
}

type SectionDeletePrompt = {
  section: ProvozCardSectionDefinition;
  fieldCount: number;
};

type FieldDeletePrompt = {
  field: ITAdminState["cardFieldDefinitions"][number];
};

type CreateSectionDraft = {
  key: string;
  title: string;
  description: string;
  sortOrder: number;
  enabled: boolean;
  icon: AdminIconName;
};

type FieldEditorPanelProps = {
  state: ITAdminState;
  fieldDraft: ITCardFieldDraft;
  selectedField: ITAdminState["cardFieldDefinitions"][number] | null;
  selectedSectionKey: string;
  fieldSaving: boolean;
  onFieldDraftChange: (next: ITCardFieldDraft) => void;
  onFieldSave: () => void;
  onFieldToggle: (field: ITAdminState["cardFieldDefinitions"][number] | null) => void;
  onFieldDelete: (field: ITAdminState["cardFieldDefinitions"][number] | null) => void;
  onClose?: () => void;
  modal?: boolean;
};

function FieldEditorPanel({
  state,
  fieldDraft,
  selectedField,
  selectedSectionKey,
  fieldSaving,
  onFieldDraftChange,
  onFieldSave,
  onFieldToggle,
  onFieldDelete,
  onClose,
  modal = false,
}: FieldEditorPanelProps) {
  return (
    <div className={modal ? "admin-form admin-form--spaced admin-form--panel admin-form--modal" : "admin-form admin-form--spaced admin-form--panel"}>
      <div className="panel-head panel-head--compact admin-field--full">
        <div>
          <span className="eyebrow">
            <Icon name="section" /> {state.cardSections.find((section) => section.key === selectedSectionKey)?.title ?? "Sekce"}
          </span>
          <h3 id={modal ? "field-editor-title" : undefined}>{selectedField ? selectedField.label : "Nové pole"}</h3>
          <p>{selectedField ? "Upravit existující definici." : "Založit nové pole v aktivní sekci."}</p>
        </div>
        {modal && onClose ? (
          <button className="admin-button admin-button--tiny" type="button" onClick={onClose} disabled={fieldSaving}>
            Zavřít
          </button>
        ) : null}
      </div>

      <div className="admin-form-section admin-field--full">
        <div className="admin-form-section__head">
          <h4>Základ pole</h4>
          <p>Klíč, sekce a typ držíme nahoře. To jsou nejčastěji používané atributy.</p>
        </div>
        <div className="admin-form-grid admin-form-grid--dense">
          <label className="admin-field">
            <span>Klíč pole</span>
            <input
              type="text"
              value={fieldDraft.key}
              onChange={(event) => onFieldDraftChange({ ...fieldDraft, key: event.target.value })}
              readOnly={Boolean(selectedField)}
              placeholder="např. itNote"
              required
            />
          </label>

          <label className="admin-field">
            <span>Sekce</span>
            <select
              value={fieldDraft.sectionKey}
              onChange={(event) => onFieldDraftChange({ ...fieldDraft, sectionKey: event.target.value as ITCardFieldDraft["sectionKey"] })}
            >
              {state.cardSections.map((section) => (
                <option key={section.key} value={section.key}>
                  {section.title}
                </option>
              ))}
            </select>
          </label>

          <label className="admin-field">
            <span>Typ</span>
            <select
              value={fieldDraft.type}
              onChange={(event) =>
                onFieldDraftChange({
                  ...fieldDraft,
                  type: event.target.value as ITCardFieldDraft["type"],
                })
              }
            >
              <option value="text">text</option>
              <option value="textarea">textarea</option>
              <option value="boolean">boolean</option>
              <option value="date">date</option>
              <option value="select">select</option>
            </select>
          </label>

          <label className="admin-field admin-field--wide">
            <span>Label</span>
            <input type="text" value={fieldDraft.label} onChange={(event) => onFieldDraftChange({ ...fieldDraft, label: event.target.value })} required />
          </label>
        </div>
      </div>

      <div className="admin-form-section admin-field--full">
        <div className="admin-form-section__head">
          <h4>Chování a defaulty</h4>
          <p>Doplňující hodnoty jsou níže, aby formulář četl po blocích.</p>
        </div>
        <div className="admin-form-grid admin-form-grid--dense">
          <label className="admin-field">
            <span>Placeholder</span>
            <input
              type="text"
              value={fieldDraft.placeholder}
              onChange={(event) => onFieldDraftChange({ ...fieldDraft, placeholder: event.target.value })}
            />
          </label>

          <label className="admin-field">
            <span>Help text</span>
            <input type="text" value={fieldDraft.helpText} onChange={(event) => onFieldDraftChange({ ...fieldDraft, helpText: event.target.value })} />
          </label>

          <label className="admin-field">
            <span>Pořadí</span>
            <input
              type="number"
              min={0}
              step={1}
              value={fieldDraft.sortOrder}
              onChange={(event) => onFieldDraftChange({ ...fieldDraft, sortOrder: Number(event.target.value) })}
            />
          </label>

          <label className="admin-field">
            <span>Default value</span>
            {fieldDraft.type === "boolean" ? (
              <select value={fieldDraft.defaultValue} onChange={(event) => onFieldDraftChange({ ...fieldDraft, defaultValue: event.target.value })}>
                <option value="false">false</option>
                <option value="true">true</option>
              </select>
            ) : (
              <input
                type="text"
                value={fieldDraft.defaultValue}
                onChange={(event) => onFieldDraftChange({ ...fieldDraft, defaultValue: event.target.value })}
              />
            )}
          </label>
        </div>
      </div>

      <label className="admin-field admin-field--full">
        <span>Aktivní</span>
        <label className="flag-item">
          <input
            type="checkbox"
            checked={fieldDraft.enabled}
            onChange={(event) => onFieldDraftChange({ ...fieldDraft, enabled: event.target.checked })}
          />
          <span>Pole je viditelné v detailu provozu</span>
        </label>
      </label>

      {fieldDraft.type === "select" ? (
        <label className="admin-field admin-field--full">
          <span>Možnosti selectu</span>
          <textarea
            rows={4}
            value={fieldDraft.selectOptions}
            onChange={(event) => onFieldDraftChange({ ...fieldDraft, selectOptions: event.target.value })}
            placeholder={"value1|Label 1\nvalue2|Label 2"}
          />
        </label>
      ) : null}

      <div className="action-row admin-field--full admin-action-bar">
        <button className="admin-button admin-button--primary" type="button" onClick={onFieldSave} disabled={fieldSaving}>
          <Icon name="settings" />
          {fieldSaving ? "Ukládám..." : selectedField ? "Uložit pole" : "Vytvořit pole"}
        </button>
        {selectedField ? (
          <button className="admin-button" type="button" onClick={() => onFieldToggle(selectedField)} disabled={fieldSaving}>
            <Icon name="shield" />
            {selectedField.enabled ? "Vypnout pole" : "Zapnout pole"}
          </button>
        ) : null}
        {selectedField ? (
          <button className="admin-button admin-button--danger" type="button" onClick={() => onFieldDelete(selectedField)} disabled={fieldSaving}>
            <Icon name="section" />
            Smazat pole
          </button>
        ) : null}
      </div>
    </div>
  );
}

type OverflowMenuItem = {
  label: string;
  icon?: AdminIconName;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

function OverflowMenu({
  id,
  open,
  onToggle,
  onClose,
  items,
  className,
}: {
  id: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  items: OverflowMenuItem[];
  className?: string;
}) {
  return (
    <div className={className ? `admin-overflow ${className}` : "admin-overflow"} data-admin-overflow>
      <button
        type="button"
        className="admin-overflow__trigger admin-button admin-button--tiny"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        onClick={onToggle}
      >
        ⋮
        <span className="sr-only">Další akce</span>
      </button>
      {open ? (
        <div id={`${id}-menu`} className="admin-overflow__menu" role="menu">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              className={item.danger ? "admin-overflow__item admin-overflow__item--danger" : "admin-overflow__item"}
              role="menuitem"
              onClick={() => {
                onClose();
                item.onSelect();
              }}
              disabled={item.disabled}
            >
              {item.icon ? <Icon name={item.icon} /> : null}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function CreateSectionModal({
  open,
  mode,
  draft,
  onDraftChange,
  onSubmit,
  onClose,
  busy,
  initialFocusRef,
}: {
  open: boolean;
  mode: "create" | "edit";
  draft: CreateSectionDraft;
  onDraftChange: (next: CreateSectionDraft) => void;
  onSubmit: () => void;
  onClose: () => void;
  busy: boolean;
  initialFocusRef: RefObject<HTMLInputElement>;
}) {
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => initialFocusRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [initialFocusRef, open]);

  return open ? (
    <div className="section-detail-overlay" role="presentation" onClick={onClose}>
      <div
        className="gallery-confirm admin-create-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-section-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="gallery-confirm__head">
          <span className="eyebrow">
            <Icon name="section" /> {mode === "edit" ? "Úprava sekce" : "Nová sekce"}
          </span>
          <h4 id="create-section-title">{mode === "edit" ? "Upravit sekci" : "Přidat sekci"}</h4>
          <p>
            {mode === "edit"
              ? "Upravte metadata sekce, pořadí i ikonu. Klíč lze přejmenovat a navázaná pole i přílohy se přemapují automaticky."
              : "Vytvořte vlastní sekci pro další evidenci. Klíč bude použit v datovém modelu i v administraci."}
          </p>
        </div>

        <form
          className="gallery-modal__editor"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <div className="admin-form-grid admin-form-grid--dense admin-create-modal__grid">
            <label className="admin-field">
              <span>Název sekce</span>
              <input
                ref={initialFocusRef}
                type="text"
                value={draft.title}
                onChange={(event) => onDraftChange({ ...draft, title: event.target.value })}
                placeholder="Např. Interní provoz"
                required
              />
            </label>

            <label className="admin-field">
              <span>Klíč sekce</span>
              <input
                type="text"
                value={draft.key}
                onChange={(event) => onDraftChange({ ...draft, key: event.target.value })}
                placeholder="např. internalOps"
                required
              />
            </label>

            <label className="admin-field admin-field--wide">
              <span>Popis</span>
              <input
                type="text"
                value={draft.description}
                onChange={(event) => onDraftChange({ ...draft, description: event.target.value })}
                placeholder="Krátké vysvětlení, k čemu sekce slouží"
              />
            </label>

            <label className="admin-field">
              <span>Pořadí</span>
              <input
                type="number"
                min={0}
                step={1}
                value={draft.sortOrder}
                onChange={(event) => onDraftChange({ ...draft, sortOrder: Number(event.target.value) })}
              />
            </label>

            <label className="admin-field">
              <span>Ikona</span>
              <div className="icon-picker" role="listbox" aria-label="Výběr ikony sekce">
                {sectionIconOptions.map((iconName) => (
                  <button
                    key={iconName}
                    type="button"
                    className={`icon-picker__item ${draft.icon === iconName ? "icon-picker__item--active" : ""}`}
                    onClick={() => onDraftChange({ ...draft, icon: iconName })}
                    aria-pressed={draft.icon === iconName}
                    title={iconName}
                  >
                    <Icon name={iconName} />
                    <span>{iconName}</span>
                  </button>
                ))}
              </div>
            </label>
          </div>

          <div className="flag-grid admin-create-modal__flags">
            <label className="flag-item">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => onDraftChange({ ...draft, enabled: event.target.checked })}
              />
              <span>Aktivní</span>
            </label>
          </div>

          <div className="admin-summary-card admin-summary-card--compact admin-create-modal__preview">
            <strong>{draft.title || "Název sekce"}</strong>
            <span className="admin-summary-card__value">{draft.description || "Popis sekce se zobrazí v editoru."}</span>
            <small>
              Klíč: <strong>{draft.key || "sectionKey"}</strong> · pořadí: <strong>{draft.sortOrder}</strong>
            </small>
            <small>
              Ikona: <strong>{draft.icon}</strong>
            </small>
          </div>

          <div className="gallery-confirm__actions">
            <button className="admin-button" type="button" onClick={onClose} disabled={busy}>
              Zrušit
            </button>
            <button className="admin-button admin-button--primary" type="submit" disabled={busy}>
              {busy ? (mode === "edit" ? "Ukládám..." : "Vytvářím...") : mode === "edit" ? "Uložit sekci" : "Vytvořit sekci"}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;
}

function CreateFieldModal({
  open,
  state,
  draft,
  onDraftChange,
  onSubmit,
  onClose,
  busy,
  initialFocusRef,
}: {
  open: boolean;
  state: ITAdminState;
  draft: ITCardFieldDraft;
  onDraftChange: (next: ITCardFieldDraft) => void;
  onSubmit: () => void;
  onClose: () => void;
  busy: boolean;
  initialFocusRef: RefObject<HTMLInputElement>;
}) {
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => initialFocusRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [initialFocusRef, open]);

  return open ? (
    <div className="section-detail-overlay" role="presentation" onClick={onClose}>
      <div
        className="gallery-modal admin-create-modal admin-create-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-field-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="gallery-modal__content admin-create-modal__content">
          <div className="gallery-modal__head">
            <div>
              <span className="eyebrow">
                <Icon name="spark" /> Nové pole
              </span>
              <h4 id="create-field-title">Přidat pole</h4>
              <p>Vytvořte novou definici a pak ji dolaďte v editoru.</p>
            </div>
          </div>

          <form
            className="gallery-modal__editor"
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit();
            }}
          >
            <div className="admin-form-grid admin-form-grid--dense admin-create-modal__grid">
              <label className="admin-field">
                <span>Label</span>
                <input
                  ref={initialFocusRef}
                  type="text"
                  value={draft.label}
                  onChange={(event) => onDraftChange({ ...draft, label: event.target.value })}
                  required
                />
              </label>

              <label className="admin-field">
                <span>Klíč pole</span>
                <input
                  type="text"
                  value={draft.key}
                  onChange={(event) => onDraftChange({ ...draft, key: event.target.value })}
                  placeholder="např. itNote"
                  required
                />
              </label>

              <label className="admin-field">
                <span>Sekce</span>
                <select
                  value={draft.sectionKey}
                  onChange={(event) => onDraftChange({ ...draft, sectionKey: event.target.value as ITCardFieldDraft["sectionKey"] })}
                >
                  {state.cardSections.map((section) => (
                    <option key={section.key} value={section.key}>
                      {section.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="admin-field">
                <span>Typ</span>
                <select
                  value={draft.type}
                  onChange={(event) => onDraftChange({ ...draft, type: event.target.value as ProvozCardFieldType })}
                >
                  <option value="text">text</option>
                  <option value="textarea">textarea</option>
                  <option value="boolean">boolean</option>
                  <option value="date">date</option>
                  <option value="select">select</option>
                </select>
              </label>

              <label className="admin-field">
                <span>Pořadí</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={draft.sortOrder}
                  onChange={(event) => onDraftChange({ ...draft, sortOrder: Number(event.target.value) })}
                />
              </label>

              <label className="admin-field">
                <span>Placeholder</span>
                <input
                  type="text"
                  value={draft.placeholder}
                  onChange={(event) => onDraftChange({ ...draft, placeholder: event.target.value })}
                />
              </label>

              <label className="admin-field admin-field--wide">
                <span>Help text</span>
                <input
                  type="text"
                  value={draft.helpText}
                  onChange={(event) => onDraftChange({ ...draft, helpText: event.target.value })}
                />
              </label>

              <label className="admin-field admin-field--wide">
                <span>Default value</span>
                <input
                  type="text"
                  value={draft.defaultValue}
                  onChange={(event) => onDraftChange({ ...draft, defaultValue: event.target.value })}
                />
              </label>
            </div>

            <div className="flag-grid admin-create-modal__flags">
              <label className="flag-item">
                <input
                  type="checkbox"
                  checked={draft.required}
                  onChange={(event) => onDraftChange({ ...draft, required: event.target.checked })}
                />
                <span>Povinné</span>
              </label>
              <label className="flag-item">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(event) => onDraftChange({ ...draft, enabled: event.target.checked })}
                />
                <span>Aktivní</span>
              </label>
            </div>

            {draft.type === "select" ? (
              <label className="admin-field admin-field--full">
                <span>Možnosti selectu</span>
                <textarea
                  rows={4}
                  value={draft.selectOptions}
                  onChange={(event) => onDraftChange({ ...draft, selectOptions: event.target.value })}
                  placeholder={"value1|Label 1\nvalue2|Label 2"}
                />
              </label>
            ) : null}

            <div className="gallery-confirm__actions">
              <button className="admin-button" type="button" onClick={onClose} disabled={busy}>
                Zrušit
              </button>
              <button className="admin-button admin-button--primary" type="submit" disabled={busy}>
                {busy ? "Vytvářím..." : "Vytvořit pole"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  ) : null;
}

export function AdminPage() {
  const [state, setState] = useState<ITAdminState | null>(null);
  const [draft, setDraft] = useState<ITAppConfigDraft | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [fieldSaving, setFieldSaving] = useState(false);
  const [fieldDeleting, setFieldDeleting] = useState(false);
  const [createSectionSaving, setCreateSectionSaving] = useState(false);
  const [createFieldSaving, setCreateFieldSaving] = useState(false);
  const [selectedSectionKey, setSelectedSectionKey] = useState<string>("access");
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [fieldDraft, setFieldDraft] = useState<ITCardFieldDraft | null>(null);
  const [createSectionModalOpen, setCreateSectionModalOpen] = useState(false);
  const [sectionEditorMode, setSectionEditorMode] = useState<"create" | "edit">("create");
  const [editingSectionKey, setEditingSectionKey] = useState<string | null>(null);
  const [createFieldModalOpen, setCreateFieldModalOpen] = useState(false);
  const [createSectionDraft, setCreateSectionDraft] = useState<CreateSectionDraft>({
    key: "",
    title: "",
    description: "",
    sortOrder: 0,
    enabled: true,
    icon: "section",
  });
  const [createFieldDraft, setCreateFieldDraft] = useState<ITCardFieldDraft | null>(null);
  const [fieldSearch, setFieldSearch] = useState("");
  const [fieldStatusFilter, setFieldStatusFilter] = useState<"all" | "enabled" | "disabled">("all");
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [draggingSectionKey, setDraggingSectionKey] = useState<string | null>(null);
  const [openOverflowMenu, setOpenOverflowMenu] = useState<{ kind: "section" | "field"; id: string } | null>(null);
  const [fieldDeletePrompt, setFieldDeletePrompt] = useState<FieldDeletePrompt | null>(null);
  const [sectionDeletePrompt, setSectionDeletePrompt] = useState<SectionDeletePrompt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  const createSectionInitialFocusRef = useRef<HTMLInputElement | null>(null);
  const createFieldInitialFocusRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setError(null);
        const nextState = await loadAdminState();
        if (cancelled) return;
        setState(nextState);
        setDraft(toDraft(nextState.config));
        setSelectedRunId(nextState.syncRuns[0]?.id ?? null);
      } catch (loadError) {
        if (cancelled) return;
        setError(loadError instanceof Error ? loadError.message : "Admin data se nepodařilo načíst.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!state) return;
    if (selectedRunId && state.syncRuns.some((run) => run.id === selectedRunId)) return;
    setSelectedRunId(state.syncRuns[0]?.id ?? null);
  }, [state, selectedRunId]);

  useEffect(() => {
    if (!state) return;
    const nextSection = state.cardSections.find((section) => section.key === selectedSectionKey) ?? state.cardSections[0];
    if (nextSection && nextSection.key !== selectedSectionKey) {
      setSelectedSectionKey(nextSection.key);
    }
    const nextField =
      state.cardFieldDefinitions.find((field) => field.id === selectedFieldId) ?? 
      state.cardFieldDefinitions.find((field) => field.sectionKey === nextSection?.key) ??
      null;
    setSelectedFieldId(nextField?.id ?? null);
    setFieldDraft(toFieldDraft(nextField));
  }, [selectedFieldId, selectedSectionKey, state]);

  useEffect(() => {
    if (!openOverflowMenu) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest("[data-admin-overflow]")) return;
      setOpenOverflowMenu(null);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [openOverflowMenu]);

  useEffect(() => {
    if (!createSectionModalOpen && !createFieldModalOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (createFieldModalOpen) {
          closeCreateFieldModal();
        } else if (createSectionModalOpen) {
          closeCreateSectionModal();
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [createFieldModalOpen, createSectionModalOpen]);

  const selectedRun = useMemo(
    () => state?.syncRuns.find((run) => run.id === selectedRunId) ?? state?.syncRuns[0] ?? null,
    [selectedRunId, state]
  );

  const selectedLogs = useMemo(() => {
    if (!state || !selectedRun) return [];
    return state.syncRunLogs.filter((log) => log.runId === selectedRun.id);
  }, [selectedRun, state]);

  const cardFieldsBySection = useMemo(() => {
    const map = new Map<string, ITAdminState["cardFieldDefinitions"]>();
    if (!state) return map;
    for (const section of state.cardSections) {
      map.set(section.key, []);
    }
    for (const field of state.cardFieldDefinitions) {
      const current = map.get(field.sectionKey) ?? [];
      map.set(
        field.sectionKey,
        [...current, field].sort((left, right) => {
          if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
          return left.key.localeCompare(right.key, "cs");
        })
      );
    }
    return map;
  }, [state]);

  const selectedField = useMemo(
    () => state?.cardFieldDefinitions.find((field) => field.id === selectedFieldId) ?? null,
    [selectedFieldId, state]
  );

  const sectionRows = useMemo(() => {
    if (!state) return [];
    const query = normalizeText(fieldSearch.trim());

    return state.cardSections.map((section) => {
      const fields = cardFieldsBySection.get(section.key) ?? [];
      const activeCount = fields.filter((field) => field.enabled).length;
      const requiredCount = fields.filter((field) => field.enabled && field.required).length;
      const disabledCount = fields.filter((field) => !field.enabled).length;
      const filteredFields = fields.filter((field) => {
        if (fieldStatusFilter === "enabled" && !field.enabled) return false;
        if (fieldStatusFilter === "disabled" && field.enabled) return false;
        if (!query) return true;
        return normalizeText(`${field.label} ${field.key}`).includes(query);
      });

      return {
        section,
        fields: filteredFields,
        activeCount,
        requiredCount,
        disabledCount,
      };
    });
  }, [cardFieldsBySection, fieldSearch, fieldStatusFilter, state]);

  async function refreshState(nextSelectedRunId?: string | null) {
    const nextState = await loadAdminState();
    setState(nextState);
    setDraft(toDraft(nextState.config));
    setSelectedRunId(nextSelectedRunId ?? nextState.syncRuns[0]?.id ?? null);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;

    try {
      setSaving(true);
      setError(null);
      const nextState = await saveAdminConfig({
        ...draft,
        sourceWorkbook: normalizeWorkbookPath(draft.sourceWorkbook),
        worksheetName: draft.worksheetName.trim(),
      });
      setState((current) => (current ? { ...current, ...nextState } : current));
      setDraft(toDraft(nextState.config));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Konfiguraci se nepodařilo uložit.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSync() {
    try {
      setSyncing(true);
      setError(null);
      const nextState = await runAdminSync();
      setState((current) => (current ? { ...current, ...nextState } : current));
      setDraft(toDraft(nextState.config));
      setSelectedRunId(nextState.syncRuns[0]?.id ?? null);
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : "Sync se nepodařilo spustit.");
    } finally {
      setSyncing(false);
    }
  }

  function focusReturnTarget() {
    window.setTimeout(() => {
      modalReturnFocusRef.current?.focus();
      modalReturnFocusRef.current = null;
    }, 0);
  }

  function closeCreateSectionModal() {
    setCreateSectionModalOpen(false);
    setCreateSectionSaving(false);
    setSectionEditorMode("create");
    setEditingSectionKey(null);
    setSectionDeletePrompt(null);
    focusReturnTarget();
  }

  function closeCreateFieldModal() {
    setCreateFieldModalOpen(false);
    setCreateFieldSaving(false);
    setFieldDeletePrompt(null);
    focusReturnTarget();
  }

  function openCreateSectionModal(trigger?: HTMLElement | null) {
    modalReturnFocusRef.current = trigger ?? null;
    setFieldDeletePrompt(null);
    setSectionDeletePrompt(null);
    setSectionEditorMode("create");
    setEditingSectionKey(null);
    setCreateSectionDraft(toSectionDraft(null, getNextSectionSortOrder(state?.cardSections ?? [])));
    setCreateSectionModalOpen(true);
    setOpenOverflowMenu(null);
  }

  function openEditSectionModal(section: ProvozCardSectionDefinition, trigger?: HTMLElement | null) {
    modalReturnFocusRef.current = trigger ?? null;
    setFieldDeletePrompt(null);
    setSectionDeletePrompt(null);
    setSectionEditorMode("edit");
    setEditingSectionKey(section.key);
    setCreateSectionDraft(toSectionDraft(section));
    setCreateSectionModalOpen(true);
    setOpenOverflowMenu(null);
  }

  function openCreateFieldModal(sectionKey?: string, trigger?: HTMLElement | null) {
    const currentSection =
      state?.cardSections.find((section) => section.key === (sectionKey ?? selectedSectionKey)) ??
      state?.cardSections[0];
    if (!currentSection) return;
    const sectionFields = sortCardFieldsByPosition(
      state?.cardFieldDefinitions.filter((entry) => entry.sectionKey === currentSection.key) ?? []
    );
    modalReturnFocusRef.current = trigger ?? null;
    setFieldDeletePrompt(null);
    setSectionDeletePrompt(null);
    setCreateFieldDraft({
      id: "",
      key: "",
      sectionKey: currentSection.key,
      label: "",
      type: "text",
      required: false,
      placeholder: "",
      helpText: "",
      sortOrder: sectionFields.length ? sectionFields[sectionFields.length - 1].sortOrder + 10 : 0,
      enabled: true,
      defaultValue: "",
      selectOptions: "",
    });
    setCreateFieldModalOpen(true);
    setOpenOverflowMenu(null);
  }

  function closeFieldEditor() {
    setSelectedFieldId(null);
    setFieldDraft(null);
  }

  function openSectionDeletePrompt(section: ProvozCardSectionDefinition, fieldCount: number) {
    closeFieldEditor();
    setFieldDeletePrompt(null);
    setSectionDeletePrompt({ section, fieldCount });
  }

  function openFieldDeletePrompt(field: ITAdminState["cardFieldDefinitions"][number] | null) {
    if (!field) return;
    setSectionDeletePrompt(null);
    setFieldDeletePrompt({ field });
  }

  async function refreshCardDefinitionsState() {
    const nextState = await loadAdminState();
    setState(nextState);
    return nextState;
  }

  async function handleSectionDelete(section: ProvozCardSectionDefinition) {
    if (!state) return;
    try {
      setSaving(true);
      setError(null);
      setNotice(null);
      const refreshedState = await refreshCardDefinitionsState();
      const liveSection = refreshedState.cardSections.find((entry) => entry.key === section.key) ?? null;
      if (!liveSection) {
        const fallbackSection = refreshedState.cardSections[0] ?? null;
        const fallbackField = fallbackSection
          ? sortCardFieldsByPosition(refreshedState.cardFieldDefinitions.filter((field) => field.sectionKey === fallbackSection.key))[0] ?? null
          : null;
        setSelectedSectionKey(fallbackSection?.key ?? "");
        setSelectedFieldId(fallbackField?.id ?? null);
        setFieldDraft(fallbackField ? toFieldDraft(fallbackField) : null);
        setFieldDeletePrompt(null);
        setSectionDeletePrompt(null);
        setNotice(`Sekce "${section.title}" už byla odstraněna. Zobrazuji aktuální stav.`);
        return;
      }

      const nextState = await deleteCardSectionDefinition(liveSection.key);
      const nextSections = nextState.cardSections;
      const nextSection = nextSections[0] ?? null;
      const nextField = nextSection
        ? sortCardFieldsByPosition(nextState.cardFieldDefinitions.filter((field) => field.sectionKey === nextSection.key))[0] ?? null
        : null;
      setState((current) => (current ? { ...current, ...nextState } : current));
      setSelectedSectionKey(nextSection?.key ?? "");
      setSelectedFieldId(nextField?.id ?? null);
      setFieldDraft(nextField ? toFieldDraft(nextField) : null);
      setFieldDeletePrompt(null);
      setSectionDeletePrompt(null);
      setNotice(`Sekce "${section.title}" byla smazána.`);
    } catch (deleteError) {
      if (deleteError instanceof Error && /Section definition not found\./i.test(deleteError.message)) {
        try {
          const nextState = await refreshCardDefinitionsState();
          const fallbackSection = nextState.cardSections[0] ?? null;
          const fallbackField = fallbackSection
            ? sortCardFieldsByPosition(nextState.cardFieldDefinitions.filter((field) => field.sectionKey === fallbackSection.key))[0] ?? null
            : null;
          setSelectedSectionKey(fallbackSection?.key ?? "");
          setSelectedFieldId(fallbackField?.id ?? null);
          setFieldDraft(fallbackField ? toFieldDraft(fallbackField) : null);
          setFieldDeletePrompt(null);
          setSectionDeletePrompt(null);
          setNotice(`Sekce "${section.title}" už byla odstraněna. Zobrazuji aktuální stav.`);
          return;
        } catch {
          // fall through to the standard error banner
        }
      }
      setError(deleteError instanceof Error ? deleteError.message : "Sekci se nepodařilo smazat.");
    } finally {
      setSaving(false);
    }
  }

  async function handleFieldDelete(field: ITAdminState["cardFieldDefinitions"][number] | null = fieldDeletePrompt?.field ?? selectedField) {
    if (!state || !field) return;
    try {
      setFieldDeleting(true);
      setError(null);
      setNotice(null);
      const refreshedState = await refreshCardDefinitionsState();
      const liveField =
        refreshedState.cardFieldDefinitions.find((entry) => entry.id === field.id) ??
        refreshedState.cardFieldDefinitions.find((entry) => entry.key === field.key) ??
        null;
      if (!liveField) {
        const fallbackSection = refreshedState.cardSections.find((section) => section.key === field.sectionKey) ?? refreshedState.cardSections[0] ?? null;
        const fallbackField = fallbackSection
          ? sortCardFieldsByPosition(refreshedState.cardFieldDefinitions.filter((entry) => entry.sectionKey === fallbackSection.key))[0] ?? null
          : null;
        setSelectedSectionKey(fallbackSection?.key ?? "");
        setSelectedFieldId(fallbackField?.id ?? null);
        setFieldDraft(fallbackField ? toFieldDraft(fallbackField) : null);
        setFieldDeletePrompt(null);
        setNotice(`Pole "${field.label || field.key}" už bylo odstraněno. Zobrazuji aktuální stav.`);
        return;
      }

      const sectionKey = liveField.sectionKey;
      const previousSectionFields = sortCardFieldsByPosition(
        refreshedState.cardFieldDefinitions.filter((entry) => entry.sectionKey === sectionKey),
      );
      const previousIndex = previousSectionFields.findIndex((entry) => entry.id === liveField.id);
      const nextState = await deleteCardFieldDefinition(liveField.id);
      const nextSectionFields = sortCardFieldsByPosition(
        nextState.cardFieldDefinitions.filter((entry) => entry.sectionKey === sectionKey),
      );
      const fallbackField = nextSectionFields[previousIndex] ?? nextSectionFields[previousIndex - 1] ?? null;

      setState((current) => (current ? { ...current, ...nextState } : current));
      setSelectedSectionKey(sectionKey);
      setSelectedFieldId(fallbackField?.id ?? null);
      setFieldDraft(fallbackField ? toFieldDraft(fallbackField) : null);
      setFieldDeletePrompt(null);
      setNotice(`Pole "${field.label || field.key}" bylo smazáno.`);
    } catch (fieldError) {
      if (fieldError instanceof Error && /Field definition not found\./i.test(fieldError.message)) {
        try {
          const nextState = await refreshCardDefinitionsState();
          const fallbackSectionExists = nextState.cardSections.some((section) => section.key === field.sectionKey);
          const sectionKey = fallbackSectionExists ? field.sectionKey : nextState.cardSections[0]?.key ?? "";
          const sectionFields = sortCardFieldsByPosition(
            nextState.cardFieldDefinitions.filter((entry) => entry.sectionKey === sectionKey),
          );
          const fallbackField = sectionFields[0] ?? null;
          setSelectedSectionKey(sectionKey);
          setSelectedFieldId(fallbackField?.id ?? null);
          setFieldDraft(fallbackField ? toFieldDraft(fallbackField) : null);
          setFieldDeletePrompt(null);
          setNotice(`Pole "${field.label || field.key}" už bylo odstraněno. Zobrazuji aktuální stav.`);
          return;
        } catch {
          // fall through to the standard error banner
        }
      }
      setError(fieldError instanceof Error ? fieldError.message : "Pole se nepodařilo smazat.");
    } finally {
      setFieldDeleting(false);
    }
  }

  async function handleCreateSectionSubmit() {
    if (!state) return;
    const isEditMode = sectionEditorMode === "edit";
    try {
      setCreateSectionSaving(true);
      setError(null);
      setNotice(null);
      const validationError = validateSectionDraft(
        createSectionDraft,
        isEditMode && editingSectionKey
          ? state.cardSections.filter((section) => section.key !== editingSectionKey)
          : state.cardSections,
      );
      if (validationError) throw new Error(validationError);
      const payload = {
        key: createSectionDraft.key.trim(),
        title: createSectionDraft.title.trim(),
        description: createSectionDraft.description.trim(),
        sortOrder: Number(createSectionDraft.sortOrder),
        enabled: createSectionDraft.enabled,
        icon: createSectionDraft.icon,
      };
      const nextState =
        isEditMode && editingSectionKey
          ? await updateCardSectionDefinition(editingSectionKey, payload)
          : await createCardSectionDefinition(payload);
      const updatedSection =
        nextState.cardSections.find((section) => section.key === payload.key) ?? null;
      const fallbackSection = updatedSection ?? nextState.cardSections[0] ?? null;
      setState((current) => (current ? { ...current, ...nextState } : current));
      setSelectedSectionKey(fallbackSection?.key ?? "");
      setSelectedFieldId(null);
      setFieldDraft(null);
      setSectionDeletePrompt(null);
      setFieldDeletePrompt(null);
      setCollapsedSections((current) => ({ ...current, [fallbackSection?.key ?? ""]: false }));
      closeCreateSectionModal();
      setNotice(
        fallbackSection
          ? isEditMode
            ? `Sekce "${fallbackSection.title}" byla upravena.`
            : `Sekce "${fallbackSection.title}" byla přidána.`
          : isEditMode
            ? "Sekce byla upravena."
            : "Sekce byla přidána.",
      );
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Sekci se nepodařilo přidat.");
    } finally {
      setCreateSectionSaving(false);
    }
  }

  async function handleCreateFieldSubmit() {
    if (!state || !createFieldDraft) return;
    try {
      setCreateFieldSaving(true);
      setError(null);
      setNotice(null);
      const validationError = validateFieldDraft(createFieldDraft, state.cardFieldDefinitions);
      if (validationError) throw new Error(validationError);
      const payload = fieldDraftToPayload(createFieldDraft);
      const nextState = await createCardFieldDefinition(payload);
      const nextField =
        nextState.cardFieldDefinitions.find((field) => field.key === payload.key && field.sectionKey === payload.sectionKey) ?? null;
      setState((current) => (current ? { ...current, ...nextState } : current));
      setSelectedSectionKey(payload.sectionKey);
      setSelectedFieldId(nextField?.id ?? null);
      setFieldDraft(nextField ? toFieldDraft(nextField) : null);
      setSectionDeletePrompt(null);
      setFieldDeletePrompt(null);
      setCollapsedSections((current) => ({ ...current, [payload.sectionKey]: false }));
      closeCreateFieldModal();
      setNotice(nextField ? `Pole "${nextField.label}" bylo přidáno.` : "Pole bylo přidáno.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Pole se nepodařilo přidat.");
    } finally {
      setCreateFieldSaving(false);
    }
  }

  async function handleFieldSave() {
    if (!state || !fieldDraft) return;
    try {
      setFieldSaving(true);
      setError(null);
      const validationError = validateFieldDraft(fieldDraft, state.cardFieldDefinitions);
      if (validationError) {
        throw new Error(validationError);
      }
      const payload = fieldDraftToPayload(fieldDraft);
      const nextState =
        selectedFieldId && selectedField
          ? await updateCardFieldDefinition(selectedField.id, payload)
          : await createCardFieldDefinition(payload);
      setState({ ...state, ...nextState });
      const nextField = nextState.cardFieldDefinitions.find((field) => field.key === payload.key) ?? null;
      setSelectedFieldId(nextField?.id ?? null);
      setFieldDraft(toFieldDraft(nextField));
    } catch (fieldError) {
      setError(fieldError instanceof Error ? fieldError.message : "Pole se nepodařilo uložit.");
    } finally {
      setFieldSaving(false);
    }
  }

  async function handleFieldToggle(field: ITAdminState["cardFieldDefinitions"][number] | null = selectedField) {
    if (!field) return;
    try {
      setFieldSaving(true);
      setError(null);
      const nextState = await disableCardFieldDefinition(field.id, !field.enabled);
      setState({ ...state!, ...nextState });
      const nextField = nextState.cardFieldDefinitions.find((entry) => entry.id === field.id) ?? null;
      setSelectedFieldId(nextField?.id ?? null);
      setFieldDraft(toFieldDraft(nextField));
    } catch (fieldError) {
      setError(fieldError instanceof Error ? fieldError.message : "Stav pole se nepodařilo upravit.");
    } finally {
      setFieldSaving(false);
    }
  }

  function toggleSectionCollapsed(sectionKey: string) {
    setCollapsedSections((current) => ({ ...current, [sectionKey]: !current[sectionKey] }));
  }

  async function swapSectionOrder(sourceKey: string, targetKey: string) {
    if (!state || sourceKey === targetKey) return;
    const source = state.cardSections.find((section) => section.key === sourceKey);
    const target = state.cardSections.find((section) => section.key === targetKey);
    if (!source || !target) return;

    try {
      setSaving(true);
      setError(null);
      await updateCardSectionDefinition(source.key, {
        key: source.key,
        title: source.title,
        description: source.description,
        sortOrder: target.sortOrder,
        enabled: source.enabled,
        icon: source.icon ?? "section",
      });
      const second = await updateCardSectionDefinition(target.key, {
        key: target.key,
        title: target.title,
        description: target.description,
        sortOrder: source.sortOrder,
        enabled: target.enabled,
        icon: target.icon ?? "section",
      });
      setState((current) => (current ? { ...current, ...second } : current));
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : "Pořadí sekce se nepodařilo upravit.");
    } finally {
      setSaving(false);
    }
  }

  async function cycleSectionIcon(section: ProvozCardSectionDefinition, direction: -1 | 1 = 1) {
    if (!state) return;
    try {
      setSaving(true);
      setError(null);
      const nextIcon = getNextSectionIcon(section.icon ?? getSectionIcon(section.key), direction);
      const nextState = await updateCardSectionDefinition(section.key, {
        key: section.key,
        title: section.title,
        description: section.description,
        sortOrder: section.sortOrder,
        enabled: section.enabled,
        icon: nextIcon,
      });
      setState((current) => (current ? { ...current, ...nextState } : current));
      if (editingSectionKey === section.key && createSectionModalOpen) {
        setCreateSectionDraft((current) => ({ ...current, icon: nextIcon }));
      }
    } catch (iconError) {
      setError(iconError instanceof Error ? iconError.message : "Ikonu se nepodařilo upravit.");
    } finally {
      setSaving(false);
    }
  }

  async function moveSection(sectionKey: string, direction: -1 | 1) {
    if (!state) return;
    const sections = [...state.cardSections].sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key, "cs"));
    const index = sections.findIndex((section) => section.key === sectionKey);
    const target = sections[index + direction];
    if (!target) return;
    await swapSectionOrder(sectionKey, target.key);
  }

  function moveField(fieldId: string, direction: -1 | 1) {
    if (!state) return;
    const field = state.cardFieldDefinitions.find((entry) => entry.id === fieldId);
    if (!field) return;
    const sectionFields = state.cardFieldDefinitions
      .filter((entry) => entry.sectionKey === field.sectionKey)
      .sort((left, right) => left.sortOrder - right.sortOrder || left.key.localeCompare(right.key, "cs"));
    const index = sectionFields.findIndex((entry) => entry.id === field.id);
    const target = sectionFields[index + direction];
    if (!target) return;
    const nextSortOrder = target.sortOrder;
    void (async () => {
      try {
        setFieldSaving(true);
        setError(null);
        const nextState = await updateCardFieldDefinition(
          field.id,
          fieldDraftToPayload({
            ...toFieldDraft(field),
            sortOrder: nextSortOrder,
          })
        );
        setState({ ...state, ...nextState });
      } catch (moveError) {
        setError(moveError instanceof Error ? moveError.message : "Pořadí pole se nepodařilo upravit.");
      } finally {
        setFieldSaving(false);
      }
    })();
  }

  const allowManualSync = draft?.runtimeFlags.allowManualSync ?? false;
  const detailedLogs = draft?.runtimeFlags.enableDetailedLogs ?? false;
  const dryRun = draft?.runtimeFlags.dryRun ?? false;

  if (loading) {
  return (
    <div className="app-shell admin-shell">
      <header className="topbar admin-topbar">
        <div className="brand-block">
          <Icon name="shield" className="topbar-brand-icon" />
          <div className="brand-copy">
            <span className="eyebrow">IT admin</span>
            <h1>Admin vrstva</h1>
            <p>Načítám IT-owned konfiguraci a běhy.</p>
          </div>
          </div>
        </header>
        <main className="admin-content">
          <div className="empty-state">Načítám admin data...</div>
        </main>
      </div>
    );
  }

  if (!state || !draft) {
  return (
    <div className="app-shell admin-shell">
      <header className="topbar admin-topbar">
        <div className="brand-block">
          <Icon name="shield" className="topbar-brand-icon" />
          <div className="brand-copy">
            <span className="eyebrow">IT admin</span>
            <h1>Admin vrstva</h1>
            <p>Samostatná IT vrstva nad syncem a auditním logem.</p>
          </div>
          </div>
        </header>
        <main className="admin-content">
          <div className="empty-state">{error ?? "Admin data nejsou k dispozici."}</div>
        </main>
      </div>
    );
  }

  const syncRuns = state.syncRuns;
  const auditEntries = state.adminAudit;
  const visibleRuns = syncRuns.slice(0, 5);
  const visibleLogs = selectedLogs.slice(0, 8);
  const visibleAuditEntries = auditEntries.slice(0, 6);
  const hasSections = state.cardSections.length > 0;

  return (
    <div className="app-shell admin-shell">
      <header className="topbar admin-topbar">
        <div className="brand-block">
          <Icon name="shield" className="topbar-brand-icon" />
          <div className="brand-copy">
            <span className="eyebrow">IT admin</span>
            <h1>Admin vrstva</h1>
            <p>IT-owned konfigurace, ruční sync, běhy, logy a audit.</p>
          </div>
        </div>

        <div className="topbar-metrics" aria-label="Souhrn admin vrstvy">
          <article>
            <Icon name="settings" className="topbar-icon" />
            <strong>{draft.provider}</strong>
            <span>provider</span>
          </article>
          <article>
            <Icon name="calendar" className="topbar-icon" />
            <strong>{draft.syncMode}</strong>
            <span>sync režim</span>
          </article>
          <article>
            <Icon name="history" className="topbar-icon" />
            <strong>{syncRuns.length}</strong>
            <span>sync běhů</span>
          </article>
          <article>
            <Icon name="section" className="topbar-icon" />
            <strong>{auditEntries.length}</strong>
            <span>auditů</span>
          </article>
        </div>
      </header>

      <main className="admin-content">
        {error ? <div className="admin-banner admin-banner--error">{error}</div> : null}
        {notice ? <div className="admin-banner admin-banner--success">{notice}</div> : null}

        <section className="admin-panel admin-main-editor">
          <div className="panel-head panel-head--compact">
            <div>
              <span className="eyebrow">
                <Icon name="section" /> IT_CardFieldDefinition
              </span>
              <h2>Definice polí a editor polí</h2>
              <p>Hlavní pracovní plocha. Seznam vlevo, detail a editace vpravo.</p>
            </div>
            <div className="panel-head-meta">
              <span className="meta-chip">
                <Icon name="section" /> {state.cardFieldDefinitions.length} polí
              </span>
            </div>
          </div>

          <div className="admin-toolbar admin-toolbar--sticky">
            <label className="admin-field admin-field--compact">
              <span>Hledat pole</span>
              <input
                type="search"
                value={fieldSearch}
                onChange={(event) => setFieldSearch(event.target.value)}
                placeholder="label nebo key"
              />
            </label>

            <label className="admin-field admin-field--compact">
              <span>Filtr stav</span>
              <select value={fieldStatusFilter} onChange={(event) => setFieldStatusFilter(event.target.value as typeof fieldStatusFilter)}>
                <option value="all">vše</option>
                <option value="enabled">aktivní</option>
                <option value="disabled">vypnuté</option>
              </select>
            </label>

            <div className="action-row admin-toolbar__actions">
              <button
                className="admin-button admin-button--primary"
                type="button"
                onClick={(event) => openCreateSectionModal(event.currentTarget)}
                disabled={createSectionSaving || createFieldSaving}
              >
                <Icon name="section" />
                Přidat sekci
              </button>
              <button
                className="admin-button admin-button--primary"
                type="button"
                onClick={(event) => openCreateFieldModal(selectedSectionKey, event.currentTarget)}
                disabled={!state.cardSections.length || createSectionSaving || createFieldSaving}
                title={state.cardSections.length ? "Přidat nové pole" : "Nejprve vytvořte sekci"}
              >
                <Icon name="spark" />
                Přidat pole
              </button>
              <button className="admin-button" type="button" onClick={() => setCollapsedSections({})}>
                <Icon name="section" />
                Rozbalit vše
              </button>
              <button
                className="admin-button"
                type="button"
                onClick={() =>
                  setCollapsedSections(
                    state.cardSections.reduce<Record<string, boolean>>((acc, section) => {
                      acc[section.key] = true;
                      return acc;
                    }, {})
                  )
                }
              >
                <Icon name="section" />
                Sbalit vše
              </button>
            </div>
          </div>

          {hasSections ? (
            <div className="card-definitions-layout">
              <aside className="card-section-list">
                {state.cardSections.map((section, index) => {
                  const fields = cardFieldsBySection.get(section.key) ?? [];
                  return (
                    <div
                      key={section.key}
                      className={`card-section-nav-item ${draggingSectionKey === section.key ? "card-section-nav-item--dragging" : ""}`}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        event.preventDefault();
                        if (draggingSectionKey && draggingSectionKey !== section.key) {
                          void swapSectionOrder(draggingSectionKey, section.key);
                        }
                        setDraggingSectionKey(null);
                      }}
                    >
                      <button
                        type="button"
                        draggable
                        onDragStart={() => setDraggingSectionKey(section.key)}
                        onDragEnd={() => setDraggingSectionKey(null)}
                        className={`card-section-chip ${selectedSectionKey === section.key ? "card-section-chip--active" : ""} ${draggingSectionKey === section.key ? "card-section-chip--dragging" : ""}`}
                        onClick={() => {
                          setOpenOverflowMenu(null);
                          setSelectedSectionKey(section.key);
                          setCollapsedSections((current) => ({ ...current, [section.key]: false }));
                          const firstField = fields[0] ?? null;
                          setSelectedFieldId(firstField?.id ?? null);
                          setFieldDraft(toFieldDraft(firstField));
                        }}
                      >
                        <Icon name={getSectionIconName(section)} />
                        <strong>{section.title}</strong>
                        <span>{fields.length} polí</span>
                      </button>
                      <OverflowMenu
                        id={`nav-${section.key}`}
                        open={openOverflowMenu?.kind === "section" && openOverflowMenu.id === `nav:${section.key}`}
                        onClose={() => setOpenOverflowMenu(null)}
                        onToggle={() =>
                          setOpenOverflowMenu((current) =>
                            current?.kind === "section" && current.id === `nav:${section.key}`
                              ? null
                              : { kind: "section", id: `nav:${section.key}` }
                          )
                        }
                        items={[
                          {
                            label: "Přidat pole",
                            icon: "spark",
                            onSelect: () => openCreateFieldModal(section.key),
                            disabled: createFieldSaving || createSectionSaving,
                          },
                          {
                            label: "Upravit sekci",
                            icon: "settings",
                            onSelect: () => openEditSectionModal(section),
                            disabled: saving || fieldSaving || fieldDeleting,
                          },
                          {
                            label: "Další ikona",
                            icon: "spark",
                            onSelect: () => void cycleSectionIcon(section, 1),
                            disabled: saving || fieldSaving || fieldDeleting,
                          },
                          {
                            label: index > 0 ? "Posunout nahoru" : "Posunout nahoru",
                            icon: "history",
                            onSelect: () => void moveSection(section.key, -1),
                            disabled: index === 0 || saving || fieldSaving || fieldDeleting,
                          },
                          {
                            label: index < state.cardSections.length - 1 ? "Posunout dolů" : "Posunout dolů",
                            icon: "history",
                            onSelect: () => void moveSection(section.key, 1),
                            disabled: index === state.cardSections.length - 1 || saving || fieldSaving || fieldDeleting,
                          },
                          {
                            label: collapsedSections[section.key] ? "Rozbalit sekci" : "Sbalit sekci",
                            icon: "section",
                            onSelect: () => toggleSectionCollapsed(section.key),
                          },
                          {
                            label: "Smazat sekci",
                            icon: "shield",
                            danger: true,
                            onSelect: () => openSectionDeletePrompt(section, fields.length),
                            disabled: saving || fieldSaving || fieldDeleting,
                          },
                        ]}
                      />
                    </div>
                  );
                })}
              </aside>

              <div className="card-definition-editor">
                {sectionRows.map(({ section, fields, activeCount, requiredCount, disabledCount }, index) => {
                  const queryActive = fieldSearch.trim().length > 0 || fieldStatusFilter !== "all";
                  const collapsed = queryActive ? false : collapsedSections[section.key] ?? section.key !== selectedSectionKey;
                  const matchingFields = fields.filter((field) => {
                    if (fieldStatusFilter === "enabled" && !field.enabled) return false;
                    if (fieldStatusFilter === "disabled" && field.enabled) return false;
                    if (!fieldSearch.trim()) return true;
                    return normalizeText(`${field.label} ${field.key}`).includes(normalizeText(fieldSearch.trim()));
                  });

                  return (
                    <section key={section.key} className="section-card section-card--compact">
                      <div className="section-head">
                        <div>
                          <h3>
                            <Icon name={getSectionIconName(section)} className="inline-icon--section" /> {section.title}
                          </h3>
                          <p>{section.description}</p>
                        </div>
                        <div className="section-head-actions">
                          <span className="section-status">
                            {activeCount} aktivních · {requiredCount} povinných · {disabledCount} vypnutých
                          </span>
                          <OverflowMenu
                            id={`card-${section.key}`}
                            open={openOverflowMenu?.kind === "section" && openOverflowMenu.id === `card:${section.key}`}
                            onClose={() => setOpenOverflowMenu(null)}
                            onToggle={() =>
                              setOpenOverflowMenu((current) =>
                                current?.kind === "section" && current.id === `card:${section.key}`
                                  ? null
                                  : { kind: "section", id: `card:${section.key}` }
                              )
                            }
                            items={[
                              {
                                label: "Přidat pole",
                                icon: "spark",
                                onSelect: () => openCreateFieldModal(section.key),
                                disabled: createFieldSaving || createSectionSaving,
                              },
                              {
                                label: "Upravit sekci",
                                icon: "settings",
                                onSelect: () => openEditSectionModal(section),
                                disabled: saving || fieldSaving || fieldDeleting,
                              },
                              {
                                label: "Další ikona",
                                icon: "spark",
                                onSelect: () => void cycleSectionIcon(section, 1),
                                disabled: saving || fieldSaving || fieldDeleting,
                              },
                              {
                                label: "Posunout nahoru",
                                icon: "history",
                                onSelect: () => void moveSection(section.key, -1),
                                disabled: index === 0 || saving || fieldSaving || fieldDeleting,
                              },
                              {
                                label: "Posunout dolů",
                                icon: "history",
                                onSelect: () => void moveSection(section.key, 1),
                                disabled: index === sectionRows.length - 1 || saving || fieldSaving || fieldDeleting,
                              },
                              {
                                label: collapsed ? "Rozbalit sekci" : "Sbalit sekci",
                                icon: "section",
                                onSelect: () => toggleSectionCollapsed(section.key),
                              },
                              {
                                label: "Smazat sekci",
                                icon: "shield",
                                danger: true,
                                onSelect: () => openSectionDeletePrompt(section, activeCount + disabledCount),
                                disabled: saving || fieldSaving || fieldDeleting,
                              },
                            ]}
                          />
                        </div>
                      </div>

                      {collapsed ? null : (
                        <>
                          {matchingFields.length ? (
                            <div className="field-list-compact">
                              {matchingFields.map((field) => {
                                const isSelected = selectedFieldId === field.id;
                                return (
                                  <div
                                    key={field.id}
                                    className={`field-row-compact ${isSelected ? "field-row-compact--selected" : ""}`}
                                  >
                                  <button
                                      type="button"
                                      className="field-row-main"
                                      onClick={() => {
                                        setOpenOverflowMenu(null);
                                        setSelectedSectionKey(section.key);
                                        setSelectedFieldId(field.id);
                                        setFieldDraft(toFieldDraft(field));
                                      }}
                                    >
                                      <Icon name={getFieldTypeIcon(field.type)} className="field-row-icon" />
                                      <strong>{field.label}</strong>
                                      <span>{field.key}</span>
                                      <small>
                                        {field.type} · {field.required ? "required" : "optional"} ·{" "}
                                        {field.enabled ? "aktivní" : "vypnuté"} · sort {field.sortOrder}
                                      </small>
                                    </button>

                                    <OverflowMenu
                                      id={`field-${field.id}`}
                                      open={openOverflowMenu?.kind === "field" && openOverflowMenu.id === `field:${field.id}`}
                                      onClose={() => setOpenOverflowMenu(null)}
                                      onToggle={() =>
                                        setOpenOverflowMenu((current) =>
                                          current?.kind === "field" && current.id === `field:${field.id}`
                                            ? null
                                            : { kind: "field", id: `field:${field.id}` }
                                        )
                                      }
                                      items={[
                                        {
                                          label: "Posunout nahoru",
                                          icon: "history",
                                          onSelect: () => moveField(field.id, -1),
                                          disabled: fieldSaving || fieldDeleting,
                                        },
                                        {
                                          label: "Posunout dolů",
                                          icon: "history",
                                          onSelect: () => moveField(field.id, 1),
                                          disabled: fieldSaving || fieldDeleting,
                                        },
                                        {
                                          label: field.enabled ? "Vypnout pole" : "Zapnout pole",
                                          icon: "shield",
                                          onSelect: () => {
                                            setSelectedFieldId(field.id);
                                            setFieldDraft(toFieldDraft(field));
                                            void handleFieldToggle(field);
                                          },
                                          disabled: fieldSaving || fieldDeleting,
                                        },
                                        {
                                          label: "Smazat pole",
                                          icon: "section",
                                          danger: true,
                                          onSelect: () => openFieldDeletePrompt(field),
                                          disabled: fieldSaving || fieldDeleting,
                                        },
                                      ]}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="empty-state">
                              {fieldSearch.trim().length || fieldStatusFilter !== "all"
                                ? "Žádná pole neodpovídají filtru."
                                : "Sekce zatím neobsahuje žádná pole."}
                              {!fieldSearch.trim().length && fieldStatusFilter === "all" ? (
                                <div className="empty-state__actions">
                                  <button
                                    className="admin-button admin-button--primary"
                                    type="button"
                                    onClick={(event) => openCreateFieldModal(section.key, event.currentTarget)}
                                  >
                                    <Icon name="spark" />
                                    Přidat pole
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          )}
                        </>
                      )}
                    </section>
                  );
                })}

                {sectionDeletePrompt ? (
                  <div className="admin-delete-overlay" role="presentation" onClick={() => setSectionDeletePrompt(null)}>
                    <div
                      className="attachment-confirm admin-section-confirm admin-delete-modal"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="section-delete-title"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="attachment-confirm__head">
                        <div>
                          <span className="eyebrow">
                            <Icon name="section" /> Mazání sekce
                          </span>
                          <h4 id="section-delete-title">{sectionDeletePrompt.section.title}</h4>
                        </div>
                      </div>
                      <p>
                        Opravdu chcete smazat sekci '{sectionDeletePrompt.section.title}'? Sekce obsahuje {sectionDeletePrompt.fieldCount} polí a tato
                        akce je nevratná.
                      </p>
                      <div className="attachment-confirm__meta">
                        <span>{sectionDeletePrompt.section.description}</span>
                        <span>{sectionDeletePrompt.fieldCount} polí</span>
                      </div>
                      <div className="attachment-confirm__actions">
                        <button className="admin-button" type="button" onClick={() => setSectionDeletePrompt(null)} disabled={saving}>
                          Zrušit
                        </button>
                        <button
                          className="admin-button admin-button--danger"
                          type="button"
                          onClick={() => void handleSectionDelete(sectionDeletePrompt.section)}
                          disabled={saving}
                        >
                          {saving ? "Mažu..." : "Smazat sekci"}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}

                {fieldDeletePrompt ? (
                  <div className="admin-delete-overlay" role="presentation" onClick={() => setFieldDeletePrompt(null)}>
                    <div
                      className="attachment-confirm admin-section-confirm admin-delete-modal"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="field-delete-title"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="attachment-confirm__head">
                        <div>
                          <span className="eyebrow">
                            <Icon name="section" /> Mazání pole
                          </span>
                          <h4 id="field-delete-title">{fieldDeletePrompt.field.label || fieldDeletePrompt.field.key}</h4>
                        </div>
                      </div>
                      <p>
                        Opravdu chcete smazat pole '{fieldDeletePrompt.field.label || fieldDeletePrompt.field.key}'? Tato akce je nevratná.
                      </p>
                      <div className="attachment-confirm__meta">
                        <span>{fieldDeletePrompt.field.key}</span>
                        <span>{fieldDeletePrompt.field.type}</span>
                        <span>{fieldDeletePrompt.field.enabled ? "aktivní" : "vypnuté"}</span>
                      </div>
                      <div className="attachment-confirm__actions">
                        <button className="admin-button" type="button" onClick={() => setFieldDeletePrompt(null)} disabled={fieldDeleting}>
                          Zrušit
                        </button>
                        <button
                          className="admin-button admin-button--danger"
                          type="button"
                          onClick={() => void handleFieldDelete(fieldDeletePrompt.field)}
                          disabled={fieldDeleting}
                        >
                          {fieldDeleting ? "Mažu..." : "Smazat pole"}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}

                <CreateSectionModal
                  open={createSectionModalOpen}
                  mode={sectionEditorMode}
                  draft={createSectionDraft}
                  onDraftChange={setCreateSectionDraft}
                  onSubmit={handleCreateSectionSubmit}
                  onClose={closeCreateSectionModal}
                  busy={createSectionSaving}
                  initialFocusRef={createSectionInitialFocusRef}
                />

                <CreateFieldModal
                  open={createFieldModalOpen}
                  state={state}
                  draft={createFieldDraft ?? {
                    id: "",
                    key: "",
                    sectionKey: selectedSectionKey as ITCardFieldDraft["sectionKey"],
                    label: "",
                    type: "text",
                    required: false,
                    placeholder: "",
                    helpText: "",
                    sortOrder: 0,
                    enabled: true,
                    defaultValue: "",
                    selectOptions: "",
                  }}
                  onDraftChange={(next) => setCreateFieldDraft(next)}
                  onSubmit={handleCreateFieldSubmit}
                  onClose={closeCreateFieldModal}
                  busy={createFieldSaving}
                  initialFocusRef={createFieldInitialFocusRef}
                />

                {fieldDraft ? (
                  <FieldEditorPanel
                    state={state}
                    fieldDraft={fieldDraft}
                    selectedField={selectedField}
                    selectedSectionKey={selectedSectionKey}
                    fieldSaving={fieldSaving}
                    onFieldDraftChange={(next) => setFieldDraft(next)}
                    onFieldSave={handleFieldSave}
                    onFieldToggle={handleFieldToggle}
                    onFieldDelete={openFieldDeletePrompt}
                  />
                ) : (
                  <div className="empty-state">
                    {hasSections ? "Vyberte nebo založte pole pro úpravu." : "Nejsou definovány žádné sekce."}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="empty-state admin-empty-state">
              <div>
                <strong>Nejsou definovány žádné sekce.</strong>
                <p>Nejprve vytvořte sekci, abyste mohli začít definovat pole.</p>
              </div>
              <button className="admin-button admin-button--primary" type="button" onClick={(event) => openCreateSectionModal(event.currentTarget)}>
                <Icon name="section" />
                Přidat sekci
              </button>
            </div>
          )}
        </section>

        <div className="admin-summary-grid">
          <article className="admin-summary-card">
            <div className="admin-summary-card__head">
              <span className="eyebrow">
                <Icon name="settings" /> Zdroj a typ entity
              </span>
              <span className="status-chip status-chip--muted">Aktuální</span>
            </div>
            <strong>{draft.provider}</strong>
            <span className="admin-summary-card__value">{draft.sourceWorkbook || "—"}</span>
            <small>Worksheet: {draft.worksheetName || "—"}</small>
          </article>

          <article className="admin-summary-card">
            <div className="admin-summary-card__head">
              <span className="eyebrow">
                <Icon name="shield" /> Runtime flagy
              </span>
              <span className="status-chip status-chip--muted">Rychlý přehled</span>
            </div>
            <strong>{allowManualSync ? "Ruční sync povolen" : "Ruční sync vypnut"}</strong>
            <span className="admin-summary-card__value">{detailedLogs ? "Detailní logy zapnuté" : "Detailní logy vypnuté"}</span>
            <small>{dryRun ? "Dry run aktivní" : "Dry run neaktivní"}</small>
          </article>

          <article className="admin-summary-card">
            <div className="admin-summary-card__head">
              <span className="eyebrow">
                <Icon name="history" /> Stav synchronizace
              </span>
              <span className={`status-chip ${statusClass(selectedRun?.status ?? "running")}`}>
                {selectedRun ? statusLabel(selectedRun.status) : "—"}
              </span>
            </div>
            <strong>{selectedRun ? formatDateTime(selectedRun.startedAt) : "Bez vybraného běhu"}</strong>
            <span className="admin-summary-card__value">{selectedRun ? formatDuration(selectedRun.durationMs) : "—"}</span>
            <small>{selectedRun ? `Poslední běh ${selectedRun.id}` : "Vyberte běh v přehledu níže."}</small>
          </article>

          <article className="admin-summary-card">
            <div className="admin-summary-card__head">
              <span className="eyebrow">
                <Icon name="calendar" /> Retence a limity
              </span>
              <span className="status-chip status-chip--muted">Správa dat</span>
            </div>
            <strong>{draft.housekeeping.syncRunRetentionDays} / {draft.housekeeping.syncLogRetentionDays} dní</strong>
            <span className="admin-summary-card__value">Max logů: {draft.housekeeping.maxLogsPerRun}</span>
            <small>Aktualizováno {formatDateTime(state.config.updatedAt)}</small>
          </article>
        </div>

        <details className="admin-collapsible-details" open={false}>
          <summary>
            Detail konfigurace
            <span>Upravit zdroj, flagy a limity</span>
          </summary>
          <section className="admin-panel admin-section-compact">
            <div className="panel-head panel-head--compact">
              <div>
                <span className="eyebrow">
                  <Icon name="settings" /> IT_AppConfig
                </span>
                <h2>Konfigurace a runtime</h2>
                <p>Sbalený detail pro méně časté úpravy a provozní zásahy.</p>
              </div>
              <div className="panel-head-meta">
                <span className="meta-chip"><Icon name="calendar" /> {formatDateTime(state.config.updatedAt)}</span>
                <span className="meta-chip"><Icon name="building" /> {state.config.updatedBy}</span>
              </div>
            </div>

            <form className="admin-form" onSubmit={handleSave}>
              <div className="admin-form-section admin-field--full">
                <div className="admin-form-section__head">
                  <h4>Zdroj a běh</h4>
                  <p>Hlavní konfigurace, podle které se data synchronizují.</p>
                </div>
                <div className="admin-form-grid admin-form-grid--dense">
                  <label className="admin-field admin-field--wide">
                    <span>Cesta / URL ke zdrojovému Excelu</span>
                    <input
                      type="text"
                      value={draft.sourceWorkbook}
                      onChange={(event) => setDraft({ ...draft, sourceWorkbook: event.target.value })}
                      placeholder="C:\\...\\soubor.xlsx nebo https://..."
                      required
                    />
                  </label>

                  <label className="admin-field">
                    <span>Provider</span>
                    <select
                      value={draft.provider}
                      onChange={(event) => setDraft({ ...draft, provider: event.target.value as ITAppConfigDraft["provider"] })}
                    >
                      <option value="mock">mock</option>
                      <option value="sharepoint">sharepoint</option>
                    </select>
                  </label>

                  <label className="admin-field">
                    <span>Sync režim</span>
                    <select
                      value={draft.syncMode}
                      onChange={(event) => setDraft({ ...draft, syncMode: event.target.value as ITAppConfigDraft["syncMode"] })}
                    >
                      <option value="manual">manual</option>
                      <option value="daily">daily</option>
                    </select>
                  </label>

                  <label className="admin-field">
                    <span>Worksheet</span>
                    <input
                      type="text"
                      value={draft.worksheetName}
                      onChange={(event) => setDraft({ ...draft, worksheetName: event.target.value })}
                      required
                    />
                  </label>
                </div>
              </div>

              <div className="admin-form-section">
                <div className="admin-form-section__head">
                  <h4>Runtime flagy</h4>
                  <p>Řídí ruční sync, detail logování i chování bez zápisu.</p>
                </div>
                <div className="flag-grid">
                  <label className="flag-item">
                    <input
                      type="checkbox"
                      checked={draft.runtimeFlags.allowManualSync}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          runtimeFlags: { ...draft.runtimeFlags, allowManualSync: event.target.checked },
                        })
                      }
                    />
                    <span>Povolit ruční sync</span>
                  </label>
                  <label className="flag-item">
                    <input
                      type="checkbox"
                      checked={draft.runtimeFlags.enableDetailedLogs}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          runtimeFlags: { ...draft.runtimeFlags, enableDetailedLogs: event.target.checked },
                        })
                      }
                    />
                    <span>Podrobné logy</span>
                  </label>
                  <label className="flag-item">
                    <input
                      type="checkbox"
                      checked={draft.runtimeFlags.dryRun}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          runtimeFlags: { ...draft.runtimeFlags, dryRun: event.target.checked },
                        })
                      }
                    />
                    <span>Dry run</span>
                  </label>
                </div>
              </div>

              <div className="admin-form-section">
                <div className="admin-form-section__head">
                  <h4>Retence a limity</h4>
                  <p>Délka historie běhů a logů, aby admin zůstal rychlý.</p>
                </div>
                <div className="field-grid">
                  <label className="admin-field">
                    <span>Retention sync běhů (dny)</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={draft.housekeeping.syncRunRetentionDays}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          housekeeping: {
                            ...draft.housekeeping,
                            syncRunRetentionDays: Number(event.target.value),
                          },
                        })
                      }
                    />
                  </label>
                  <label className="admin-field">
                    <span>Retention logů (dny)</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={draft.housekeeping.syncLogRetentionDays}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          housekeeping: {
                            ...draft.housekeeping,
                            syncLogRetentionDays: Number(event.target.value),
                          },
                        })
                      }
                    />
                  </label>
                  <label className="admin-field">
                    <span>Max logů na běh</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={draft.housekeeping.maxLogsPerRun}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          housekeeping: {
                            ...draft.housekeeping,
                            maxLogsPerRun: Number(event.target.value),
                          },
                        })
                      }
                    />
                  </label>
                </div>
              </div>

              <div className="action-row admin-field--full admin-action-bar">
                <button className="admin-button admin-button--primary" type="submit" disabled={saving}>
                  <Icon name="settings" />
                  {saving ? "Ukládám..." : "Uložit konfiguraci"}
                </button>
                <button
                  className="admin-button"
                  type="button"
                  onClick={handleSync}
                  disabled={syncing || !allowManualSync}
                  title={allowManualSync ? "Spustit ruční sync" : "Ruční sync je vypnutý runtime flagem"}
                >
                  <Icon name="play" />
                  {syncing ? "Sync běží..." : "Spustit sync"}
                </button>
                <span className="admin-hint">
                  {dryRun ? "Dry run je zapnutý." : "Dry run je vypnutý."} {detailedLogs ? "Podrobné logy jsou zapnuté." : "Podrobné logy jsou vypnuté."}
                </span>
              </div>
            </form>
          </section>
        </details>

        <section className="admin-log-panel admin-section-compact">
          <div className="panel-head panel-head--compact">
            <div>
              <span className="eyebrow">
                <Icon name="history" /> Provozní přehled
              </span>
              <h2>Sync běhy, logy a historie změn</h2>
              <p>Omezený přehled pro rychlou orientaci, bez dominance nad editorem polí.</p>
            </div>
          </div>

          <div className="admin-summary-grid admin-summary-grid--bottom">
            <article className="admin-summary-card admin-summary-card--compact">
              <div className="admin-summary-card__head">
                <span className="eyebrow">
                  <Icon name="history" /> Poslední běhy
                </span>
                <span className="status-chip status-chip--muted">{visibleRuns.length}/{syncRuns.length}</span>
              </div>
              {visibleRuns.length ? (
                <div className="admin-table-wrap admin-table-wrap--compact">
                  <table className="admin-table admin-table--compact">
                    <thead>
                      <tr>
                        <th>Stav</th>
                        <th>Start</th>
                        <th>Trvání</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRuns.map((run) => (
                        <tr
                          key={run.id}
                          className={selectedRunId === run.id ? "admin-table-row--selected" : ""}
                          onClick={() => setSelectedRunId(run.id)}
                        >
                          <td>
                            <span className={`status-chip ${statusClass(run.status)}`}>{statusLabel(run.status)}</span>
                          </td>
                          <td>{formatDateTime(run.startedAt)}</td>
                          <td>{formatDuration(run.durationMs)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty-state empty-state--compact">Zatím neproběhl žádný sync.</div>
              )}
            </article>

            <article className="admin-summary-card admin-summary-card--compact">
              <div className="admin-summary-card__head">
                <span className="eyebrow">
                  <Icon name="spark" /> Logy běhu
                </span>
                <span className="status-chip status-chip--muted">{visibleLogs.length} / {selectedLogs.length}</span>
              </div>
              {selectedRun ? (
                <div className="admin-log-list admin-log-list--scroll admin-log-list--compact">
                  {visibleLogs.length ? (
                    visibleLogs.map((log) => (
                      <article key={log.id} className={`admin-log-item ${logClass(log.level)}`}>
                        <div className="admin-log-head">
                          <div className="admin-log-head__main">
                            <strong>
                              <Icon name={getLogIcon(log.level)} />
                              {log.code}
                            </strong>
                            <p>{log.message}</p>
                          </div>
                          <span>{formatDateTime(log.timestamp)}</span>
                        </div>
                        {log.details ? (
                          <details className="admin-log-details admin-collapsible-details">
                            <summary>Technické detaily</summary>
                            <div>{log.details}</div>
                          </details>
                        ) : null}
                      </article>
                    ))
                  ) : (
                    <div className="empty-state empty-state--compact">Pro tento běh nejsou žádné logy.</div>
                  )}
                </div>
              ) : (
                <div className="empty-state empty-state--compact">Logy jsou navázané na vybraný sync běh.</div>
              )}
            </article>

            <article className="admin-summary-card admin-summary-card--compact">
              <div className="admin-summary-card__head">
                <span className="eyebrow">
                  <Icon name="section" /> Audit změn
                </span>
                <span className="status-chip status-chip--muted">{visibleAuditEntries.length}/{auditEntries.length}</span>
              </div>
              {visibleAuditEntries.length ? (
                <div className="admin-log-list admin-log-list--compact">
                  {visibleAuditEntries.map((entry) => (
                    <article key={entry.id} className="admin-log-item audit-item">
                      <div className="admin-log-head">
                        <div className="admin-log-head__main">
                          <strong>
                            <Icon name={getAuditIcon(entry.action)} />
                            {entry.action}
                          </strong>
                          <p>{entry.summary}</p>
                        </div>
                        <span>{formatDateTime(entry.timestamp)}</span>
                      </div>
                      <small>{entry.changedFields.join(", ")}</small>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state empty-state--compact">Zatím neexistuje žádný audit změn konfigurace.</div>
              )}
            </article>
          </div>
        </section>
      </main>
    </div>
  );
}
