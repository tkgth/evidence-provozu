import type { ReactNode } from "react";
import { Icon } from "../../ui/Icon";

interface SectionPlaceholderProps {
  title: string;
  description: string;
  children?: ReactNode;
}

function SectionIcon() {
  return <Icon name="section" className="inline-icon--section" />;
}

export function SectionPlaceholder({ title, description, children }: SectionPlaceholderProps) {
  return (
    <section className="section-card">
      <div className="section-head">
        <div>
          <h3><SectionIcon /> {title}</h3>
          <p>{description}</p>
        </div>
        <span className="section-status">Připraveno</span>
      </div>
      {children ?? (
        <div className="placeholder-box">
          <span className="placeholder-dot" />
          <span>Prostor pro budoucí údaje</span>
        </div>
      )}
    </section>
  );
}
