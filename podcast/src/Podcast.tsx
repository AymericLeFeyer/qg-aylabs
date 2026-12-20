// Le daily du QG en vidéo : les chefs sont assis autour de la table, celui qui parle se lève dans sa couleur, sa bouche
// suit le volume de sa voix ; sous-titres de la phrase en cours, barre de progression colorée par prise de parole.
// Tout est calculé à partir de l'image (frame) : aucune animation CSS (Remotion ne les rend pas).
import type { CSSProperties } from 'react';
import { AbsoluteFill, Audio, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { CharacterArt } from '../../web/src/components/CharacterArt';
import type { CastMember, PodcastProps, Turn } from './types';
import './chr.css';

const HUD = '#5fd4ff';
const INK = '#0b1220';
const FONT = 'Inter, "SF Pro Display", system-ui, -apple-system, sans-serif';
const W = 1280;
const TABLE_Y = 452;

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** 0 → 1 quand l'agent prend la parole, 1 → 0 quand le suivant la prend (ressort). */
function activation(agent: string, turns: Turn[], frame: number, fps: number, total: number): number {
  let best = 0;
  turns.forEach((t, i) => {
    if (t.agent !== agent) return;
    const end = turns[i + 1]?.from ?? total + 30;
    const up = spring({ frame: frame - t.from, fps, config: { damping: 15, mass: 0.6 } });
    const down = spring({ frame: frame - end, fps, config: { damping: 18, mass: 0.6 } });
    best = Math.max(best, up * (1 - down));
  });
  return best;
}

/** La prise de parole en cours (ou la dernière, entre deux phrases). */
function currentTurn(turns: Turn[], frame: number): Turn | null {
  let cur: Turn | null = null;
  for (const t of turns) if (t.from <= frame) cur = t;
  return cur;
}

function Seat({ m, i, n, a, talking, env, frame, fps }: { m: CastMember; i: number; n: number; a: number; talking: boolean; env: number; frame: number; fps: number }) {
  const slot = Math.min(200, 1040 / n);
  const x = W / 2 + (i - (n - 1) / 2) * slot;
  const size = Math.min(175, slot * 0.95) * (1 + 0.32 * a);
  const breathe = Math.sin((2 * Math.PI * frame) / (fps * 3.2) + i * 1.7) * 0.018 * (1 - a * 0.5);
  const period = 95 + ((i * 37) % 70);
  const blink = (frame + i * 53) % period < 3 ? 0.12 : 1;
  const swing = talking ? (5 + 14 * env) * Math.sin(frame * 0.33 + i) : 0;
  const vars: Vars = {
    '--bx': 1 + breathe, '--by': 1 - breathe, '--blink': blink,
    '--mouth': talking ? 0.2 + 1.5 * env : 1, '--hop': `${talking ? -3 * env : 0}px`,
    '--arml': `${-swing}deg`, '--armr': `${swing * 0.8}deg`,
    '--glow': 0.65 + 0.35 * Math.sin(frame / 9 + i),
  };
  const lift = 34 * a;
  return (
    <div style={{ position: 'absolute', left: x - size / 2, top: TABLE_Y - size * 1.1 * 0.83 - lift, width: size, height: size * 1.1, zIndex: a > 0.05 ? 5 : 1 }}>
      {/* le projecteur sur celui qui parle */}
      <div style={{ position: 'absolute', inset: '-45%', borderRadius: '50%', background: `radial-gradient(circle, ${m.color}55 0%, ${m.color}00 62%)`, opacity: a }} />
      <svg viewBox="0 0 100 110" width={size} height={size * 1.1} style={{ position: 'relative', overflow: 'visible', opacity: 0.7 + 0.3 * Math.max(a, 0.2) }}>
        <g style={vars}>
          <CharacterArt color={m.color} look={m.look} mood={talking ? 'talk' : 'idle'} posture="sit" uid={`p${i}`} />
        </g>
      </svg>
    </div>
  );
}

function Plate({ m, i, n, a }: { m: CastMember; i: number; n: number; a: number }) {
  const slot = Math.min(200, 1040 / n);
  const x = W / 2 + (i - (n - 1) / 2) * slot;
  return (
    <div style={{
      position: 'absolute', left: x - slot / 2 + 6, width: slot - 12, top: TABLE_Y + 16, textAlign: 'center', zIndex: 6,
      fontFamily: FONT, fontSize: 15, fontWeight: 700, letterSpacing: 0.3, padding: '5px 4px', borderRadius: 8,
      color: a > 0.5 ? INK : '#cbd5e1', background: a > 0.5 ? m.color : 'rgba(15,23,42,0.85)',
      border: `1px solid ${a > 0.5 ? m.color : 'rgba(148,163,184,0.25)'}`, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
      transform: `scale(${1 + 0.08 * a})`,
    }}>{m.name}</div>
  );
}

export function Podcast(p: PodcastProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const total = p.totalFrames;
  const env = p.envelope[frame] ?? 0;
  const turn = currentTurn(p.turns, frame);
  const first = p.turns[0]?.from ?? 60;
  const last = p.turns.at(-1)?.to ?? total;
  const speaker = turn ? p.cast.find((c) => c.agent === turn.agent) : undefined;
  const line = turn ? ([...turn.lines].reverse().find((l) => l.from <= frame) ?? turn.lines[0]) : undefined;
  const lineIn = line ? interpolate(frame - line.from, [0, 6], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 0;
  const intro = interpolate(frame, [0, 10, first - 12, first], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const outro = interpolate(frame, [last + 5, last + 20], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const live = Math.floor(frame / (fps * 0.8)) % 2 === 0;

  return (
    <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 35%, #15213a 0%, ${INK} 60%, #05080f 100%)`, fontFamily: FONT, overflow: 'hidden' }}>
      <Audio src={staticFile(p.audio)} />

      {/* la grille du QG */}
      <AbsoluteFill style={{ backgroundImage: 'linear-gradient(rgba(95,212,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(95,212,255,0.05) 1px, transparent 1px)', backgroundSize: '40px 40px', maskImage: 'radial-gradient(ellipse at 50% 40%, black 30%, transparent 80%)' }} />

      {/* l'en-tête */}
      <div style={{ position: 'absolute', top: 28, left: 40, right: 40, display: 'flex', alignItems: 'center', gap: 14 }}>
        <span style={{ color: INK, background: HUD, fontWeight: 800, fontSize: 15, letterSpacing: 2, padding: '5px 10px', borderRadius: 6 }}>LE DAILY DU QG</span>
        <span style={{ color: '#e2e8f0', fontSize: 20, fontWeight: 600 }}>{p.dateLabel}</span>
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, color: '#fca5a5', fontSize: 14, fontWeight: 700, letterSpacing: 2 }}>
          <span style={{ width: 10, height: 10, borderRadius: 5, background: '#ef4444', opacity: live ? 1 : 0.35, boxShadow: '0 0 10px #ef4444' }} />EN DIRECT DU QG
        </span>
      </div>

      {/* la table et ceux qui y sont assis */}
      {p.cast.map((m, i) => {
        const a = activation(m.agent, p.turns, frame, fps, total);
        const talking = turn?.agent === m.agent && frame < turn.to;
        return <Seat key={m.agent} m={m} i={i} n={p.cast.length} a={a} talking={talking} env={talking ? env : 0} frame={frame} fps={fps} />;
      })}
      <div style={{ position: 'absolute', left: 90, right: 90, top: TABLE_Y, height: 64, zIndex: 4, borderRadius: '18px 18px 30px 30px', background: 'linear-gradient(180deg, #24324d 0%, #141d30 100%)', boxShadow: '0 18px 40px rgba(0,0,0,0.55), inset 0 2px 0 rgba(255,255,255,0.08)' }} />
      {p.cast.map((m, i) => <Plate key={m.agent} m={m} i={i} n={p.cast.length} a={activation(m.agent, p.turns, frame, fps, total)} />)}

      {/* le sous-titre : qui parle, et sa phrase */}
      {speaker && line && frame < last + 5 && (
        <div style={{ position: 'absolute', left: 120, right: 120, top: 548, minHeight: 104, zIndex: 8, display: 'flex', gap: 16, padding: '14px 20px', borderRadius: 14, background: 'rgba(8,13,25,0.86)', border: '1px solid rgba(148,163,184,0.18)', boxShadow: '0 10px 30px rgba(0,0,0,0.45)' }}>
          <div style={{ width: 5, borderRadius: 3, background: speaker.color }} />
          <div style={{ flex: 1 }}>
            <div style={{ color: speaker.color, fontSize: 15, fontWeight: 800, letterSpacing: 1.5, textTransform: 'uppercase' }}>{speaker.name}<span style={{ color: '#64748b', fontWeight: 600, letterSpacing: 0.5, textTransform: 'none' }}> · {speaker.role}</span></div>
            <div style={{ color: '#f1f5f9', fontSize: line.text.length > 150 ? 22 : line.text.length > 100 ? 24 : 27, lineHeight: 1.3, fontWeight: 500, marginTop: 4, opacity: lineIn, transform: `translateY(${(1 - lineIn) * 6}px)` }}>{line.text}</div>
          </div>
        </div>
      )}

      {/* la progression : une couleur par prise de parole */}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, background: 'rgba(148,163,184,0.12)' }}>
        {p.turns.map((t, i) => {
          const c = p.cast.find((x) => x.agent === t.agent)?.color ?? HUD;
          return <div key={i} style={{ position: 'absolute', left: `${(t.from / total) * 100}%`, width: `${((t.to - t.from) / total) * 100}%`, top: 0, bottom: 0, background: c, opacity: frame >= t.from ? 0.95 : 0.3 }} />;
        })}
        <div style={{ position: 'absolute', left: `${(frame / total) * 100}%`, top: -4, width: 3, height: 14, background: '#fff', borderRadius: 2 }} />
      </div>

      {/* le générique d'ouverture */}
      {intro > 0 && (
        <AbsoluteFill style={{ zIndex: 20, background: `rgba(5,8,15,${0.82 * intro})`, alignItems: 'center', justifyContent: 'center', opacity: intro }}>
          <div style={{ color: HUD, fontSize: 22, fontWeight: 800, letterSpacing: 6 }}>LE DAILY DU QG</div>
          <div style={{ color: '#fff', fontSize: 62, fontWeight: 800, marginTop: 10, transform: `scale(${0.94 + 0.06 * intro})` }}>{p.dateLabel}</div>
          <div style={{ color: '#94a3b8', fontSize: 24, marginTop: 18, maxWidth: 1000, textAlign: 'center', lineHeight: 1.35 }}>{p.title}</div>
        </AbsoluteFill>
      )}
      {/* la fin */}
      {outro > 0 && (
        <AbsoluteFill style={{ zIndex: 20, background: `rgba(5,8,15,${0.85 * outro})`, alignItems: 'center', justifyContent: 'center', opacity: outro }}>
          <div style={{ color: '#fff', fontSize: 56, fontWeight: 800 }}>À demain !</div>
          <div style={{ color: HUD, fontSize: 20, fontWeight: 700, letterSpacing: 4, marginTop: 12 }}>NEWS · LA GAZETTE DU QG</div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}
