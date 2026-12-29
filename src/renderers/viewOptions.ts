export interface ViewOptions {
  /** 1 = normal; larger draws bigger notation, so fewer measures fit on a line */
  zoom?: number;
  /** Measures per system; 0 = as many as fit */
  measuresPerSystem?: number;
}

export const MAX_MEASURES_PER_SYSTEM = 8;

/** Automatic line length: four measures at normal size, more when zoomed out. */
export function autoMeasuresPerSystem(zoom: number): number {
  return Math.max(1, Math.min(MAX_MEASURES_PER_SYSTEM, Math.round(4 / zoom)));
}
