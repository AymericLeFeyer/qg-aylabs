// Le décor : le rez-de-chaussée du labo, tel que dans le QG (plan et meubles de web/src/lib/laboCarte.tsx), avec
// l'équipe assise autour de la table de la salle de réunion. La caméra (une viewBox) fait un plan large de la salle,
// puis un gros plan sur celui qui parle ; d'un orateur à l'autre, elle glisse.
import { memo, useEffect, useState, type CSSProperties } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { continueRender, delayRender, staticFile } from 'remotion';
import { CharacterArt } from '../../web/src/components/CharacterArt';
import { PLACES, Shell, decor0 } from '../../web/src/lib/laboCarte';
import { P, type Item, type Pt } from '../../web/src/lib/iso';
import type { CastMember } from './types';

/** Le décor ne va rien chercher sur le réseau (les écrans du labo restent sur leurs valeurs par défaut). */
const queries = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

/** Les places autour de la table : le Journaliste en bout (côté fenêtre), puis le rang du fond, puis celui de devant. */
const SEATS = ['reunion-0-a', 'reunion-1-a', 'reunion-2-a', 'reunion-3-a', 'reunion-4-a', 'reunion-5-a', 'reunion-1-b', 'reunion-2-b', 'reunion-3-b', 'reunion-4-b', 'reunion-5-b', 'reunion-0-b'];
export const seatOf = (i: number): Pt => PLACES[SEATS[i % SEATS.length]!]!.seat;
const SCALE = 0.4;

/** Le point de l'écran (repère du labo) où regarder pour voir sa tête et son buste. */
export function focusOf(i: number): [number, number] {
  const [x, y] = P(seatOf(i).x, seatOf(i).y);
  return [x, y - 26];
}
/** Le centre de la salle de réunion, pour le plan large. */
export const ROOM_CENTER: [number, number] = (() => { const [x, y] = P(41, 4.2); return [x, y - 18]; })();

type Vars = CSSProperties & Record<`--${string}`, string | number>;
/** `lit` : il a la parole (0 → 1, il se lève) ; `dim` : quelqu'un d'autre parle (il s'estompe). */
export interface Pose { talking: boolean; env: number; lit: number; dim: number }

function Seated({ m, i, pose, frame }: { m: CastMember; i: number; pose: Pose; frame: number }) {
  const [sx, sy] = P(seatOf(i).x, seatOf(i).y);
  const breathe = Math.sin((2 * Math.PI * frame) / 96 + i * 1.7) * 0.02;
  const period = 95 + ((i * 37) % 70);
  const blink = (frame + i * 53) % period < 3 ? 0.12 : 1;
  const swing = pose.talking ? (5 + 14 * pose.env) * Math.sin(frame * 0.33 + i) : 0;
  const vars: Vars = {
    '--bx': 1 + breathe, '--by': 1 - breathe, '--blink': blink,
    '--mouth': pose.talking ? 0.2 + 1.5 * pose.env : 1, '--hop': `${pose.talking ? -3 * pose.env : 0}px`,
    '--arml': `${-swing}deg`, '--armr': `${swing * 0.8}deg`, '--glow': 0.65 + 0.35 * Math.sin(frame / 9 + i),
  };
  return (
    <g transform={`translate(${sx.toFixed(2)} ${sy.toFixed(2)})`} style={{ ...vars, filter: pose.dim > 0.01 ? `brightness(${1 - 0.35 * pose.dim}) saturate(${1 - 0.5 * pose.dim})` : undefined }}>
      {/* celui qui a la parole se lève, un halo à sa couleur derrière lui */}
      <ellipse cx="0" cy={-24 - 10 * pose.lit} rx={30} ry={30} fill={m.color} opacity={0.28 * pose.lit} style={{ filter: 'blur(6px)' }} />
      <g transform={`translate(0 ${-12 * pose.lit}) translate(${-50 * SCALE} ${-104 * SCALE}) scale(${SCALE})`}>
        <CharacterArt color={m.color} look={m.look} mood={pose.talking ? 'talk' : 'idle'} posture={pose.lit > 0.5 ? 'stand' : 'sit'} uid={`s${i}`} />
      </g>
    </g>
  );
}

/** Les images du décor (photo du grand chef, logo) sont servies à la racine dans le QG : ici, dans le dossier public. */
function useDecorImages() {
  const [handle] = useState(() => delayRender('images du décor'));
  useEffect(() => {
    const imgs = [...document.querySelectorAll<SVGImageElement>('svg image')];
    const loads = imgs.map((el) => {
      const href = el.getAttribute('href') ?? '';
      if (!href.startsWith('/') || href.startsWith('/public')) return Promise.resolve();
      const url = staticFile(href.slice(1));
      el.setAttribute('href', url);
      return new Promise<void>((ok) => { const im = new Image(); im.onload = () => ok(); im.onerror = () => ok(); im.src = url; });
    });
    void Promise.all(loads).then(() => continueRender(handle));
  }, [handle]);
}

const Decor = memo(function Decor({ people }: { people: Item[] }) {
  const items = [...decor0(), ...people].sort((p, q) => p.depth - q.depth);
  return (
    <>
      <Shell floor={0} />
      {items.map((it) => <g key={it.key}>{it.node}</g>)}
    </>
  );
});

export function Scene({ cast, poses, frame, cam }: { cast: CastMember[]; poses: Pose[]; frame: number; cam: { cx: number; cy: number; w: number } }) {
  useDecorImages();
  const h = (cam.w * 9) / 16;
  const people: Item[] = cast.map((m, i) => ({ key: `p-${m.agent}`, depth: seatOf(i).x + seatOf(i).y + 0.05, node: <Seated m={m} i={i} pose={poses[i]!} frame={frame} /> }));
  return (
    <QueryClientProvider client={queries}>
      <svg viewBox={`${cam.cx - cam.w / 2} ${cam.cy - h / 2} ${cam.w} ${h}`} preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
        <Decor people={people} />
      </svg>
    </QueryClientProvider>
  );
}
