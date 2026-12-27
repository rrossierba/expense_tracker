import { memo } from "react";

/** One closed wavy line around the center of a 200x200 box. */
function wavePath(lobes: number, phase: number): string {
  const points = Array.from({ length: 360 }, (_, degree) => {
    const angle = (degree * Math.PI) / 180;
    const radius =
      64 + 22 * Math.sin(lobes * angle + phase) + 5 * Math.sin(2 * lobes * angle - phase);
    const x = (100 + radius * Math.cos(angle)).toFixed(1);
    const y = (100 + radius * Math.sin(angle)).toFixed(1);
    return `${x} ${y}`;
  });
  return `M${points.join("L")}Z`;
}

interface RosetteProps {
  /** Waves of each line around the center. */
  lobes: number;
  /** Number of overlapping lines. */
  lines: number;
  strokeWidth: number;
  className?: string;
}

/** Decorative guilloche like the ones on banknotes, in the current text color. */
export const Rosette = memo(function Rosette({
  lobes,
  lines,
  strokeWidth,
  className,
}: RosetteProps) {
  return (
    <svg
      viewBox="0 0 200 200"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      className={className}
    >
      {Array.from({ length: lines }, (_, i) => (
        <path key={i} d={wavePath(lobes, (i * 2 * Math.PI) / lines)} />
      ))}
    </svg>
  );
});
