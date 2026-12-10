export type Route =
  | { s: 'gallery' }
  | { s: 'setup'; id: string }
  | { s: 'game'; id: string; n?: number; resume?: boolean }
  | { s: 'color'; id: string };

export interface Nav {
  /** Open a screen on top of the current one (Android back returns). */
  go(r: Route): void;
  /** Swap the current screen without adding history. */
  replace(r: Route): void;
  /** Return to the gallery. */
  home(): void;
}

/** A screen draws into root and returns a cleanup function. */
export type Screen<R extends Route = Route> = (root: HTMLElement, route: R, nav: Nav) => () => void;
