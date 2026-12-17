// Petit moteur isométrique en SVG : projection, boîtes en 3D (dessus + deux faces visibles), sol, murs.
// Chaque meuble est un « objet » avec une profondeur (x + y de son centre) : on les dessine du fond vers l'avant,
// personnages compris, pour que ce qui est devant cache ce qui est derrière.
import type { ReactNode } from 'react';

export const T = 24; // taille d'une case
export const C = Math.cos(Math.PI / 6);
export const S = 0.5;

export interface Pt { x: number; y: number }
/** Monde (x vers la droite-bas, y vers la gauche-bas, z vers le haut) → écran. */
export const P = (x: number, y: number, z = 0): [number, number] => [(x - y) * C * T, (x + y) * S * T - z * T];
export const pts = (list: [number, number][]) => list.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
export const shade = (color: string, pct: number) => (pct >= 0 ? `color-mix(in srgb, ${color}, white ${pct}%)` : `color-mix(in srgb, ${color}, black ${-pct}%)`);

export interface Item { key: string; depth: number; node: ReactNode }

export interface BoxSpec { x: number; y: number; w: number; d: number; h: number; z?: number; color: string; top?: string; opacity?: number }

/** Les trois faces visibles d'une boîte. */
export function boxFaces({ x, y, w, d, h, z = 0, color, top, opacity }: BoxSpec): ReactNode {
  const t = pts([P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)]);
  const l = pts([P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)]);
  const r = pts([P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)]);
  return (
    <g opacity={opacity}>
      <polygon points={l} style={{ fill: shade(color, -10) }} />
      <polygon points={r} style={{ fill: shade(color, -26) }} />
      <polygon points={t} style={{ fill: top ?? shade(color, 14) }} />
    </g>
  );
}

/** Quadrilatère sur la face avant-gauche d'une boîte (plan y = cte), de u0 à u1 le long de x et de z0 à z1 en hauteur. */
export const faceY = (y: number, x0: number, x1: number, z0: number, z1: number) => pts([P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)]);
/** Quadrilatère sur la face avant-droite (plan x = cte). */
export const faceX = (x: number, y0: number, y1: number, z0: number, z1: number) => pts([P(x, y0, z0), P(x, y1, z0), P(x, y1, z1), P(x, y0, z1)]);
/** Rectangle au sol (ou à la hauteur z). */
export const flat = (x: number, y: number, w: number, d: number, z = 0) => pts([P(x, y, z), P(x + w, y, z), P(x + w, y + d, z), P(x, y + d, z)]);

/** Texte couché au sol, le long de l'axe x. */
export function FloorText({ x, y, children, size = 13, fill }: { x: number; y: number; children: ReactNode; size?: number; fill: string }) {
  const [tx, ty] = P(x, y);
  return (
    <text transform={`matrix(${C},${S},${-C},${S},${tx},${ty})`} fontSize={size} fontWeight={700} letterSpacing="0.1em" style={{ fill, fontFamily: 'var(--font-head)' }}>
      {children}
    </text>
  );
}

/** Matrice qui pose un dessin à plat sur un mur du fond (plan y = cte), coin haut-gauche en (x, y, z). */
export const wallMatrix = (x: number, y: number, z: number) => {
  const [tx, ty] = P(x, y, z);
  return `matrix(${C},${S},0,1,${tx},${ty})`;
};
