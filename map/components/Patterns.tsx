import type { ReactElement } from "react";
import type { Category, CategoryInfo } from "@/lib/data";

/** Плотность подложки под узором: соседи отличаются ещё и тоном. Порядок как в scripts/patterns.mjs */
export const BASE_OPACITY = [0.1, 0.5, 0.3, 0.06, 0.62, 0.22];

const FIGURES: { width: number; height: number; draw: (color: string) => ReactElement }[] = [
  {
    width: 8,
    height: 8,
    draw: (c) => (
      <g fill={c}>
        <circle cx={2} cy={2} r={2.1} />
        <circle cx={6} cy={6} r={2.1} />
      </g>
    ),
  },
  {
    width: 6,
    height: 6,
    draw: (c) => <path d="M-1.5 1.5L1.5 -1.5M-1.5 7.5L7.5 -1.5M4.5 7.5L7.5 4.5" stroke={c} strokeWidth={2} fill="none" />,
  },
  { width: 7, height: 7, draw: (c) => <path d="M0 0h3.5v3.5h-3.5zM3.5 3.5h3.5v3.5h-3.5z" fill={c} /> },
  {
    width: 9,
    height: 6,
    draw: (c) => (
      <path
        d="M-1 5.67L0 5L4.5 2L9 5L10 5.67M-1 -0.33L0 -1L4.5 -4L9 -1L10 -0.33M-1 11.67L0 11L4.5 8L9 11L10 11.67"
        stroke={c}
        strokeWidth={2}
        fill="none"
      />
    ),
  },
  { width: 8, height: 7, draw: (c) => <path d="M4 0.4L7.8 6.4L0.2 6.4Z" fill={c} /> },
  { width: 8, height: 8, draw: (c) => <circle cx={4} cy={4} r={2.5} stroke={c} strokeWidth={1.5} fill="none" /> },
];

// id различает два слоя с узорами разного размера
export const patternUrl = (id: string, category: Category, pattern: number) => `url(#${id}-${category}-${pattern})`;
export const zoneUrl = (id: string) => `url(#${id}-zone)`;

/** scale держит размер фигур на экране одинаковым при любом приближении */
export function PatternDefs({ id: prefix, categories, scale }: { id: string; categories: Record<Category, CategoryInfo>; scale: number }) {
  const common = { patternUnits: "userSpaceOnUse", patternTransform: `scale(${scale})` } as const;
  return (
    <defs>
      {Object.entries(categories).flatMap(([id, { color }]) =>
        FIGURES.map((f, n) => (
          <pattern key={id + n} id={`${prefix}-${id}-${n}`} width={f.width} height={f.height} {...common}>
            {f.draw(color)}
          </pattern>
        )),
      )}
      <pattern id={`${prefix}-zone`} width={14} height={14} {...common}>
        <path d="M3.5 0.8L6.2 3.5L3.5 6.2L0.8 3.5ZM10.5 7.8L13.2 10.5L10.5 13.2L7.8 10.5Z" fill="var(--zone-figure)" />
      </pattern>
    </defs>
  );
}
