import { useEffect, useMemo, useState } from "react";
import type { Provoz } from "./core/types";
import { loadProvozCardCompletionOverview } from "./data/provozCardApi";
import { createProvozyRepository } from "./data/repositories/createProvozyRepository";
import { AdminPage } from "./features/admin/AdminPage";
import { SiteDetail } from "./features/sites/SiteDetail";
import { SiteList } from "./features/sites/SiteList";

const repository = createProvozyRepository();
const logoUrl = new URL("../assets/images/getsitelogo.png", import.meta.url).href;

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function isAdminRoute() {
  return window.location.hash.toLowerCase().startsWith("#admin");
}

function matchesSearch(site: Provoz, term: string) {
  if (!term) return true;
  const searchable = normalize([
    site.cisloProvozu,
    site.nazevKlientaProvozu,
    site.firma,
    site.ulice,
    site.mesto,
    site.kraj,
    site.psc,
  ].filter(Boolean).join(" "));
  return searchable.includes(term);
}

function UserApp() {
  const [sites, setSites] = useState<Provoz[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "archived">("all");
  const [regionFilter, setRegionFilter] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [managerFilter, setManagerFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [completionOverview, setCompletionOverview] = useState<Record<string, number>>({});

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const list = await repository.list();
        if (cancelled) return;
        setSites(list);
        setSelectedKey(list.find((site) => site.cisloProvozu === "1080")?.cisloProvozu ?? list[0]?.cisloProvozu ?? null);
      } catch {
        if (cancelled) return;
        setSites([]);
        setSelectedKey(null);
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
    let cancelled = false;

    async function loadCompletionOverview() {
      try {
        const overview = await loadProvozCardCompletionOverview();
        if (cancelled) return;
        const nextMap: Record<string, number> = {};
        for (const item of overview) {
          nextMap[item.cisloProvozu] = item.completionPercent;
        }
        setCompletionOverview(nextMap);
      } catch {
        if (!cancelled) {
          setCompletionOverview({});
        }
      }
    }

    void loadCompletionOverview();

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredSites = useMemo(() => {
    const term = normalize(query.trim());
    return sites.filter((site) => {
      if (!matchesSearch(site, term)) return false;
      if (statusFilter === "active" && site.datumUkonceni) return false;
      if (statusFilter === "archived" && !site.datumUkonceni) return false;
      if (regionFilter && site.kraj !== regionFilter) return false;
      if (companyFilter && site.firma !== companyFilter) return false;
      if (managerFilter && site.oblastniManazer !== managerFilter) return false;
      return true;
    });
  }, [companyFilter, managerFilter, query, regionFilter, sites, statusFilter]);

  const regionOptions = useMemo(() => [...new Set(sites.map((site) => site.kraj).filter(Boolean))].sort((a, b) => a.localeCompare(b, "cs")), [sites]);
  const companyOptions = useMemo(() => [...new Set(sites.map((site) => site.firma).filter(Boolean))].sort((a, b) => a.localeCompare(b, "cs")), [sites]);
  const managerOptions = useMemo(
    () => [...new Set(sites.map((site) => site.oblastniManazer).filter(Boolean))].sort((a, b) => a.localeCompare(b, "cs")),
    [sites],
  );

  const selectedSite = filteredSites.find((site) => site.cisloProvozu === selectedKey) ?? filteredSites[0] ?? null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <img className="brand-logo" src={logoUrl} alt="GTH logo" />
          <div className="brand-copy">
            <h1>Evidence provozů</h1>
          </div>
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div className="sidebar-head">
            <div>
              <span className="eyebrow">Seznam provozů</span>
              <h2>Vyberte provoz</h2>
            </div>
            <div className="sidebar-count">
              <strong>{filteredSites.length}</strong>
              <span>záznamů</span>
            </div>
          </div>

          <label className="search">
            <span>Hledat provoz</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Název, číslo, město, ulice"
            />
          </label>

          <div className="filter-row" role="group" aria-label="Filtr provozů">
            <button className={`filter-button ${statusFilter === "all" ? "active" : ""}`} type="button" onClick={() => setStatusFilter("all")}>
              Vše
            </button>
            <button className={`filter-button ${statusFilter === "active" ? "active" : ""}`} type="button" onClick={() => setStatusFilter("active")}>
              Aktivní
            </button>
            <button className={`filter-button ${statusFilter === "archived" ? "active" : ""}`} type="button" onClick={() => setStatusFilter("archived")}>
              Archivní
            </button>
          </div>

          <div className="filter-select-row" aria-label="Rozšířené filtry provozů">
            <select value={regionFilter} onChange={(event) => setRegionFilter(event.target.value)} aria-label="Filtr kraj">
              <option value="">Všechny kraje</option>
              {regionOptions.map((region) => (
                <option key={region} value={region}>
                  {region}
                </option>
              ))}
            </select>
            <select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)} aria-label="Filtr firma">
              <option value="">Všechny firmy</option>
              {companyOptions.map((company) => (
                <option key={company} value={company}>
                  {company}
                </option>
              ))}
            </select>
            <select value={managerFilter} onChange={(event) => setManagerFilter(event.target.value)} aria-label="Filtr oblastní manažer">
              <option value="">Všichni manažeři</option>
              {managerOptions.map((manager) => (
                <option key={manager} value={manager}>
                  {manager}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="empty-state">Načítám data...</div>
          ) : (
            <SiteList
              items={filteredSites}
              selectedKey={selectedSite ? selectedSite.cisloProvozu : null}
              getItemKey={(site) => site.cisloProvozu}
              onSelect={(site) => setSelectedKey(site.cisloProvozu)}
              completionMap={completionOverview}
            />
          )}
        </aside>

        <main className="content">
          {loading ? <div className="empty-state">Načítám data...</div> : <SiteDetail site={selectedSite} />}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const [adminRoute, setAdminRoute] = useState(isAdminRoute);

  useEffect(() => {
    const handleHashChange = () => {
      setAdminRoute(isAdminRoute());
    };

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  return adminRoute ? <AdminPage /> : <UserApp />;
}
