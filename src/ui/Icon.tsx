type IconName =
  | "building"
  | "mail"
  | "phone"
  | "mapPin"
  | "hash"
  | "calendar"
  | "image"
  | "section"
  | "spark"
  | "play"
  | "history"
  | "shield"
  | "settings";

const paths: Record<IconName, string> = {
  building:
    "M3 21h18M6 21V5h12v16M9 9h2M13 9h2M9 13h2M13 13h2M9 17h2M13 17h2M8 5V3h8v2",
  mail:
    "M4 6h16v12H4zM4 8l8 5 8-5",
  phone:
    "M6.5 3.8 5 5.3c1.2 7.3 6.1 12.2 13.4 13.4l1.5-1.5a1.4 1.4 0 0 1 1.4-.3c1 .3 2 .5 3 .6V19c0 .8-.6 1.5-1.4 1.5C9.1 20.5 3.5 14.9 3.5 6.9c0-.8.7-1.4 1.5-1.4.9.1 1.9.3 2.8.6.6.2.8.9.5 1.4l-1.1 1.7c-.2.4-.2.8 0 1.2l1.7 2.8c.2.4.7.6 1.1.4l1.6-.7c.6-.3 1.3-.1 1.7.4l1.4 1.8",
  mapPin:
    "M12 21s6-4.4 6-10a6 6 0 1 0-12 0c0 5.6 6 10 6 10Zm0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  hash:
    "M5 9h14M4 15h14M9 4 7 20M17 4l-2 16",
  calendar:
    "M8 3v4M16 3v4M4 8h16M5 6h14v14H5z",
  image:
    "M4 6h16v12H4zM8 10l2.5 2.5L14 9l4 5H6zM9 9.2a1.2 1.2 0 1 0 0 .1Z",
  section:
    "M4 6h16M4 12h16M4 18h10",
  spark:
    "M12 3 9.8 9.2 4 12l5.8 2.8L12 21l2.2-6.2L20 12l-5.8-2.8L12 3Z",
  play:
    "M8 5v14l11-7Z",
  history:
    "M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4M12 8v5l3 2",
  shield:
    "M12 3 5 6v6c0 5 3.5 8.7 7 11 3.5-2.3 7-6 7-11V6z",
  settings:
    "M10.2 4.6 8.9 2.5l-2.8 1 .2 2.4a7.5 7.5 0 0 0-1.7 1l-2.3-1.1-1.5 2.5 1.8 1.6a7.7 7.7 0 0 0 0 2l-1.8 1.6 1.5 2.5 2.3-1.1a7.5 7.5 0 0 0 1.7 1l-.2 2.4 2.8 1 1.3-2.1a7.7 7.7 0 0 0 2 0l1.3 2.1 2.8-1-.2-2.4a7.5 7.5 0 0 0 1.7-1l2.3 1.1 1.5-2.5-1.8-1.6a7.7 7.7 0 0 0 0-2l1.8-1.6-1.5-2.5-2.3 1.1a7.5 7.5 0 0 0-1.7-1l.2-2.4-2.8-1-1.3 2.1a7.7 7.7 0 0 0-2 0Z",
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : "icon"}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
