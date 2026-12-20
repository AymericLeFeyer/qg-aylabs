// Le décor du labo, salle par salle : affiches, clins d'œil et quelques objets qu'on peut cliquer (une ampoule, un bloc
// « ? », un boulier). Tout est dessiné une fois ; les objets cliquables gardent leur petit état à eux, sans faire
// redessiner le reste du labo. Les animations sont en CSS (opacité, petits déplacements), sans filtres coûteux.
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { C, P, S, T, boxFaces, faceX, faceY, flat, pts, wallMatrix, type Item } from './iso';
import { assets } from './assets';

let n = 0;
const k = (name: string) => `deco-${name}-${n++}`;
const at = (x: number, y: number) => x + y;
/** Matrice qui pose un dessin à plat sur le mur de gauche (plan x = cte), coin haut-gauche en (x, y, z), vers les y décroissants. */
const wallXMatrix = (x: number, y: number, z: number) => { const [tx, ty] = P(x, y, z); return `matrix(${C},${-S},0,1,${tx},${ty})`; };
const wall = (node: ReactNode): Item[] => [{ key: k('mur'), depth: -500, node }];
const FONT = { fontFamily: 'var(--font-head)' } as const;

/** Une affiche au mur du fond : un fond, un titre, et un dessin (en pixels, dans un cadre de w × h cases). */
function poster(x: number, z: number, w: number, h: number, bg: string, art: ReactNode, frame = '#1f2937'): Item[] {
  return wall(
    <g transform={wallMatrix(x, 0, z)}>
      <rect x="-2" y="-2" width={w * T + 4} height={h * T + 4} rx="3" fill={frame} />
      <rect width={w * T} height={h * T} rx="2" fill={bg} />
      {art}
    </g>,
  );
}

// ─── Loisirs : jeux vidéo, films ───

/** Un bloc « ? » qui flotte au-dessus d'un tuyau vert : un clic, une pièce qui saute, le compteur monte. */
function QBlock({ x, y, z }: { x: number; y: number; z: number }) {
  const [coins, setCoins] = useState(0);
  const [hit, setHit] = useState(0);
  const s = 0.55, [cx, cy] = P(x + s / 2, y + s / 2, z + s);
  return (
    <g className="cursor-pointer" onClick={(e) => { e.stopPropagation(); setCoins((c) => c + 1); setHit(Date.now()); }} role="button" aria-label="Bloc mystère">
      <g key={hit} className={hit ? 'deco-bump' : undefined}>
        {boxFaces({ x, y, w: s, d: s, h: s, z, color: '#e0a526', top: '#fcd34d' })}
        <text x={P(x + s, y + s / 2, z + s * 0.3)[0] - 6} y={P(x + s, y + s / 2, z + s * 0.3)[1]} fontSize="11" fontWeight="900" style={{ fill: '#7c2d12', ...FONT }}>?</text>
      </g>
      {hit > 0 && <g key={`c${hit}`} className="deco-coin"><ellipse cx={cx} cy={cy - 10} rx="4" ry="6" fill="#facc15" stroke="#b45309" strokeWidth="1.2" /></g>}
      {coins > 0 && <text x={cx + 10} y={cy - 18} fontSize="9" fontWeight="800" style={{ fill: '#b45309', ...FONT }}>×{coins}</text>}
    </g>
  );
}

export function loisirs(): Item[] {
  const items: Item[] = [];
  // affiches : un champignon, une balle rouge et blanche, un clap de cinéma, une manette (au mur seulement)
  items.push(...poster(0.6, 2.9, 0.9, 0.95, '#fde68a', (
    <g transform="translate(11 13)">
      <path d="M-9 2 Q-9 -10 0 -10 Q9 -10 9 2 Z" fill="#dc2626" /><circle cx="-4" cy="-4" r="2.4" fill="#fff" /><circle cx="4" cy="-5" r="2" fill="#fff" />
      <rect x="-5" y="2" width="10" height="7" rx="2" fill="#fef3c7" /><circle cx="-2" cy="5" r="0.9" fill="#111" /><circle cx="2" cy="5" r="0.9" fill="#111" />
    </g>
  )));
  items.push(...poster(1.8, 2.9, 0.9, 0.95, '#bfdbfe', (
    <g transform="translate(11 11.5)">
      <circle r="9" fill="#fff" stroke="#111" strokeWidth="1.5" /><path d="M-9 0 A9 9 0 0 1 9 0 Z" fill="#ef4444" stroke="#111" strokeWidth="1.5" />
      <circle r="3" fill="#fff" stroke="#111" strokeWidth="1.5" />
    </g>
  )));
  items.push(...poster(4.6, 2.9, 1.6, 0.9, '#111827', (
    <g>
      <rect x="6" y="10" width="26" height="14" rx="2" fill="#f8fafc" />
      <path d="M6 10 L32 10 L30 4 L4 4 Z" fill="#f8fafc" /><path d="M9 4 L12 10 M15 4 L18 10 M21 4 L24 10 M27 4 L30 10" stroke="#111827" strokeWidth="2" />
      <text x="19" y="21" textAnchor="middle" fontSize="6.5" fontWeight="800" style={{ fill: '#111827', ...FONT }}>CINÉ</text>
    </g>
  )));
  // au mur de gauche : un grand écran de jeu en pixels (un petit héros, des nuages, un drapeau)
  items.push(...wall(
    <g transform={wallXMatrix(0, 7.6, 2.7)}>
      <rect x="-2" y="-2" width={3.4 * T + 4} height={1.6 * T + 4} rx="3" fill="#1f2937" />
      <rect width={3.4 * T} height={1.6 * T} fill="#7dd3fc" />
      <rect y={1.25 * T} width={3.4 * T} height={0.35 * T} fill="#b45309" /><rect y={1.18 * T} width={3.4 * T} height="2" fill="#22c55e" />
      <ellipse cx="18" cy="9" rx="7" ry="3.5" fill="#fff" /><ellipse cx="58" cy="7" rx="8" ry="3.5" fill="#fff" />
      <rect x="34" y="14" width="7" height="7" fill="#e0a526" /><rect x="41" y="14" width="7" height="7" fill="#b45309" />
      <g transform="translate(14 20)"><rect width="5" height="3" fill="#dc2626" /><rect y="3" width="5" height="3" fill="#fcd9b6" /><rect y="6" width="5" height="3" fill="#2563eb" /></g>
      <path d="M70 30 L70 12" stroke="#374151" strokeWidth="1.5" /><path d="M70 12 L77 15 L70 18 Z" fill="#22c55e" />
      <text x={1.7 * T} y={1.55 * T} textAnchor="middle" fontSize="5" fontWeight="800" style={{ fill: '#fff', ...FONT }}>NIVEAU 1-1</text>
    </g>,
  ));
  // un tuyau vert, et le bloc « ? » au-dessus
  items.push({ key: k('tuyau'), depth: at(6.5, 4.9), node: <g>{boxFaces({ x: 6.2, y: 4.6, w: 0.6, d: 0.6, h: 0.75, color: '#16a34a' })}{boxFaces({ x: 6.12, y: 4.52, w: 0.76, d: 0.76, h: 0.22, z: 0.75, color: '#22c55e', top: '#4ade80' })}<polygon points={flat(6.25, 4.65, 0.5, 0.5, 0.975)} style={{ fill: '#14532d' }} /></g> });
  items.push({ key: k('bloc'), depth: at(6.6, 5.0) + 0.2, node: <QBlock x={6.22} y={4.62} z={1.55} /> });
  return items;
}

// ─── La maison : l'ampoule connectée, l'enceinte d'Ayko, le thermostat ───

/** Une lampe à ampoule connectée sur un guéridon : un clic l'allume (halo chaud au sol), un autre l'éteint. */
function SmartLamp({ x, y }: { x: number; y: number }) {
  const [on, setOn] = useState(true);
  const [hx, hy] = P(x + 0.25, y + 0.25, 0), [lx, ly] = P(x + 0.25, y + 0.25, 1.55);
  return (
    <g className="cursor-pointer" onClick={(e) => { e.stopPropagation(); setOn((v) => !v); }} role="button" aria-label={on ? 'Éteindre la lampe' : 'Allumer la lampe'}>
      {on && <ellipse cx={hx} cy={hy} rx="46" ry="23" fill="url(#deco-halo)" />}
      {boxFaces({ x, y, w: 0.5, d: 0.5, h: 0.6, color: '#8b5e3c', top: '#a87449' })}
      <line x1={P(x + 0.25, y + 0.25, 0.6)[0]} y1={P(x + 0.25, y + 0.25, 0.6)[1]} x2={lx} y2={ly + 6} stroke="#475569" strokeWidth="2" />
      <circle cx={lx} cy={ly} r="7" fill={on ? '#fde68a' : '#cbd5e1'} stroke={on ? '#f59e0b' : '#94a3b8'} strokeWidth="1.5" className={on ? 'deco-bulb' : undefined} />
      {on && <circle cx={lx} cy={ly} r="13" fill="#fde68a" opacity="0.25" />}
      <rect x={lx - 3} y={ly + 6} width="6" height="4" rx="1" fill="#64748b" />
    </g>
  );
}

export function maison(): Item[] {
  const items: Item[] = [];
  items.push({ key: k('lampe'), depth: at(6.5, 19.4) + 0.5, node: <SmartLamp x={6.3} y={19.2} /> });
  // l'enceinte d'Ayko sur son bureau, avec son anneau lumineux
  const [ex, ey] = P(9.9, 12.3, 0.95);
  items.push({ key: k('enceinte'), depth: at(10.1, 12.5) + 0.4, node: (
    <g><rect x={ex - 5} y={ey - 9} width="10" height="12" rx="4" fill="#1f2937" /><ellipse cx={ex} cy={ey - 9} rx="5" ry="2" fill="#5fd4ff" className="deco-ring" /></g>
  ) });
  // au mur de gauche : le thermostat et la tablette de la maison
  items.push(...wall(
    <g>
      <g transform={wallXMatrix(0, 11.2, 1.9)}><circle cx="10" cy="10" r="10" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.5" /><circle cx="10" cy="10" r="7.5" fill="none" stroke="#fb923c" strokeWidth="2" strokeDasharray="30 50" /><text x="10" y="13" textAnchor="middle" fontSize="7" fontWeight="800" style={{ fill: '#334155', ...FONT }}>21°</text></g>
      <g transform={wallXMatrix(0, 10.6, 2.6)}><rect width="30" height="20" rx="3" fill="#111827" /><rect x="2" y="2" width="12" height="7" rx="1.5" fill="#fbbf24" /><rect x="16" y="2" width="12" height="7" rx="1.5" fill="#38bdf8" /><rect x="2" y="11" width="12" height="7" rx="1.5" fill="#34d399" /><rect x="16" y="11" width="12" height="7" rx="1.5" fill="#f472b6" /></g>
    </g>,
  ));
  return items;
}

// ─── Projets : la feuille de route, à côté du tableau des tâches ───

export interface Chiffres { projets: { nom: string; aFaire: number; enCours: number; aValider: number }[] | null; vues: { total: number; evolution: number | null; semaines: number[]; abonnes: number | null } | null }
const useChiffres = () => useQuery({ queryKey: ['labo-chiffres'], queryFn: () => api<Chiffres>('/api/labo/chiffres'), staleTime: 10 * 60_000, refetchInterval: 10 * 60_000 });
const court = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Le tableau de la feuille de route : les projets qui ont le plus de tâches ouvertes (appli Projets), où elles en sont. */
function Roadmap({ w, h }: { w: number; h: number }) {
  const rows = useChiffres().data?.projets ?? [];
  const max = Math.max(1, ...rows.map((r) => r.aFaire + r.enCours + r.aValider));
  const bar = w - 33;
  return (
    <g>
      <rect width={w} height={h} rx="1.5" fill="#0f172a" />
      <text x="3" y="7" fontSize="5" fontWeight="800" style={{ fill: '#e2e8f0', ...FONT }}>FEUILLE DE ROUTE</text>
      {rows.length ? rows.map((r, i) => {
        const y = 12.5 + i * 9, n = r.aFaire + r.enCours + r.aValider, k = bar / max;
        return (
          <g key={r.nom}>
            <text x="3" y={y + 3.4} fontSize="3.6" fontWeight="700" style={{ fill: '#cbd5e1', ...FONT }}>{court(r.nom, 11)}</text>
            <rect x="28" y={y} width={bar} height="4" rx="1" fill="#1e293b" />
            <rect x="28" y={y} width={r.aValider * k} height="4" fill="#34d399" />
            <rect x={28 + r.aValider * k} y={y} width={r.enCours * k} height="4" fill="#fbbf24" />
            <rect x={28 + (r.aValider + r.enCours) * k} y={y} width={r.aFaire * k} height="4" fill="#64748b" />
            <text x={28 + n * k + 1.5} y={y + 3.4} fontSize="3.4" fontWeight="700" style={{ fill: '#94a3b8', ...FONT }}>{n}</text>
          </g>
        );
      }) : <text x="3" y="18" fontSize="3.6" style={{ fill: '#64748b', ...FONT }}>Projets ne répond pas</text>}
      <text x="3" y={h - 3} fontSize="3.1" fontWeight="700" style={FONT}>
        <tspan style={{ fill: '#34d399' }}>■ à valider</tspan><tspan dx="3" style={{ fill: '#fbbf24' }}>■ en cours</tspan><tspan dx="3" style={{ fill: '#94a3b8' }}>■ à faire</tspan>
      </text>
    </g>
  );
}

export function projets(): Item[] {
  const x = 16.7, y = 18.2, w = 0.12, d = 2.6, h = 2.05, z = 0.35;
  return [{
    key: k('feuille-de-route'), depth: x + y + 0.3,
    node: (
      <g>
        {boxFaces({ x: x + 0.02, y: y + 0.25, w: 0.06, d: 0.06, h: z, color: '#64748b' })}{boxFaces({ x: x + 0.02, y: y + d - 0.3, w: 0.06, d: 0.06, h: z, color: '#64748b' })}
        {boxFaces({ x, y, w, d, h, z, color: '#1e293b', top: '#334155' })}
        <g transform={wallXMatrix(x + w + 0.001, y + d - 0.06, z + h - 0.06)}><Roadmap w={(d - 0.12) * T} h={(h - 0.12) * T} /></g>
      </g>
    ),
  }];
}

// ─── Business : le boulier, le coffre, la bourse, les sacs d'or ───

/** Un boulier sur pied : un clic fait glisser les boules (on compte !). */
function Abacus({ x, y }: { x: number; y: number }) {
  const [seed, setSeed] = useState(3);
  const rows = [0, 1, 2, 3], colors = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6'];
  return (
    <g className="cursor-pointer" onClick={(e) => { e.stopPropagation(); setSeed((s) => s + 1); }} role="button" aria-label="Boulier">
      {boxFaces({ x: x + 0.05, y, w: 0.08, d: 0.08, h: 1.3, color: '#78350f' })}{boxFaces({ x: x + 0.05, y: y + 1.32, w: 0.08, d: 0.08, h: 1.3, color: '#78350f' })}
      {boxFaces({ x, y, w: 0.18, d: 1.4, h: 0.08, z: 1.3, color: '#92400e' })}{boxFaces({ x, y, w: 0.18, d: 1.4, h: 0.08, z: 0.55, color: '#92400e' })}
      {rows.map((r) => {
        const z = 0.72 + r * 0.16, [a, b] = P(x + 0.09, y + 0.08, z), [c, d] = P(x + 0.09, y + 1.32, z);
        const moved = (seed * (r + 2)) % 5;
        return (
          <g key={r}>
            <line x1={a} y1={b} x2={c} y2={d} stroke="#a8a29e" strokeWidth="1" />
            {[0, 1, 2, 3, 4].map((i) => { const t = (i < moved ? 0.08 + i * 0.13 : 0.62 + i * 0.13) + 0.02; const [u, v] = P(x + 0.09, y + t, z); return <ellipse key={i} cx={u} cy={v} rx="2.6" ry="2.2" style={{ fill: colors[r], transition: 'cx .35s, cy .35s' }} />; })}
          </g>
        );
      })}
    </g>
  );
}

/** La bourse : les vues des 30 derniers jours, leur évolution, et la courbe semaine par semaine. */
function Bourse({ w, h }: { w: number; h: number }) {
  const v = useChiffres().data?.vues;
  const s = v?.semaines.length ? v.semaines : [];
  const max = Math.max(1, ...s), up = (v?.evolution ?? 0) >= 0;
  const line = s.map((n, i) => `${(4 + (i * (w - 8)) / Math.max(1, s.length - 1)).toFixed(1)},${(h - 3 - (n / max) * (h - 13)).toFixed(1)}`).join(' ');
  return (
    <g>
      <rect width={w} height={h} rx="1.5" fill="#020617" />
      <text x="3" y="5.5" fontSize="3.6" fontWeight="800" style={{ fill: '#94a3b8', ...FONT }}>VUES 30 J</text>
      <text x={w - 3} y="5.5" textAnchor="end" fontSize="4.2" fontWeight="900" style={{ fill: up ? '#4ade80' : '#f87171', ...FONT }}>
        {v ? `${Math.round(v.total / 1000)} k ${v.evolution === null ? '' : `${up ? '▲' : '▼'} ${Math.abs(Math.round(v.evolution * 100))} %`}` : '…'}
      </text>
      {s.length > 1 && <polyline points={line} fill="none" stroke={up ? '#22c55e' : '#ef4444'} strokeWidth="1.4" strokeLinejoin="round" />}
    </g>
  );
}

export function business(): Item[] {
  const items: Item[] = [];
  items.push({ key: k('boulier'), depth: at(24.6, 13.2) + 0.5, node: <Abacus x={24.5} y={12.5} /> });
  // le coffre-fort, dans le coin du trésor : une porte avec sa poignée et sa roue, sur la face qu'on voit
  {
    const x = 24.15, y = 19.55, s = 0.9, hh = 1.05;
    items.push({ key: k('coffre'), depth: at(x + s / 2, y + s / 2) + 0.4, node: (
      <g>
        {boxFaces({ x, y, w: s, d: s, h: 0.08, color: '#1e293b' })}
        {boxFaces({ x, y, w: s, d: s, h: hh - 0.08, z: 0.08, color: '#4b5563', top: '#6b7280' })}
        <polygon points={faceY(y + s, x + 0.1, x + s - 0.1, 0.18, hh - 0.1)} style={{ fill: '#374151', stroke: '#1f2937', strokeWidth: 1 }} />
        <g transform={wallMatrix(x + s / 2, y + s, 0.62)}>
          <circle r="5.2" fill="#d1d5db" stroke="#111827" strokeWidth="1" />
          {[0, 45, 90, 135].map((a) => <line key={a} x1={-4.5 * Math.cos((a * Math.PI) / 180)} y1={-4.5 * Math.sin((a * Math.PI) / 180)} x2={4.5 * Math.cos((a * Math.PI) / 180)} y2={4.5 * Math.sin((a * Math.PI) / 180)} stroke="#111827" strokeWidth="0.8" />)}
          <circle r="1.4" fill="#111827" />
        </g>
        <g transform={wallMatrix(x + s - 0.2, y + s, 0.7)}><rect x="-1" y="0" width="2" height="7" rx="1" fill="#fbbf24" /></g>
      </g>
    ) });
  }
  // des lingots, et un sac d'écus
  items.push({ key: k('lingots'), depth: at(23.6, 20.8), node: (
    <g>{[[23.1, 20.5, 0], [23.6, 20.5, 0], [23.35, 20.5, 0.18]].map(([u, v, z], i) => <g key={i}>{boxFaces({ x: u!, y: v!, w: 0.42, d: 0.6, h: 0.18, z, color: '#d4a017', top: '#fde047' })}</g>)}</g>
  ) });
  const [gx, gy] = P(22.55, 20.75, 0.35);
  items.push({ key: k('sac'), depth: at(22.55, 20.75), node: (
    <g><path d={`M${gx - 9} ${gy + 9} Q${gx - 12} ${gy - 4} ${gx - 4} ${gy - 8} L${gx + 4} ${gy - 8} Q${gx + 12} ${gy - 4} ${gx + 9} ${gy + 9} Z`} fill="#a16207" /><path d={`M${gx - 5} ${gy - 8} l5 -5 l5 5`} fill="none" stroke="#713f12" strokeWidth="2" />
      <text x={gx} y={gy + 5} textAnchor="middle" fontSize="10" fontWeight="900" style={{ fill: '#fde047', ...FONT }}>€</text></g>
  ) });
  // le tableau de la bourse : les vraies vues de la chaîne sur 30 jours (Creator Studio), et leur courbe par semaine
  const x = 17.65, y = 13.6, d = 2.2, h = 1.2, z = 0.55;
  items.push({ key: k('bourse'), depth: x + y + 0.3, node: (
    <g>
      {boxFaces({ x: x + 0.02, y: y + 0.2, w: 0.06, d: 0.06, h: z, color: '#64748b' })}{boxFaces({ x: x + 0.02, y: y + d - 0.26, w: 0.06, d: 0.06, h: z, color: '#64748b' })}
      {boxFaces({ x, y, w: 0.12, d, h, z, color: '#0f172a', top: '#1e293b' })}
      <g transform={wallXMatrix(x + 0.121, y + d - 0.05, z + h - 0.05)}><Bourse w={(d - 0.1) * T} h={(h - 0.1) * T} /></g>
    </g>
  ) });
  return items;
}

// ─── Tech & serveurs : baies, NAS, switch, écrans de supervision, l'imprimante 3D ───

export function tech(): Item[] {
  const items: Item[] = [];
  // le mur d'écrans de supervision, sur pied
  const x = 35.6, y = 10.7, w = 3.4;
  items.push({ key: k('supervision'), depth: at(x + w / 2, y) + 0.2, node: (
    <g>
      {boxFaces({ x: x + 1.6, y: y + 0.05, w: 0.12, d: 0.08, h: 0.5, color: '#475569' })}
      {[0, 1].map((i) => (
        <g key={i}>
          {boxFaces({ x: x + i * 1.72, y, w: 1.66, d: 0.1, h: 1.0, z: 0.5, color: '#111827', top: '#1f2937' })}
          <polygon points={faceY(y + 0.1, x + i * 1.72 + 0.08, x + i * 1.72 + 1.58, 0.58, 1.42)} style={{ fill: i ? '#052e16' : '#0c1a33' }} />
        </g>
      ))}
      {/* à gauche, les courbes (processeur, réseau) ; à droite, l'état des services, tout en vert */}
      <polyline points={pts([0, 1, 2, 3, 4, 5, 6].map((j) => P(x + 0.15 + j * 0.22, y + 0.1, 0.8 + [0.1, 0.3, 0.2, 0.45, 0.25, 0.4, 0.3][j]!)))} fill="none" stroke="#38bdf8" strokeWidth="1.4" />
      <polyline points={pts([0, 1, 2, 3, 4, 5, 6].map((j) => P(x + 0.15 + j * 0.22, y + 0.1, 0.7 + [0.05, 0.1, 0.06, 0.15, 0.08, 0.12, 0.1][j]!)))} fill="none" stroke="#f472b6" strokeWidth="1.2" />
      {[0, 1, 2, 3, 4, 5].map((j) => { const [u, v] = P(x + 1.95 + (j % 3) * 0.45, y + 0.1, 1.25 - Math.floor(j / 3) * 0.35); return <circle key={j} cx={u} cy={v} r="2.6" fill={j === 4 ? '#facc15' : '#22c55e'} className="labo-led" style={{ animationDelay: `${j * 0.3}s` }} />; })}
    </g>
  ) });
  // une baie de plus, le NAS (ses disques), le switch et ses diodes
  items.push({ key: k('nas'), depth: at(34.9, 21.0), node: (
    <g>
      {boxFaces({ x: 34.5, y: 20.6, w: 0.8, d: 0.8, h: 0.9, color: '#1f2937', top: '#374151' })}
      {[0, 1, 2, 3].map((i) => <polygon key={i} points={faceY(21.4, 34.58 + i * 0.18, 34.72 + i * 0.18, 0.15, 0.75)} style={{ fill: '#4b5563' }} />)}
      {[0, 1, 2, 3].map((i) => { const [u, v] = P(34.65 + i * 0.18, 21.4, 0.82); return <circle key={i} cx={u} cy={v} r="1.3" fill="#22c55e" className="labo-led" style={{ animationDelay: `${i * 0.4}s` }} />; })}
      {boxFaces({ x: 34.5, y: 20.6, w: 0.8, d: 0.8, h: 0.16, z: 0.9, color: '#0f172a', top: '#1e293b' })}
      {[0, 1, 2, 3, 4, 5].map((i) => { const [u, v] = P(34.56 + i * 0.12, 21.4, 0.98); return <rect key={i} x={u - 1.2} y={v - 1.2} width="2.4" height="2" fill={i % 2 ? '#f59e0b' : '#22c55e'} className="labo-led" style={{ animationDelay: `${i * 0.2}s` }} />; })}
    </g>
  ) });
  // l'imprimante 3D : son cadre, le plateau, la buse qui va et vient
  const px = 38.0, py = 12.6;
  items.push({ key: k('imprimante'), depth: at(px + 0.5, py + 0.5), node: (
    <g>
      {boxFaces({ x: px - 0.1, y: py - 0.1, w: 1.2, d: 1.2, h: 0.6, color: '#c8935f', top: '#e9cfa6' })}
      {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b], i) => <g key={i}>{boxFaces({ x: px + a! * 0.92, y: py + b! * 0.92, w: 0.08, d: 0.08, h: 1.0, z: 0.6, color: '#334155' })}</g>)}
      <polygon points={flat(px + 0.1, py + 0.1, 0.8, 0.8, 0.68)} style={{ fill: '#111827' }} />
      {boxFaces({ x: px + 0.35, y: py + 0.4, w: 0.3, d: 0.3, h: 0.22, z: 0.68, color: '#f97316', top: '#fdba74' })}
      {boxFaces({ x: px, y: py, w: 1.0, d: 0.08, h: 0.08, z: 1.45, color: '#475569' })}
      <g className="deco-nozzle">{boxFaces({ x: px + 0.3, y: py + 0.02, w: 0.2, d: 0.16, h: 0.22, z: 1.25, color: '#e5e7eb', top: '#f8fafc' })}</g>
    </g>
  ) });
  return items;
}

// ─── Salle de réunion : le grand écran, l'horloge, l'employé du mois ───

/** L'horloge de la salle de réunion : la vraie heure (une fois par minute). */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const h = (now.getHours() % 12) * 30 + now.getMinutes() / 2, m = now.getMinutes() * 6;
  const hand = (deg: number, len: number) => `M12 12 L${12 + Math.sin((deg * Math.PI) / 180) * len} ${12 - Math.cos((deg * Math.PI) / 180) * len}`;
  return (
    <g>
      <circle cx="12" cy="12" r="12" fill="#f8fafc" stroke="#334155" strokeWidth="2" />
      {[0, 90, 180, 270].map((d) => <circle key={d} cx={12 + Math.sin((d * Math.PI) / 180) * 9} cy={12 - Math.cos((d * Math.PI) / 180) * 9} r="1" fill="#334155" />)}
      <path d={hand(h, 6)} stroke="#0f172a" strokeWidth="2" strokeLinecap="round" /><path d={hand(m, 9)} stroke="#0f172a" strokeWidth="1.3" strokeLinecap="round" />
    </g>
  );
}

export function reunion(): Item[] {
  return wall(
    <g>
      {/* le grand écran : le brief du matin (titre, barres, une courbe) */}
      <g transform={wallMatrix(38.4, 0, 2.75)}>
        <rect x="-3" y="-3" width={4.6 * T + 6} height={1.75 * T + 6} rx="4" fill="#0b1220" />
        <rect width={4.6 * T} height={1.75 * T} rx="2" fill="#1e1b4b" />
        <text x="8" y="12" fontSize="8" fontWeight="800" letterSpacing="0.08em" style={{ fill: '#c4b5fd', ...FONT }}>BRIEF DU MATIN</text>
        {[0.5, 0.8, 0.6, 0.95, 0.7, 1].map((v, i) => <rect key={i} x={10 + i * 9} y={36 - v * 18} width="6" height={v * 18} rx="1" fill={['#f0782f', '#7bd88f', '#e9c46a', '#f48fb1', '#34d399', '#a855f7'][i]} />)}
        <polyline points="70,34 78,28 86,30 94,22 102,18" fill="none" stroke="#38bdf8" strokeWidth="2" />
        <circle cx="102" cy="18" r="2.5" fill="#38bdf8" />
      </g>
      {/* l'horloge, et la photo du grand chef suprême */}
      <g transform={wallMatrix(43.7, 0, 2.6)}><Clock /></g>
      <defs><clipPath id="deco-photo"><rect width="26" height="26" rx="2" /></clipPath>
        <radialGradient id="deco-halo"><stop offset="0" stopColor="#fde68a" stopOpacity="0.55" /><stop offset="1" stopColor="#fde68a" stopOpacity="0" /></radialGradient></defs>
      <g transform={wallMatrix(35.2, 0, 2.75)}>
        <rect x="-4" y="-4" width="34" height="46" rx="2" fill="#b45309" /><rect x="-2" y="-2" width="30" height="42" fill="#fef3c7" />
        <image href={assets.url('aymeric.jpg')} width="26" height="26" clipPath="url(#deco-photo)" preserveAspectRatio="xMidYMid slice" />
        <text x="13" y="32" textAnchor="middle" fontSize="3.9" fontWeight="900" style={{ fill: '#78350f', ...FONT }}>GRAND CHEF</text>
        <text x="13" y="37" textAnchor="middle" fontSize="4.4" fontWeight="900" style={{ fill: '#b45309', ...FONT }}>SUPRÊME</text>
      </g>
      {/* les affiches de la salle vidéo et de l'accueil */}
      <g transform={wallMatrix(7.6, 0, 2.55)}>
        <rect x="-2" y="-2" width={1.4 * T + 4} height={1.25 * T + 4} rx="3" fill="#1f2937" /><rect width={1.4 * T} height={1.25 * T} rx="2" fill="#f0782f" />
        <circle cx="17" cy="13" r="7" fill="#fff" /><path d="M15 9.5 L21 13 L15 16.5 Z" fill="#f0782f" />
        <text x="17" y="27" textAnchor="middle" fontSize="5.5" fontWeight="900" style={{ fill: '#fff', ...FONT }}>ACTION !</text>
      </g>
    </g>,
  );
}

// ─── 1er étage : l'ardoise du café, le chat qui dort, le globe, le juke-box ───

export function etage(): Item[] {
  const items: Item[] = [];
  items.push(...wall(
    <g transform={wallMatrix(18.6, 0, 2.6)}>
      <rect x="-3" y="-3" width={2.6 * T + 6} height={1.45 * T + 6} rx="3" fill="#8b5e3c" />
      <rect width={2.6 * T} height={1.45 * T} fill="#1f2a24" />
      <text x="6" y="10" fontSize="6.5" fontWeight="800" style={{ fill: '#fef3c7', ...FONT }}>AU MENU</text>
      {['Espresso ........ 1 €', 'Cappuccino ..... 2 €', 'Cookie ............ 1 €'].map((l, i) => <text key={l} x="6" y={18 + i * 7} fontSize="4.6" style={{ fill: '#e5e7eb', fontFamily: 'var(--font-body)' }}>{l}</text>)}
    </g>,
  ));
  // un chat roulé en boule sur un pouf du coin sieste
  const [cx, cy] = P(31.2, 4.3, 0.62);
  items.push({ key: k('chat'), depth: at(31.2, 4.3) + 0.6, node: (
    <g>
      <ellipse cx={cx} cy={cy} rx="8" ry="5" fill="#f59e0b" className="deco-breathe" />
      <circle cx={cx + 6} cy={cy - 3} r="3.6" fill="#f59e0b" /><path d={`M${cx + 4} ${cy - 6} l1 -3 l2 2 M${cx + 7.5} ${cy - 6} l1.5 -2.5 l1 3`} fill="#f59e0b" stroke="#d97706" strokeWidth="0.8" />
      <path d={`M${cx - 7} ${cy + 1} q-4 3 2 4`} fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" />
      <text x={cx + 10} y={cy - 9} fontSize="6" fontWeight="800" className="labo-zzz" style={{ fill: '#7c88a3' }}>z</text>
    </g>
  ) });
  // le globe de la bibliothèque
  const [gx, gy] = P(15.3, 12.1, 1.0);
  items.push({ key: k('globe'), depth: at(15.3, 12.1), node: (
    <g>{boxFaces({ x: 15.1, y: 11.9, w: 0.4, d: 0.4, h: 0.6, color: '#8b5e3c', top: '#a87449' })}
      <line x1={gx} y1={gy + 9} x2={gx} y2={gy + 4} stroke="#78350f" strokeWidth="2" />
      <circle cx={gx} cy={gy - 2} r="7" fill="#38bdf8" /><path d={`M${gx - 4} ${gy - 6} q3 2 1 5 q-3 1 -2 3 M${gx + 2} ${gy - 7} q3 3 2 7`} fill="#22c55e" stroke="#22c55e" strokeWidth="1.5" />
      <path d={`M${gx - 9} ${gy - 2} A9 9 0 0 0 ${gx + 9} ${gy - 2}`} fill="none" stroke="#b45309" strokeWidth="1.2" /></g>
  ) });
  // le juke-box de la salle de jeux
  items.push({ key: k('jukebox'), depth: at(47.3, 12.9), node: (
    <g>
      {boxFaces({ x: 46.9, y: 12.4, w: 0.8, d: 0.9, h: 1.5, color: '#7c2d12', top: '#9a3412' })}
      <polygon points={faceX(46.9, 12.5, 13.2, 0.9, 1.4)} style={{ fill: '#fbbf24' }} className="labo-arcade" />
      <polygon points={faceX(46.9, 12.5, 13.2, 0.2, 0.75)} style={{ fill: '#1f2937' }} />
      {[0, 1, 2].map((i) => <polygon key={i} points={faceX(46.89, 12.55 + i * 0.22, 12.7 + i * 0.22, 0.3, 0.65)} style={{ fill: ['#f472b6', '#38bdf8', '#a3e635'][i] }} />)}
    </g>
  ) });
  return items;
}

// ─── Salle vidéo : l'affiche de la dernière vidéo sortie ───

interface LastVideo { id: string; title: string; published: string; channel: string; thumb: string | null }

/** L'affiche de la dernière vidéo (miniature, titre, « nouveau ») ; un clic l'ouvre sur YouTube. */
function VideoPoster({ x, z }: { x: number; z: number }) {
  const { data: v } = useQuery({ queryKey: ['derniere-video'], queryFn: () => api<LastVideo | null>('/api/derniere-video'), staleTime: 3600_000, refetchInterval: 3600_000 });
  const w = 3.2 * T, h = 1.8 * T;
  const title = v ? (v.title.length > 34 ? `${v.title.slice(0, 33)}…` : v.title) : 'Bientôt sur la chaîne';
  return (
    <g transform={wallMatrix(x, 0, z)} className={v ? 'cursor-pointer' : undefined} role={v ? 'link' : undefined} aria-label={v ? `Dernière vidéo : ${v.title}` : undefined}
      onClick={(e) => { if (!v) return; e.stopPropagation(); window.open(`https://www.youtube.com/watch?v=${v.id}`, '_blank', 'noopener'); }}>
      <rect x="-4" y="-4" width={w + 8} height={h + 16} rx="3" fill="#111827" />
      <defs><clipPath id="deco-video"><rect width={w} height={h} rx="2" /></clipPath></defs>
      {v?.thumb ? <image href={v.thumb} width={w} height={h} clipPath="url(#deco-video)" preserveAspectRatio="xMidYMid slice" /> : <rect width={w} height={h} rx="2" fill="#f0782f" />}
      <rect x="3" y="3" width="30" height="9" rx="2" fill="#ef4444" />
      <text x="18" y="10" textAnchor="middle" fontSize="5.5" fontWeight="900" style={{ fill: '#fff', ...FONT }}>NOUVEAU</text>
      <text x={w / 2} y={h + 8} textAnchor="middle" fontSize="5" fontWeight="700" style={{ fill: '#f8fafc', fontFamily: 'var(--font-body)' }}>{title}</text>
    </g>
  );
}

export function video(): Item[] {
  return [{ key: k('affiche-video'), depth: -499, node: <VideoPoster x={18.5} z={2.85} /> }];
}
