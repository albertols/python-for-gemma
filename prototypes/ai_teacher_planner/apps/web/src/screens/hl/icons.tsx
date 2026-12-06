import type { ReactNode } from "react";

/** A small icon that only helps the eye: the words beside it carry the meaning. */
function Icon({
  name,
  children,
  size = 18,
}: {
  name: string;
  children: ReactNode;
  size?: number;
}) {
  return (
    <svg
      data-icon={name}
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

/** A tick in a circle: ready, taught, enough. */
export const CheckIcon = ({ name = "check" }: { name?: string }) => (
  <Icon name={name}>
    <circle cx="8" cy="8" r="6" />
    <path d="m5 8 2 2 4-4" />
  </Icon>
);

/** A triangle with a mark: not enough, or not ready. */
export const WarnIcon = ({ name = "warn" }: { name?: string }) => (
  <Icon name={name}>
    <path d="M8 2 15 14H1Z" />
    <path d="M8 6v4M8 12v.01" />
  </Icon>
);

/** A pin: the lesson holds her choice. */
export const PinIcon = () => (
  <Icon name="pin">
    <path d="M9.5 2 14 6.5l-2 .5-2.5 2.5.5 3-1 1-6-6 1-1 3 .5L9 6z" />
    <path d="M2 14l3-3" />
  </Icon>
);
