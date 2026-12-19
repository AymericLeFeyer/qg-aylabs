// Le mobilier de l'espace détente, de la salle de jeux et de la terrasse : là où les agents vivent quand ils ne
// travaillent pas (ping-pong, babyfoot, bornes d'arcade, poufs, aquarium, arbres, parasols, transats, hamac).
import { P, boxFaces, faceY, flat, pts, shade, wallMatrix, T, type Item } from './iso';

let n = 0;
const k = (name: string) => `${name}-${n++}`;
const at = (x: number, y: number) => x + y;

/** Table de ping-pong (longueur le long de x), filet au milieu. La balle est dessinée à part, quand on joue. */
export function pingPong(x: number, y: number, w = 2.7, d = 1.5): Item[] {
  const h = 0.76;
  const legs = [[x + 0.15, y + 0.15], [x + w - 0.25, y + 0.15], [x + 0.15, y + d - 0.25], [x + w - 0.25, y + d - 0.25]] as const;
  return [{
    key: k('pingpong'), depth: at(x + w / 2, y + d / 2),
    node: (
      <g>
        {legs.map(([lx, ly], i) => <g key={i}>{boxFaces({ x: lx, y: ly, w: 0.1, d: 0.1, h: h - 0.06, color: '#374151' })}</g>)}
        {boxFaces({ x, y, w, d, h: 0.06, z: h - 0.06, color: '#1d6b4f', top: '#22805d' })}
        <polyline points={pts([P(x + 0.04, y + d / 2, h + 0.002), P(x + w - 0.04, y + d / 2, h + 0.002)])} stroke="white" strokeOpacity="0.8" strokeWidth="1.2" />
        <polygon points={flat(x + 0.04, y + 0.04, w - 0.08, d - 0.08, h + 0.001)} style={{ fill: 'none', stroke: 'white', strokeOpacity: 0.85, strokeWidth: 1.4 }} />
        {/* filet */}
        {boxFaces({ x: x + w / 2 - 0.02, y: y - 0.06, w: 0.04, d: d + 0.12, h: 0.16, z: h, color: '#e5e7eb', opacity: 0.85 })}
      </g>
    ),
  }];
}

/** La balle : elle va et vient au-dessus de la table (animation CSS), seulement quand deux joueurs y sont. */
export function pingPongBall(x: number, y: number, w = 2.7, d = 1.5): Item {
  const [ax, ay] = P(x + 0.3, y + d / 2, 1.05), [bx, by] = P(x + w - 0.3, y + d / 2, 1.05);
  return {
    key: 'pingpong-ball', depth: at(x + w / 2, y + d / 2) + 0.2,
    node: (
      <g style={{ ['--bx' as string]: `${bx - ax}px`, ['--by' as string]: `${by - ay}px` }}>
        <circle cx={ax} cy={ay} r="2.6" fill="#fb923c" stroke="#fff" strokeWidth="0.8" className="labo-ball" />
      </g>
    ),
  };
}

/** Babyfoot (longueur le long de x) : caisse, terrain vert, barres et petits joueurs. */
export function babyfoot(x: number, y: number, w = 1.7, d = 0.9): Item[] {
  const h = 0.85;
  return [{
    key: k('babyfoot'), depth: at(x + w / 2, y + d / 2),
    node: (
      <g>
        {[[x + 0.1, y + 0.1], [x + w - 0.2, y + 0.1], [x + 0.1, y + d - 0.2], [x + w - 0.2, y + d - 0.2]].map(([lx, ly], i) => <g key={i}>{boxFaces({ x: lx!, y: ly!, w: 0.1, d: 0.1, h: h - 0.3, color: '#5b3a24' })}</g>)}
        {boxFaces({ x, y, w, d, h: 0.3, z: h - 0.3, color: '#8b5a3c', top: '#3f9d5a' })}
        {[0.25, 0.55, 0.85, 1.15, 1.45].map((u, i) => {
          const [a0, a1] = P(x + u, y - 0.15, h + 0.08), [b0, b1] = P(x + u, y + d + 0.15, h + 0.08);
          return (
            <g key={u}>
              <line x1={a0} y1={a1} x2={b0} y2={b1} stroke="#c0c6d0" strokeWidth="1.6" />
              {[0.3, 0.6].map((v) => { const [px, py] = P(x + u, y + v, h + 0.02); return <rect key={v} x={px - 1.6} y={py - 5} width="3.2" height="6" rx="1" fill={i % 2 ? '#ef4444' : '#2563eb'} />; })}
            </g>
          );
        })}
      </g>
    ),
  }];
}

/** Borne d'arcade contre le mur du fond, écran qui scintille. */
export function arcade(x: number, y: number, color: string): Item[] {
  const w = 0.95, d = 0.8;
  return [{
    key: k('arcade'), depth: at(x + w / 2, y + d / 2),
    node: (
      <g>
        {boxFaces({ x, y, w, d, h: 1.9, color: '#1f2937' })}
        {boxFaces({ x: x - 0.02, y: y + d - 0.04, w: w + 0.04, d: 0.06, h: 0.32, z: 1.6, color, top: shade(color, 30) })}
        <polygon points={faceY(y + d + 0.005, x + 0.12, x + w - 0.12, 0.95, 1.5)} style={{ fill: '#0b1220' }} />
        <polygon points={faceY(y + d + 0.01, x + 0.17, x + w - 0.17, 1.0, 1.45)} style={{ fill: color }} className="labo-arcade" />
        {boxFaces({ x: x + 0.05, y: y + d - 0.02, w: w - 0.1, d: 0.3, h: 0.08, z: 0.82, color: '#374151' })}
        {[0.3, 0.55, 0.7].map((u, i) => { const [bx, by] = P(x + u, y + d + 0.15, 0.92); return <circle key={u} cx={bx} cy={by} r="1.8" fill={['#ef4444', '#facc15', '#22c55e'][i]} />; })}
      </g>
    ),
  }];
}

/** Pouf (poire) : une goutte molle posée au sol. */
export function beanbag(x: number, y: number, color: string): Item[] {
  const [cx, cy] = P(x, y, 0.25);
  return [{
    key: k('beanbag'), depth: at(x, y) - 0.25,
    node: (
      <g>
        <ellipse cx={cx} cy={cy + 6} rx="19" ry="9" fill="rgb(0 0 0 / .15)" />
        <path d={`M${cx - 18} ${cy + 4} C${cx - 20} ${cy - 10}, ${cx - 6} ${cy - 18}, ${cx + 4} ${cy - 14} C${cx + 16} ${cy - 10}, ${cx + 20} ${cy - 2}, ${cx + 17} ${cy + 5} C${cx + 10} ${cy + 12}, ${cx - 12} ${cy + 12}, ${cx - 18} ${cy + 4} Z`} fill={color} />
        <ellipse cx={cx - 3} cy={cy - 8} rx="8" ry="4" fill={shade(color, 25)} opacity="0.6" />
      </g>
    ),
  }];
}

/** Table basse. */
export function lowTable(x: number, y: number, w: number, d: number, color = '#8b5a3c'): Item[] {
  return [{ key: k('lowtable'), depth: at(x + w / 2, y + d / 2), node: <g>{boxFaces({ x, y, w, d, h: 0.38, color, top: shade(color, 20) })}{boxFaces({ x: x + 0.3, y: y + 0.2, w: 0.25, d: 0.25, h: 0.1, z: 0.38, color: '#f4f6fb' })}</g> }];
}

/** Aquarium sur son meuble, poissons qui nagent (animation CSS). */
export function aquarium(x: number, y: number, w = 2.2, d = 0.6): Item[] {
  const fish = [[0.4, 0.75, '#fb923c'], [1.2, 0.95, '#facc15'], [1.7, 0.7, '#f472b6']] as const;
  return [{
    key: k('aquarium'), depth: at(x + w / 2, y + d / 2),
    node: (
      <g>
        {boxFaces({ x, y, w, d, h: 0.5, color: '#334155' })}
        {boxFaces({ x, y, w, d, h: 0.75, z: 0.5, color: '#38bdf8', top: '#7dd3fc', opacity: 0.55 })}
        <polygon points={faceY(y + d + 0.01, x + 0.05, x + w - 0.05, 0.52, 0.62)} style={{ fill: '#e7c48a' }} />
        {fish.map(([u, z, c], i) => {
          const [fx, fy] = P(x + u, y + d + 0.02, z);
          return <path key={i} d={`M${fx} ${fy} l7 -3 l0 6 z M${fx + 7} ${fy} l4 -3 l0 6 z`} fill={c} className="labo-fish" style={{ animationDelay: `${i * 1.3}s` }} />;
        })}
        {[0.6, 1.5].map((u) => { const [bx, by] = P(x + u, y + d / 2, 0.62); return <path key={u} d={`M${bx} ${by} q-3 -8 0 -16 q3 -8 0 -14`} stroke="#22c55e" strokeWidth="2.2" fill="none" />; })}
      </g>
    ),
  }];
}

/** Arbre (terrasse) : tronc et grosse ramure en boules. */
export function tree(x: number, y: number, size = 1): Item[] {
  const [bx, by] = P(x, y), [tx, ty] = P(x, y, 1.3 * size);
  const r = 26 * size;
  return [{
    key: k('tree'), depth: at(x, y),
    node: (
      <g>
        <ellipse cx={bx} cy={by} rx={r * 0.9} ry={r * 0.42} fill="rgb(0 0 0 / .13)" />
        <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#7a5235" strokeWidth={6 * size} strokeLinecap="round" />
        <circle cx={tx - r * 0.5} cy={ty + r * 0.1} r={r * 0.62} fill="#358a4e" />
        <circle cx={tx + r * 0.5} cy={ty + r * 0.05} r={r * 0.6} fill="#2f7d46" />
        <circle cx={tx} cy={ty - r * 0.45} r={r * 0.72} fill="#4cae68" />
        <circle cx={tx - r * 0.2} cy={ty - r * 0.7} r={r * 0.3} fill="#7fd396" opacity="0.7" />
      </g>
    ),
  }];
}

/** Buisson bas. */
export function bush(x: number, y: number, size = 1): Item[] {
  const [cx, cy] = P(x, y, 0.2);
  const r = 12 * size;
  return [{ key: k('bush'), depth: at(x, y), node: <g><ellipse cx={cx - r * 0.5} cy={cy} rx={r} ry={r * 0.7} fill="#2f7d46" /><ellipse cx={cx + r * 0.5} cy={cy + 1} rx={r} ry={r * 0.7} fill="#358a4e" /><ellipse cx={cx} cy={cy - r * 0.4} rx={r * 0.9} ry={r * 0.6} fill="#4cae68" /></g> }];
}

/** Table ronde sous un parasol rayé. */
export function parasol(x: number, y: number, color: string): Item[] {
  const [bx, by] = P(x, y), [tx, ty] = P(x, y, 2.1), [cx, cy] = P(x, y, 0.72);
  return [
    {
      key: k('parasol-table'), depth: at(x, y),
      node: (
        <g>
          {boxFaces({ x: x - 0.05, y: y - 0.05, w: 0.1, d: 0.1, h: 0.72, color: '#e5e7eb' })}
          <ellipse cx={cx} cy={cy + 2} rx="20" ry="11" fill="#cbd5e1" />
          <ellipse cx={cx} cy={cy} rx="20" ry="11" fill="#f8fafc" />
        </g>
      ),
    },
    {
      // la toile passe au-dessus des têtes : dessinée devant tout ce qui est autour
      key: k('parasol-top'), depth: at(x, y) + 1.6,
      node: (
        <g opacity="0.95">
          <line x1={bx} y1={by - 18} x2={tx} y2={ty} stroke="#9ca3af" strokeWidth="2" />
          <path d={`M${tx - 44} ${ty + 16} Q${tx} ${ty - 14} ${tx + 44} ${ty + 16} Q${tx} ${ty + 30} ${tx - 44} ${ty + 16} Z`} fill={color} />
          <path d={`M${tx - 22} ${ty + 7} Q${tx - 8} ${ty - 2} ${tx} ${ty - 3} L${tx} ${ty + 22} Q${tx - 14} ${ty + 22} ${tx - 22} ${ty + 20} Z`} fill="white" opacity="0.55" />
          <path d={`M${tx + 22} ${ty + 7} Q${tx + 36} ${ty + 12} ${tx + 44} ${ty + 16} Q${tx + 34} ${ty + 21} ${tx + 22} ${ty + 22} Z`} fill="white" opacity="0.55" />
        </g>
      ),
    },
  ];
}

/** Transat (chaise longue), tête vers le fond (y petits). */
export function deckchair(x: number, y: number, color: string): Item[] {
  return [{
    key: k('deckchair'), depth: at(x + 0.35, y + 0.9) - 0.4,
    node: (
      <g>
        {boxFaces({ x, y: y + 0.6, w: 0.7, d: 1.1, h: 0.25, color: '#d6b98c' })}
        {boxFaces({ x: x + 0.03, y: y + 0.65, w: 0.64, d: 1.0, h: 0.04, z: 0.25, color, top: shade(color, 20) })}
        <polygon points={pts([P(x, y + 0.6, 0.29), P(x + 0.7, y + 0.6, 0.29), P(x + 0.7, y + 0.1, 0.85), P(x, y + 0.1, 0.85)])} style={{ fill: shade(color, 8) }} />
      </g>
    ),
  }];
}

/** Hamac tendu entre deux poteaux (le long de x). */
export function hammock(x: number, y: number, len: number, color: string): Item[] {
  const [a0, a1] = P(x, y, 1.1), [b0, b1] = P(x + len, y, 1.1);
  const [m0, m1] = P(x + len / 2, y, 0.45);
  const post = (px: number) => boxFaces({ x: px - 0.06, y: y - 0.06, w: 0.12, d: 0.12, h: 1.3, color: '#7a5235' });
  return [{
    key: k('hammock'), depth: at(x + len / 2, y) - 0.3,
    node: (
      <g>
        {post(x)}{post(x + len)}
        <path d={`M${a0} ${a1} Q${m0} ${m1 + 26} ${b0} ${b1}`} stroke={shade(color, -20)} strokeWidth="2" fill="none" />
        <path d={`M${a0 + 10} ${a1 + 6} Q${m0} ${m1 + 30} ${b0 - 10} ${b1 + 6} Q${m0} ${m1 + 12} ${a0 + 10} ${a1 + 6} Z`} fill={color} />
      </g>
    ),
  }];
}

/** Enseigne au néon sur le mur du fond (plan y = cte). */
export function neon(x: number, y: number, z: number, text: string, color: string): Item[] {
  const w = text.length * 0.42 + 0.6;
  return [{
    key: k('neon'), depth: -500,
    node: (
      <g transform={wallMatrix(x, y, z)}>
        <rect width={w * T} height={0.9 * T} rx="8" fill="#0b1220" opacity="0.85" />
        <text x={(w * T) / 2} y={0.62 * T} textAnchor="middle" fontSize="15" fontWeight="800" letterSpacing="0.12em" className="labo-neon" style={{ fill: color, fontFamily: 'var(--font-head)' }}>{text}</text>
      </g>
    ),
  }];
}

/** Barrière en bois basse, le long de x ou de y. */
export function fence(x: number, y: number, len: number, along: 'x' | 'y'): Item[] {
  const w = along === 'x' ? len : 0.08, d = along === 'y' ? len : 0.08;
  const posts = Array.from({ length: Math.floor(len / 0.8) + 1 }, (_, i) => i * 0.8);
  return [{
    key: k('fence'), depth: at(x + w / 2, y + d / 2) - 0.5,
    node: (
      <g>
        {posts.map((u) => <g key={u}>{boxFaces({ x: along === 'x' ? x + u : x, y: along === 'y' ? y + u : y, w: 0.1, d: 0.1, h: 0.6, color: '#a16207' })}</g>)}
        {boxFaces({ x, y, w, d, h: 0.07, z: 0.48, color: '#ca8a04' })}
      </g>
    ),
  }];
}
