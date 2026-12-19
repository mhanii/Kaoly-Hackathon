import Image from "next/image";

export const agents = ["dispatch", "quotes", "billing", "renewals", "reminders", "brain"] as const;
export type Agent = (typeof agents)[number];

type IconProps = { size?: number; label?: string; className?: string };

export function AgentMark({ agent, size = 32, label, className }: IconProps & { agent: Agent }) {
  return (
    <Image
      unoptimized
      src={`/brand/${agent}.svg`}
      alt={label ?? ""}
      width={size}
      height={size}
      className={className}
    />
  );
}

// Drawn on the same 16-unit grid as the miniature portrait and agent marks.
const paths = {
  dispatch: "M1 4h9V2h2v2h2v2h2v2h-2v2h-2v2h-2V8H6V6H1zM3 9h5v2H3zM0 12h5v2H0z",
  quotes: "M2 1h9v2h2v2h2v10H2zM4 3v10h9V7H9V3zM5 8h6v1H5zM5 10h5v1H5z",
  billing:
    "M4 1h8v1h2v2h1v8h-1v2h-2v1H4v-1H2v-2H1V4h1V2h2zM5 3v1H3v8h2v1h6v-1h2V4h-2V3zM7 4h4v2H7v1h3v2H7v1h4v2H6v-1H5V9H4V7h1V5h2z",
  renewals:
    "M4 1h7v1h2V0h2v6H9V4h2V3H5v1H3v3H1V4h1V2h2zM12 15H5v-1H3v2H1v-6h6v2H5v1h6v-1h2V9h2v3h-1v2h-2z",
  reminders: "M7 1h2v2h3v2h1v5h2v2H1v-2h2V5h1V3h3zM6 5v1H5v4h6V6h-1V5zM6 13h4v2H6z",
  brain: "M6 0h4v4H6zM7 5h2v2h4v3h-2V9H5v1H3V7h4zM1 11h5v4H1zM10 11h5v4h-5z",
  source: "M1 2h14v12H1zM3 5v2h2V5zM7 5v2h6V5zM3 9v3h2V9zM7 9v3h6V9z",
  rule: "M1 3h2v10H1zM13 3h2v10h-2zM4 7h2v2H4zM7 4h2v8H7zM10 7h2v2h-2z",
  approve: "M1 7h2v2h2v2h2V9h2V7h2V5h2V3h2v4h-2v2h-2v2H9v2H7v2H5v-2H3v-2H1z",
  refuse:
    "M2 2h2v2H2zM4 4h2v2H4zM6 6h4v4H6zM10 10h2v2h-2zM12 12h2v2h-2zM12 2h2v2h-2zM10 4h2v2h-2zM4 10h2v2H4zM2 12h2v2H2z",
  log: "M1 1h14v14H1zM3 3v10h10V3zM5 5h6v2H5zM5 9h4v2H5z",
  voice: "M1 6h2v4H1zM4 3h2v10H4zM7 1h2v14H7zM10 5h2v6h-2zM13 6h2v4h-2z",
};
export type PixelIconName = keyof typeof paths;
export const iconNames = Object.keys(paths) as PixelIconName[];

export function PixelIcon({ name, size = 16, label, className }: IconProps & { name: PixelIconName }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      className={className}
      aria-hidden={!label}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      <path d={paths[name]} fillRule="evenodd" fill="currentColor" />
    </svg>
  );
}
