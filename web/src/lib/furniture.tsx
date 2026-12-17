// Mobilier du labo, dessiné en isométrique. Chaque fonction renvoie un ou plusieurs objets à trier par profondeur.
import { P, boxFaces, faceX, faceY, flat, pts, shade, type Item } from './iso';

const WOOD = '#c8935f', DESK_TOP = '#e9cfa6', DARK = '#2b3242', METAL = '#8b95a7', CHAIR = '#3b4252';
let n = 0;
const k = (name: string) => `${name}-${n++}`;
const at = (x: number, y: number) => x + y;

/** Bureau (plateau + pieds) avec un écran posé dessus, côté droit, qui regarde vers nous. */
export function desk(x: number, y: number, w = 1.8, d = 0.9, screen = '#38bdf8'): Item[] {
  const h = 0.75, top = 0.08;
  const legs = [[x + 0.05, y + d - 0.13], [x + w - 0.13, y + d - 0.13], [x + w - 0.13, y + 0.05]] as const;
  const mx = x + w - 0.85;
  return [{
    key: k('desk'), depth: at(x + w / 2, y + d / 2),
    node: (
      <g>
        {legs.map(([lx, ly], i) => <g key={i}>{boxFaces({ x: lx, y: ly, w: 0.08, d: 0.08, h: h - top, color: METAL })}</g>)}
        {boxFaces({ x: x + 0.1, y: y + 0.1, w: w - 0.2, d: 0.06, h: 0.35, z: h - top - 0.35, color: shade(WOOD, -10) })}
        {boxFaces({ x, y, w, d, h: top, z: h - top, color: WOOD, top: DESK_TOP })}
        {/* écran : pied, dalle, image */}
        {boxFaces({ x: mx + 0.3, y: y + 0.32, w: 0.1, d: 0.1, h: 0.22, z: h, color: DARK })}
        {boxFaces({ x: mx, y: y + 0.38, w: 0.7, d: 0.06, h: 0.46, z: h + 0.18, color: DARK })}
        <polygon points={faceY(y + 0.44, mx + 0.04, mx + 0.66, h + 0.22, h + 0.6)} style={{ fill: screen }} className="labo-screen" />
        <polyline points={pts([P(mx + 0.1, y + 0.44, h + 0.5), P(mx + 0.45, y + 0.44, h + 0.5)])} stroke="white" strokeOpacity="0.7" strokeWidth="1.5" />
        <polyline points={pts([P(mx + 0.1, y + 0.44, h + 0.4), P(mx + 0.55, y + 0.44, h + 0.4)])} stroke="white" strokeOpacity="0.45" strokeWidth="1.5" />
        <polyline points={pts([P(mx + 0.1, y + 0.44, h + 0.31), P(mx + 0.35, y + 0.44, h + 0.31)])} stroke="white" strokeOpacity="0.45" strokeWidth="1.5" />
        {/* clavier */}
        <polygon points={flat(x + 0.3, y + 0.5, 0.55, 0.2, h + 0.005)} style={{ fill: '#d7dbe3' }} />
      </g>
    ),
  }];
}

/** Chaise de bureau : pied, assise, dossier (derrière la personne assise).
 * `face` : vers où regarde la personne assise (« y+ » par défaut, vers nous côté gauche ; « y- » vers le fond). */
export function chair(x: number, y: number, color = CHAIR, face: 'y+' | 'y-' = 'y+'): Item[] {
  const back = face === 'y+' ? { y: y - 0.42, depth: at(x, y) - 0.4 } : { y: y + 0.32, depth: at(x, y) + 0.4 };
  return [
    { key: k('chair-back'), depth: back.depth, node: boxFaces({ x: x - 0.3, y: back.y, w: 0.6, d: 0.1, h: 0.55, z: 0.5, color }) },
    {
      key: k('chair'), depth: at(x, y) - 0.2,
      node: (
        <g>
          <polygon points={flat(x - 0.35, y - 0.35, 0.7, 0.7, 0.02)} style={{ fill: 'rgb(0 0 0 / .18)' }} />
          {boxFaces({ x: x - 0.04, y: y - 0.04, w: 0.08, d: 0.08, h: 0.4, color: METAL })}
          {boxFaces({ x: x - 0.3, y: y - 0.3, w: 0.6, d: 0.6, h: 0.1, z: 0.4, color })}
        </g>
      ),
    },
  ];
}

/** Plante en pot. */
export function plant(x: number, y: number, size = 1, pot = '#d98c5f'): Item[] {
  const [cx, cy] = P(x + 0.25, y + 0.25, 0.45 + 0.35 * size);
  const r = 13 * size;
  return [{
    key: k('plant'), depth: at(x + 0.25, y + 0.25),
    node: (
      <g>
        {boxFaces({ x, y, w: 0.5, d: 0.5, h: 0.45, color: pot })}
        <ellipse cx={cx - r * 0.55} cy={cy + r * 0.2} rx={r * 0.7} ry={r * 0.55} fill="#3f9d5a" />
        <ellipse cx={cx + r * 0.55} cy={cy + r * 0.25} rx={r * 0.7} ry={r * 0.55} fill="#358a4e" />
        <ellipse cx={cx} cy={cy - r * 0.35} rx={r * 0.75} ry={r * 0.65} fill="#5bbf74" />
        <ellipse cx={cx - r * 0.2} cy={cy - r * 0.55} rx={r * 0.3} ry={r * 0.22} fill="#8fe0a2" opacity="0.7" />
      </g>
    ),
  }];
}

/** Baie de serveurs avec ses tiroirs et ses voyants qui clignotent. */
export function rack(x: number, y: number, i: number): Item[] {
  const w = 1.2, d = 0.9, h = 2.3;
  const rows = [0.3, 0.65, 1, 1.35, 1.7, 2.05];
  return [{
    key: k('rack'), depth: at(x + w / 2, y + d / 2),
    node: (
      <g>
        {boxFaces({ x, y, w, d, h, color: DARK })}
        {rows.map((z, j) => (
          <g key={z}>
            <polygon points={faceY(y + d, x + 0.1, x + w - 0.1, z - 0.12, z + 0.12)} style={{ fill: '#1c2230' }} />
            {[0, 1, 2].map((m) => {
              const [lx, ly] = P(x + 0.25 + m * 0.18, y + d, z);
              const c = (i + j + m) % 4 === 0 ? '#f0782f' : (j + m) % 2 ? '#38bdf8' : '#7bd88f';
              return <circle key={m} cx={lx} cy={ly} r="1.8" className="labo-led" style={{ fill: c, animationDelay: `${((i * 7 + j * 3 + m) % 10) / 5}s` }} />;
            })}
          </g>
        ))}
      </g>
    ),
  }];
}

/** Canapé (dossier du côté `back`, deux accoudoirs, coussins).
 * Les pièces ne se chevauchent pas et se dessinent du fond vers l'avant, sinon le volume « éclate ». */
export function sofa(x: number, y: number, len: number, color: string, back: 'gauche' | 'droite' = 'gauche'): Item[] {
  // le dossier est du côté `back` : un canapé « droite » regarde vers la gauche (x décroissants)
  const W = 1.1, B = 0.3, A = 0.25;
  const sx = back === 'gauche' ? x + B : x, sw = W - B; // assise (et accoudoirs) entre les accoudoirs, devant le dossier
  const backBox = boxFaces({ x: back === 'gauche' ? x : x + sw, y, w: B, d: len, h: 1.05, color: shade(color, -8) });
  const arm = (ay: number) => boxFaces({ x: sx, y: ay, w: sw, d: A, h: 0.7, color: shade(color, -4) });
  const cushion = (len - 2 * A - 0.15) / 2;
  return [{
    key: k('sofa'), depth: at(x + 0.5, y + len / 2),
    node: (
      <g>
        {back === 'gauche' && backBox}
        {arm(y)}
        {boxFaces({ x: sx, y: y + A, w: sw, d: len - 2 * A, h: 0.45, color })}
        {[0, 1].map((c) => <g key={c}>{boxFaces({ x: sx + 0.06, y: y + A + 0.05 + c * (cushion + 0.05), w: sw - 0.12, d: cushion, h: 0.12, z: 0.45, color: shade(color, 10) })}</g>)}
        {arm(y + len - A)}
        {back === 'droite' && backBox}
      </g>
    ),
  }];
}

/** Fauteuil : dossier au fond, deux accoudoirs, l'assise entre eux (pièces dessinées du fond vers l'avant). */
export function armchair(x: number, y: number, color: string): Item[] {
  const s = 0.95, B = 0.25, A = 0.2;
  return [{
    key: k('armchair'), depth: at(x + 0.45, y + 0.45) - 0.3,
    node: (
      <g>
        {boxFaces({ x, y, w: s, d: B, h: 0.95, color: shade(color, -8) })}
        {boxFaces({ x, y: y + B, w: A, d: s - B, h: 0.65, color: shade(color, -4) })}
        {boxFaces({ x: x + A, y: y + B, w: s - 2 * A, d: s - B, h: 0.42, color })}
        {boxFaces({ x: x + s - A, y: y + B, w: A, d: s - B, h: 0.65, color: shade(color, -4) })}
      </g>
    ),
  }];
}

/** Meuble de télé et écran. */
export function tv(x: number, y: number): Item[] {
  return [{
    key: k('tv'), depth: at(x + 1.2, y + 0.25),
    node: (
      <g>
        {boxFaces({ x, y, w: 2.4, d: 0.5, h: 0.45, color: '#6d5a4b' })}
        {boxFaces({ x: x + 0.2, y: y + 0.18, w: 2, d: 0.08, h: 1.05, z: 0.5, color: '#1a1f2b' })}
      </g>
    ),
  }];
}

/** Télé contre le mur de gauche, écran tourné vers la pièce (x croissants). */
export function tvSide(x: number, y: number): Item[] {
  return [{
    key: k('tv'), depth: at(x + 0.25, y + 1.2),
    node: (
      <g>
        {boxFaces({ x, y, w: 0.5, d: 2.4, h: 0.45, color: '#6d5a4b' })}
        {boxFaces({ x: x + 0.2, y: y + 0.2, w: 0.08, d: 2, h: 1.05, z: 0.5, color: '#1a1f2b' })}
        <polygon points={faceX(x + 0.285, y + 0.3, y + 2.1, 0.6, 1.45)} style={{ fill: '#2b3a55', opacity: 0.9 }} />
      </g>
    ),
  }];
}

/** Plan de travail de cuisine contre le mur de gauche : meubles, plan, évier, plaque. */
export function kitchen(x: number, y: number, len: number): Item[] {
  return [{
    key: k('kitchen'), depth: at(x + 0.45, y + len / 2) - 1,
    node: (
      <g>
        {boxFaces({ x, y, w: 0.9, d: len, h: 0.85, color: '#f2efe9', top: '#bfc6d1' })}
        {Array.from({ length: Math.floor(len / 0.75) }, (_, i) => (
          <polygon key={i} points={faceX(x + 0.9, y + 0.08 + i * 0.75, y + 0.7 + i * 0.75, 0.1, 0.75)} style={{ fill: 'none', stroke: '#c9ccd3', strokeWidth: 1 }} />
        ))}
        <polygon points={flat(x + 0.2, y + 0.6, 0.5, 0.7, 0.86)} style={{ fill: '#8f99a8' }} />
        <polygon points={flat(x + 0.15, y + len - 1.3, 0.6, 0.9, 0.86)} style={{ fill: '#2b3242' }} />
        {[0, 1].map((c) => {
          const [hx, hy] = P(x + 0.32 + c * 0.3, y + len - 0.9, 0.87);
          return <ellipse key={c} cx={hx} cy={hy} rx="5" ry="2.8" fill="none" stroke="#f0782f" strokeWidth="1.3" />;
        })}
        {boxFaces({ x: x + 0.05, y: y + 0.2, w: 0.25, d: len - 0.4, h: 0.6, z: 1.7, color: '#f2efe9' })}
      </g>
    ),
  }];
}

/** Tabouret haut. */
export function stool(x: number, y: number): Item[] {
  return [{
    key: k('stool'), depth: at(x, y) - 0.2,
    node: (
      <g>
        {boxFaces({ x: x - 0.04, y: y - 0.04, w: 0.08, d: 0.08, h: 0.55, color: METAL })}
        {boxFaces({ x: x - 0.25, y: y - 0.25, w: 0.5, d: 0.5, h: 0.08, z: 0.55, color: '#c8935f' })}
      </g>
    ),
  }];
}

/** Grande table de réunion. */
export function meetingTable(x: number, y: number, w: number, d: number): Item[] {
  return [{
    key: k('table'), depth: at(x + w / 2, y + d / 2),
    node: (
      <g>
        {boxFaces({ x: x + 0.4, y: y + 0.4, w: w - 0.8, d: d - 0.8, h: 0.68, color: '#4a5263' })}
        {boxFaces({ x, y, w, d, h: 0.08, z: 0.68, color: '#3d4454', top: '#e8edf5' })}
        <polygon points={flat(x + w / 2 - 0.3, y + d / 2 - 0.2, 0.6, 0.4, 0.77)} style={{ fill: '#2b3242' }} />
      </g>
    ),
  }];
}

/** Comptoir de café avec machine et tasses. */
export function coffeeBar(x: number, y: number, w: number): Item[] {
  return [{
    key: k('coffee'), depth: at(x + w / 2, y + 0.4) - 0.5,
    node: (
      <g>
        {boxFaces({ x, y, w, d: 0.8, h: 0.95, color: '#7a5235', top: '#e6d5bf' })}
        {boxFaces({ x: x + 0.3, y: y + 0.15, w: 0.6, d: 0.5, h: 0.7, z: 0.95, color: '#2b3242' })}
        <polygon points={faceY(y + 0.65, x + 0.38, x + 0.82, 1.25, 1.5)} style={{ fill: '#f0782f' }} className="labo-screen" />
        {[0, 1, 2].map((c) => <g key={c}>{boxFaces({ x: x + 1.3 + c * 0.35, y: y + 0.3, w: 0.16, d: 0.16, h: 0.18, z: 0.95, color: '#f4f6fb' })}</g>)}
      </g>
    ),
  }];
}

/** Table haute ronde (vue comme un carré arrondi) avec un pied. */
export function highTable(x: number, y: number): Item[] {
  const [cx, cy] = P(x, y, 1.05);
  return [{
    key: k('hightable'), depth: at(x, y),
    node: (
      <g>
        {boxFaces({ x: x - 0.06, y: y - 0.06, w: 0.12, d: 0.12, h: 1.05, color: METAL })}
        <ellipse cx={cx} cy={cy + 3} rx="23" ry="13" fill="#9a6b45" />
        <ellipse cx={cx} cy={cy} rx="23" ry="13" fill="#e6d5bf" />
      </g>
    ),
  }];
}

/** Étagère de livres contre un mur (face visible côté y + d). */
export function bookshelf(x: number, y: number, w: number): Item[] {
  const h = 2, d = 0.45, levels = [0.1, 0.55, 1, 1.45];
  const colors = ['#e07a5f', '#3d85c6', '#e9c46a', '#7bd88f', '#c792ea', '#f4a261'];
  return [{
    key: k('shelf'), depth: at(x + w / 2, y + d / 2) - 0.5,
    node: (
      <g>
        {boxFaces({ x, y, w, d, h, color: '#8b5e3c' })}
        {levels.map((z, i) => (
          <g key={z}>
            <polygon points={faceY(y + d, x + 0.06, x + w - 0.06, z, z + 0.4)} style={{ fill: '#5a3b24' }} />
            {Array.from({ length: Math.floor((w - 0.2) / 0.16) }, (_, b) => {
              const bx = x + 0.1 + b * 0.16, bh = 0.26 + ((b * 7 + i * 3) % 4) * 0.03;
              return <polygon key={b} points={faceY(y + d, bx, bx + 0.12, z, z + bh)} style={{ fill: colors[(b + i * 2) % colors.length] }} />;
            })}
          </g>
        ))}
      </g>
    ),
  }];
}

/** Caméra sur trépied, tournée vers le fond vert. */
export function camera(x: number, y: number): Item[] {
  const top = P(x, y, 1.25);
  const feet = [P(x - 0.35, y + 0.2), P(x + 0.3, y + 0.25), P(x, y - 0.4)];
  return [{
    key: k('camera'), depth: at(x, y),
    node: (
      <g>
        {feet.map(([fx, fy], i) => <line key={i} x1={top[0]} y1={top[1]} x2={fx} y2={fy} stroke="#1c2230" strokeWidth="2.2" strokeLinecap="round" />)}
        {boxFaces({ x: x - 0.25, y: y - 0.2, w: 0.5, d: 0.35, h: 0.32, z: 1.25, color: '#1c2230' })}
        {boxFaces({ x: x - 0.12, y: y - 0.5, w: 0.24, d: 0.3, h: 0.22, z: 1.3, color: '#2b3242' })}
        <circle cx={P(x + 0.2, y + 0.15, 1.5)[0]} cy={P(x + 0.2, y + 0.15, 1.5)[1]} r="2.2" fill="#ef4444" className="labo-led" />
      </g>
    ),
  }];
}

/** Projecteur à softbox sur pied. */
export function softbox(x: number, y: number): Item[] {
  const [bx, by] = P(x, y);
  const [tx, ty] = P(x, y, 1.6);
  return [{
    key: k('softbox'), depth: at(x, y),
    node: (
      <g>
        <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#1c2230" strokeWidth="2.2" />
        <line x1={bx - 9} y1={by + 2} x2={bx + 9} y2={by - 2} stroke="#1c2230" strokeWidth="2.2" strokeLinecap="round" />
        {boxFaces({ x: x - 0.4, y: y - 0.1, w: 0.8, d: 0.2, h: 0.75, z: 1.5, color: '#1c2230' })}
        <polygon points={faceY(y + 0.1, x - 0.33, x + 0.33, 1.56, 2.18)} style={{ fill: '#fff7e0' }} className="labo-glow" />
      </g>
    ),
  }];
}

/** Tapis. */
export function rug(x: number, y: number, w: number, d: number, color: string): Item[] {
  return [{
    key: k('rug'), depth: -1000,
    node: (
      <g>
        <polygon points={flat(x, y, w, d, 0.01)} style={{ fill: color }} />
        <polygon points={flat(x + 0.2, y + 0.2, w - 0.4, d - 0.4, 0.012)} style={{ fill: 'none', stroke: shade(color, 30), strokeWidth: 2 }} />
      </g>
    ),
  }];
}

/** Lampadaire. */
export function floorLamp(x: number, y: number): Item[] {
  const [bx, by] = P(x, y);
  const [tx, ty] = P(x, y, 1.7);
  return [{
    key: k('lamp'), depth: at(x, y),
    node: (
      <g>
        <ellipse cx={bx} cy={by} rx="7" ry="3.5" fill="#2b3242" />
        <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#2b3242" strokeWidth="2" />
        <path d={`M${tx - 11} ${ty + 6} L${tx - 6} ${ty - 8} L${tx + 6} ${ty - 8} L${tx + 11} ${ty + 6} Z`} fill="#ffe3a3" className="labo-glow" />
      </g>
    ),
  }];
}

/** Paroi vitrée basse. */
export function glass(x: number, y: number, w: number, d: number): Item[] {
  return [{
    key: k('glass'), depth: at(x + w / 2, y + d / 2) - 0.6,
    node: (
      <g>
        {boxFaces({ x, y, w, d, h: 1.1, color: '#bfe3ff', opacity: 0.32 })}
        {boxFaces({ x, y, w, d, h: 0.06, z: 1.1, color: '#9aa6b8' })}
      </g>
    ),
  }];
}

/** Console de mixage : un long plan incliné avec ses curseurs, deux enceintes. */
export function mixingDesk(x: number, y: number, w: number): Item[] {
  const h = 0.8;
  return [{
    key: k('console'), depth: at(x + w / 2, y + 0.5),
    node: (
      <g>
        {boxFaces({ x, y, w, d: 1, h, color: '#2b3242', top: '#3b4252' })}
        {Array.from({ length: Math.floor((w - 0.4) / 0.22) }, (_, i) => {
          const fx = x + 0.25 + i * 0.22;
          const [ax, ay] = P(fx, y + 0.2, h + 0.01);
          const [bx, by] = P(fx, y + 0.8, h + 0.01);
          const knob = 0.25 + ((i * 37) % 50) / 100;
          const [kx, ky] = P(fx, y + 0.2 + knob * 0.6, h + 0.02);
          return <g key={i}><line x1={ax} y1={ay} x2={bx} y2={by} stroke="#111827" strokeWidth="1.4" /><circle cx={kx} cy={ky} r="1.9" fill={i % 5 === 0 ? '#f0782f' : '#e5e7eb'} /></g>;
        })}
        {[x + 0.05, x + w - 0.45].map((sx) => <g key={sx}>{boxFaces({ x: sx, y: y + 0.1, w: 0.4, d: 0.35, h: 0.55, z: h, color: '#111827' })}</g>)}
      </g>
    ),
  }];
}

/** Micro de studio sur pied, avec son filtre anti-pop. */
export function mic(x: number, y: number): Item[] {
  const [bx, by] = P(x, y);
  const [tx, ty] = P(x, y, 1.45);
  return [{
    key: k('mic'), depth: at(x, y),
    node: (
      <g>
        <ellipse cx={bx} cy={by} rx="8" ry="4" fill="#111827" />
        <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#374151" strokeWidth="2.2" />
        <line x1={tx} y1={ty} x2={tx + 9} y2={ty - 4} stroke="#374151" strokeWidth="2" />
        <rect x={tx + 6} y={ty - 13} width="7" height="12" rx="3.5" fill="#9ca3af" stroke="#4b5563" strokeWidth="1" />
        <circle cx={tx - 3} cy={ty - 7} r="6" fill="none" stroke="#111827" strokeWidth="1.2" opacity="0.7" />
      </g>
    ),
  }];
}

/** Cabine de prise de son vitrée. */
export function booth(x: number, y: number, w: number, d: number): Item[] {
  return [{
    key: k('booth'), depth: at(x + w / 2, y + d / 2) - 0.4,
    node: (
      <g>
        <polygon points={flat(x, y, w, d, 0.01)} style={{ fill: '#4b3b6b', opacity: 0.55 }} />
        {boxFaces({ x, y: y + d - 0.06, w, d: 0.06, h: 2.1, color: '#bfe3ff', opacity: 0.35 })}
        {boxFaces({ x: x + w - 0.06, y, w: 0.06, d, h: 2.1, color: '#bfe3ff', opacity: 0.35 })}
        {boxFaces({ x, y, w, d, h: 0.06, z: 2.1, color: '#6b7280', opacity: 0.9 })}
      </g>
    ),
  }];
}

/** Fauteuil bistrot rond (coin café). */
export function bistroTable(x: number, y: number): Item[] {
  const [cx, cy] = P(x, y, 0.72);
  return [{
    key: k('bistro'), depth: at(x, y),
    node: (
      <g>
        {boxFaces({ x: x - 0.05, y: y - 0.05, w: 0.1, d: 0.1, h: 0.72, color: '#374151' })}
        <ellipse cx={cx} cy={cy + 2} rx="17" ry="9.5" fill="#7a5235" />
        <ellipse cx={cx} cy={cy} rx="17" ry="9.5" fill="#e6d5bf" />
        {boxFaces({ x: x + 0.1, y: y - 0.1, w: 0.14, d: 0.14, h: 0.14, z: 0.73, color: '#f4f6fb' })}
      </g>
    ),
  }];
}
