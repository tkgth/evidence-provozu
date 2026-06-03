import type { Provoz } from "../../core/types";
import { Icon } from "../../ui/Icon";

interface SiteListProps {
  items: Provoz[];
  selectedKey: string | null;
  getItemKey: (site: Provoz) => string;
  onSelect: (site: Provoz) => void;
  completionMap?: Record<string, number>;
}

export function SiteList({
  items,
  selectedKey,
  getItemKey,
  onSelect,
  completionMap = {},
}: SiteListProps) {
  const visibleItems = items.filter((site, index, array) => {
    const currentKey = getItemKey(site);
    return array.findIndex((entry) => getItemKey(entry) === currentKey) === index;
  });

  if (!visibleItems.length) {
    return <div className="empty-state">Žádný provoz neodpovídá aktuálnímu filtru.</div>;
  }

  return (
    <div className="site-list">
      {visibleItems.map((site) => {
        return (
          <button
            key={getItemKey(site)}
            type="button"
            className={`site-item ${selectedKey === getItemKey(site) ? "site-item--active" : ""}`}
            aria-current={selectedKey === getItemKey(site) ? "true" : undefined}
            onClick={() => onSelect(site)}
          >
            <div className="site-item__head">
              <div className="site-item__titlewrap">
                <strong>
                  <Icon name="building" /> {site.nazevKlientaProvozu}
                </strong>
                <span className="site-item__subtitle">{site.firma}</span>
              </div>
              <div className="site-item__badges">
                <span className="site-badge">{site.cisloProvozu}</span>
                {typeof completionMap[site.cisloProvozu] === "number" ? (
                  <span className="site-progress site-progress--muted">{completionMap[site.cisloProvozu]} %</span>
                ) : null}
              </div>
            </div>
            <div className="site-item__foot">
              <span className="site-state">{site.datumUkonceni ? "Archivní" : "Aktivní"}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
