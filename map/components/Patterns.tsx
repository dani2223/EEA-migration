/** Плотность подложки под узором: соседи отличаются ещё и тоном. Порядок как в scripts/patterns.mjs */
export const BASE_OPACITY = [0.1, 0.5, 0.3, 0.06, 0.62, 0.22];

/** Цвета страницы для canvas: он не понимает var(), поэтому берём их из CSS */
export interface Palette {
  sea: string;
  ink: string;
  mark: string;
  panel: string;
  focus: string;
  zone: string;
  zoneFigure: string;
}

export function readPalette(root: HTMLElement): Palette {
  const css = getComputedStyle(root);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    sea: v("--sea"),
    ink: v("--ink"),
    mark: v("--mark"),
    panel: v("--panel"),
    focus: v("--focus"),
    zone: v("--zone"),
    zoneFigure: v("--zone-figure"),
  };
}

const TAU = Math.PI * 2;
// Узор рисуем в четыре раза крупнее, а на экране он уменьшается, поэтому на Retina он чёткий
const SUPERSAMPLE = 4;

interface Figure {
  w: number;
  h: number;
  draw: (g: CanvasRenderingContext2D, color: string) => void;
}

const stroked = (d: string, width: number) => (g: CanvasRenderingContext2D, color: string) => {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke(new Path2D(d));
};
const filled = (d: string) => (g: CanvasRenderingContext2D, color: string) => {
  g.fillStyle = color;
  g.fill(new Path2D(d));
};

// Фигуры те же, что были в SVG-узорах: тот же размер плитки и те же координаты
const FIGURES: Figure[] = [
  {
    w: 8,
    h: 8,
    draw: (g, c) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(2, 2, 2.1, 0, TAU);
      g.fill();
      g.beginPath();
      g.arc(6, 6, 2.1, 0, TAU);
      g.fill();
    },
  },
  { w: 6, h: 6, draw: stroked("M-1.5 1.5L1.5 -1.5M-1.5 7.5L7.5 -1.5M4.5 7.5L7.5 4.5", 2) },
  { w: 7, h: 7, draw: filled("M0 0h3.5v3.5h-3.5zM3.5 3.5h3.5v3.5h-3.5z") },
  {
    w: 9,
    h: 6,
    draw: stroked("M-1 5.67L0 5L4.5 2L9 5L10 5.67M-1 -0.33L0 -1L4.5 -4L9 -1L10 -0.33M-1 11.67L0 11L4.5 8L9 11L10 11.67", 2),
  },
  { w: 8, h: 7, draw: filled("M4 0.4L7.8 6.4L0.2 6.4Z") },
  {
    w: 8,
    h: 8,
    draw: (g, c) => {
      g.strokeStyle = c;
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(4, 4, 2.5, 0, TAU);
      g.stroke();
    },
  },
];

const ZONE_FIGURE: Figure = {
  w: 14,
  h: 14,
  draw: filled("M3.5 0.8L6.2 3.5L3.5 6.2L0.8 3.5ZM10.5 7.8L13.2 10.5L10.5 13.2L7.8 10.5Z"),
};

/**
 * Плитка узора: фон цвета категории нужной прозрачности и фигура поверх. Так каждая страна
 * заливается одним проходом, а не тремя. fig — номер фигуры или "zone" для зоны войны
 */
export function makeTile(
  ctx: CanvasRenderingContext2D,
  fig: number | "zone",
  background: string,
  backgroundAlpha: number,
  figureColor: string,
  scale: number,
): CanvasPattern | null {
  const figure = fig === "zone" ? ZONE_FIGURE : FIGURES[fig];
  const tile = document.createElement("canvas");
  tile.width = figure.w * SUPERSAMPLE;
  tile.height = figure.h * SUPERSAMPLE;
  const g = tile.getContext("2d")!;
  g.scale(SUPERSAMPLE, SUPERSAMPLE);
  g.globalAlpha = backgroundAlpha;
  g.fillStyle = background;
  g.fillRect(0, 0, figure.w, figure.h);
  g.globalAlpha = 1;
  figure.draw(g, figureColor);
  const pattern = ctx.createPattern(tile, "repeat");
  pattern?.setTransform(new DOMMatrix([scale / SUPERSAMPLE, 0, 0, scale / SUPERSAMPLE, 0, 0]));
  return pattern;
}
