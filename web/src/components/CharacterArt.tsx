// Dessin d'un personnage (repère 100 × 110, pieds en 50,104), réutilisé dans les pastilles et dans le labo.
// Sa tenue (`look`, dans shared/team.ts) ajoute couvre-chef, lunettes, t-shirt, cravate, chaussures, bague.
import { memo, useState, type ReactNode } from 'react';
import type { Look } from '@shared/types';

export type Mood = 'idle' | 'walk' | 'talk' | 'sleep';
export type Posture = 'stand' | 'sit';

const darker = (c: string, pct = 25) => `color-mix(in srgb, ${c} ${100 - pct}%, black)`;
const lighter = (c: string, pct = 35) => `color-mix(in srgb, ${c} ${100 - pct}%, white)`;

function Hat({ hat }: { hat: NonNullable<Look['hat']> }): ReactNode {
  const c = hat.color, d = darker(c), l = lighter(c, 25);
  switch (hat.kind) {
    case 'casquette':
    case 'casquette-envers': {
      const back = hat.kind === 'casquette-envers';
      return (
        <g transform={back ? 'translate(100 0) scale(-1 1)' : undefined}>
          <path d="M23 31 C23 7 77 7 77 31 Z" fill={c} />
          <path d="M50 10 C40 12 36 22 36 31 M50 10 C60 12 64 22 64 31" stroke={d} strokeWidth="1.4" fill="none" opacity="0.6" />
          <path d="M68 26 Q92 23 98 31 Q86 35 68 32 Z" fill={d} />
          <circle cx="50" cy="10" r="2.6" fill={d} />
          {back && <rect x="44" y="25" width="12" height="6" rx="2" fill="#0b1220" opacity="0.55" />}
        </g>
      );
    }
    case 'bonnet':
      return (
        <g>
          <path d="M21 33 C21 2 79 2 79 33 Z" fill={c} />
          {[32, 41, 50, 59, 68].map((x) => <line key={x} x1={x} y1="12" x2={x} y2="27" stroke={d} strokeWidth="1.5" opacity="0.45" />)}
          <rect x="19" y="25" width="62" height="10" rx="5" fill={d} />
          <circle cx="50" cy="4" r="6.5" fill={l} />
        </g>
      );
    case 'chapeau':
      return (
        <g>
          <ellipse cx="50" cy="27" rx="40" ry="6.5" fill={d} />
          <path d="M29 27 L33 6 Q50 0 67 6 L71 27 Z" fill={c} />
          <path d="M44 4 Q50 9 56 4" stroke={d} strokeWidth="1.5" fill="none" />
          <rect x="30.5" y="19" width="39" height="5.5" fill="#0b1220" opacity="0.75" />
        </g>
      );
    case 'beret':
      return (
        <g transform="rotate(-10 50 22)">
          <ellipse cx="47" cy="22" rx="33" ry="10.5" fill={c} />
          <ellipse cx="47" cy="19" rx="26" ry="6" fill={l} opacity="0.35" />
          <rect x="47" y="8" width="3" height="6" rx="1.5" fill={d} />
        </g>
      );
    case 'couronne':
      return (
        <g>
          <path d="M27 28 L27 7 L38 17 L50 2 L62 17 L73 7 L73 28 Z" fill={c} stroke={d} strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="27" y="23" width="46" height="5" fill={d} opacity="0.5" />
          <circle cx="50" cy="15" r="3" fill="#e11d48" />
          <circle cx="36" cy="22" r="2" fill="#38bdf8" />
          <circle cx="64" cy="22" r="2" fill="#38bdf8" />
        </g>
      );
    case 'casque-audio':
      return (
        <g>
          <path d="M17 46 C15 2 85 2 83 46" stroke={c} strokeWidth="6" fill="none" strokeLinecap="round" />
          <path d="M22 30 C26 10 74 10 78 30" stroke={l} strokeWidth="1.5" fill="none" opacity="0.5" />
          <rect x="7" y="36" width="15" height="24" rx="7" fill={c} />
          <rect x="78" y="36" width="15" height="24" rx="7" fill={c} />
          <rect x="10" y="40" width="5" height="16" rx="2.5" fill={l} opacity="0.5" />
          <path d="M14 58 Q16 70 30 68" stroke={c} strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <circle cx="31" cy="68" r="3" fill={d} />
        </g>
      );
  }
}

function Glasses({ g }: { g: NonNullable<Look['glasses']> }): ReactNode {
  const frame = { stroke: g.color, strokeWidth: 2.6 };
  if (g.kind === 'rondes') return (
    <g>
      <circle cx="40" cy="46" r="9" fill="white" fillOpacity="0.08" {...frame} />
      <circle cx="60" cy="46" r="9" fill="white" fillOpacity="0.08" {...frame} />
      <path d="M49 45 Q50 43 51 45" fill="none" {...frame} />
    </g>
  );
  if (g.kind === 'carrees') return (
    <g>
      <rect x="30" y="38.5" width="19" height="15" rx="3" fill="white" fillOpacity="0.08" {...frame} />
      <rect x="51" y="38.5" width="19" height="15" rx="3" fill="white" fillOpacity="0.08" {...frame} />
      <line x1="49" y1="44" x2="51" y2="44" {...frame} />
    </g>
  );
  return (
    <g>
      <path d="M29 39 H49 V48 Q49 55 41 55 H37 Q29 55 29 48 Z" fill="#0b1220" {...frame} />
      <path d="M51 39 H71 V48 Q71 55 63 55 H59 Q51 55 51 48 Z" fill="#0b1220" {...frame} />
      <line x1="49" y1="42" x2="51" y2="42" {...frame} />
      <line x1="33" y1="43" x2="38" y2="41" stroke="white" strokeWidth="1.6" opacity="0.6" strokeLinecap="round" />
      <line x1="55" y1="43" x2="60" y2="41" stroke="white" strokeWidth="1.6" opacity="0.6" strokeLinecap="round" />
    </g>
  );
}

function Shirt({ shirt, clip }: { shirt: NonNullable<Look['shirt']>; clip: string }): ReactNode {
  const m = shirt.motifColor ?? lighter(shirt.color, 60);
  return (
    <g clipPath={`url(#${clip})`}>
      <rect x="10" y="66" width="80" height="34" fill={shirt.color} />
      {shirt.motif === 'rayures' && [73, 80, 87, 94].map((y) => <rect key={y} x="10" y={y} width="80" height="3" fill={m} />)}
      <path d="M37 66 Q50 75 63 66" stroke={darker(shirt.color, 30)} strokeWidth="2.2" fill="none" />
      {shirt.motif === 'logo' && <g><circle cx="50" cy="81" r="6.5" fill={m} /><path d="M46.5 84 L50 77 L53.5 84" stroke={shirt.color} strokeWidth="1.8" fill="none" strokeLinejoin="round" /></g>}
      {shirt.motif === 'eclair' && <path d="M53 71 L44 83 L50 83 L46.5 92 L57 79 L51 79 Z" fill={m} />}
      {shirt.motif === 'coeur' && <path d="M50 88 C40 81 42 73 47 74 Q50 75 50 78 Q50 75 53 74 C58 73 60 81 50 88 Z" fill={m} />}
    </g>
  );
}

function Neck({ neck, clip }: { neck: NonNullable<Look['neck']>; clip: string }): ReactNode {
  const c = neck.color, d = darker(c);
  switch (neck.kind) {
    case 'cravate':
      return <g><path d="M46 64 H54 L52.5 69 H47.5 Z" fill={d} /><path d="M47.5 69 H52.5 L56 84 L50 90 L44 84 Z" fill={c} /></g>;
    case 'noeud-pap':
      return <g><path d="M39 61 L49 66 L39 71 Z" fill={c} /><path d="M61 61 L51 66 L61 71 Z" fill={c} /><circle cx="50" cy="66" r="3" fill={d} /></g>;
    case 'echarpe':
      return (
        <g>
          <g clipPath={`url(#${clip})`}><rect x="10" y="61" width="80" height="9" rx="4" fill={c} /><line x1="10" y1="65.5" x2="90" y2="65.5" stroke={d} strokeWidth="1.2" opacity="0.5" /></g>
          <g transform="rotate(8 61 65)"><rect x="57" y="65" width="9" height="20" rx="2.5" fill={c} /><path d="M57 84 h9" stroke={d} strokeWidth="2" strokeDasharray="1.5 1.5" /></g>
        </g>
      );
    case 'collier':
      return <g><path d="M36 64 Q50 76 64 64" stroke={c} strokeWidth="2" fill="none" /><circle cx="50" cy="71.5" r="3.2" fill={c} stroke={d} strokeWidth="1" /></g>;
  }
}

export const CharacterArt = memo(function CharacterArt({ color, look = {}, mood, posture = 'stand', uid }: { color: string; look?: Look; mood: Mood; posture?: Posture; uid: string }) {
  const asleep = mood === 'sleep';
  const sit = posture === 'sit';
  const dark = darker(color, 35);
  const arm = darker(color, 20);
  const clip = `c${uid}`;
  const antenna = !look.hat || look.hat.kind === 'casque-audio';
  const sleeve = look.shirt?.color;
  // Chacun cligne à son rythme : durée et décalage tirés au hasard une fois par personnage.
  const [blink] = useState(() => ({ animationDuration: `${(3.6 + Math.random() * 3).toFixed(2)}s`, animationDelay: `-${(Math.random() * 6).toFixed(2)}s` }));
  return (
    <g className={`chr chr-${mood}${sit ? ' chr-sit' : ''}`}>
      <defs>
        <radialGradient id={`b${uid}`} cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor={lighter(color, 45)} />
          <stop offset="0.55" stopColor={color} />
          <stop offset="1" stopColor={darker(color, 30)} />
        </radialGradient>
        <clipPath id={clip}><rect x="18" y="20" width="64" height="74" rx="30" /></clipPath>
      </defs>
      {!sit && <ellipse cx="50" cy="104" rx="26" ry="5" fill="black" opacity="0.22" />}
      <g transform={sit ? 'translate(0 12)' : undefined}>
        <g className="chr-body">
          {!sit && <>
            <rect x="31" y="88" width="14" height="12" rx="5" fill={dark} />
            <rect x="55" y="88" width="14" height="12" rx="5" fill={dark} />
            {look.shoes && <>
              <path d="M28 104 Q28 95 38 95 Q47 95 47 101 V104 Z" fill={look.shoes} />
              <path d="M53 104 V101 Q53 95 62 95 Q72 95 72 104 Z" fill={look.shoes} />
              <rect x="28" y="102" width="19" height="2.5" rx="1" fill="white" opacity="0.7" />
              <rect x="53" y="102" width="19" height="2.5" rx="1" fill="white" opacity="0.7" />
            </>}
          </>}
          <g className="chr-arm-l">
            <rect x="10" y="56" width="12" height="22" rx="6" fill={arm} />
            {sleeve && <rect x="9" y="55" width="14" height="9" rx="4.5" fill={sleeve} />}
          </g>
          <g className="chr-arm-r">
            <rect x="78" y="56" width="12" height="22" rx="6" fill={arm} />
            {sleeve && <rect x="77" y="55" width="14" height="9" rx="4.5" fill={sleeve} />}
            {look.ring && <g><circle cx="84" cy="73" r="3.2" fill="none" stroke={look.ring} strokeWidth="2.2" /><circle cx="84" cy="69.6" r="1.8" fill={lighter(look.ring, 50)} /></g>}
          </g>
          {antenna && <>
            <line x1="50" y1="22" x2="50" y2="8" stroke={dark} strokeWidth="3" strokeLinecap="round" />
            <circle className="chr-antenna" cx="50" cy="7" r="5" fill={look.antenna ?? color} />
          </>}
          <rect x="18" y="20" width="64" height="74" rx="30" fill={`url(#b${uid})`} />
          {look.shirt
            ? <Shirt shirt={look.shirt} clip={clip} />
            : <rect x="38" y="70" width="24" height="14" rx="7" fill="white" opacity="0.18" />}
          {look.neck && <Neck neck={look.neck} clip={clip} />}
          <rect x="27" y="32" width="46" height="32" rx="14" fill="#0b1220" opacity="0.9" />
          {asleep ? (
            <g stroke="white" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.85">
              <path d="M35 47 q5 5 10 0" />
              <path d="M55 47 q5 5 10 0" />
            </g>
          ) : (
            <g className="chr-eyes" fill="white" style={blink}>
              <ellipse cx="40" cy="46" rx="5" ry="6.5" />
              <ellipse cx="60" cy="46" rx="5" ry="6.5" />
              <circle cx="41.5" cy="44" r="1.8" fill="#0b1220" />
              <circle cx="61.5" cy="44" r="1.8" fill="#0b1220" />
            </g>
          )}
          {look.glasses && <Glasses g={look.glasses} />}
          {mood === 'talk'
            ? <ellipse className="chr-mouth-talk" cx="50" cy="57.5" rx="4" ry="2.5" fill={color} />
            : <path d={asleep ? 'M46 57 h8' : 'M44 56 q6 5 12 0'} stroke={color} strokeWidth="2.5" fill="none" strokeLinecap="round" />}
          <circle cx="31" cy="58" r="3.5" fill="#ff8fa3" opacity={asleep ? 0.25 : 0.45} />
          <circle cx="69" cy="58" r="3.5" fill="#ff8fa3" opacity={asleep ? 0.25 : 0.45} />
          {look.hat && <Hat hat={look.hat} />}
        </g>
      </g>
    </g>
  );
});
