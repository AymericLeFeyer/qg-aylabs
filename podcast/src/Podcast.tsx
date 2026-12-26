// Le daily du QG en vidéo, tourné dans la salle de réunion du labo : plan large sur l'équipe autour de la table, puis
// la caméra va en gros plan sur chacun à son tour. Pendant qu'il parle : son nom, le titre de ce qu'il dit (mot par
// mot), ses infos importantes écrites à l'écran au moment où il en parle, la météo, les tâches ou les anniversaires
// quand c'est sa rubrique, et les sous-titres karaoké. Tout est calculé à partir de l'image (frame).
import { AbsoluteFill, Audio, Easing, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { ROOM_CENTER, Scene, focusOf, type Pose } from './Scene';
import { RubriqueView } from './Rubriques';
import { AnimatedTitle, FONT, HUD, InfoCard, Karaoke, LowerThird } from './Texts';
import type { PodcastProps, Turn } from './types';
import './chr.css';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const ease = Easing.inOut(Easing.cubic);
interface Cam { cx: number; cy: number; w: number }
const WIDE: Cam = { cx: ROOM_CENTER[0], cy: ROOM_CENTER[1], w: 540 };
const CLOSE_W = 250;
/** Gros plan : lui à gauche du cadre, la place à droite pour les textes. */
const close = (i: number): Cam => { const [x, y] = focusOf(i); return { cx: x + 0.2 * CLOSE_W, cy: y + 2, w: CLOSE_W }; };
const mix = (a: Cam, b: Cam, t: number): Cam => ({ cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t, w: a.w + (b.w - a.w) * t });

const MOVE = 22;
function camera(frame: number, turns: Turn[], seat: (agent: string) => number, last: number): Cam {
  if (!turns.length) return WIDE;
  if (frame < turns[0]!.from) return { ...WIDE, w: interpolate(frame, [0, turns[0]!.from], [600, WIDE.w], clamp) };
  if (frame >= last + 4) return mix(close(seat(turns.at(-1)!.agent)), WIDE, interpolate(frame, [last + 4, last + 34], [0, 1], { ...clamp, easing: ease }));
  let k = 0;
  for (let i = 0; i < turns.length; i++) if (turns[i]!.from <= frame) k = i;
  const t = turns[k]!;
  const prevCam = k === 0 ? WIDE : close(seat(turns[k - 1]!.agent));
  const here = close(seat(t.agent));
  // pendant sa prise de parole, la caméra s'approche lentement
  const push = interpolate(frame, [t.from, Math.max(t.from + 1, t.to)], [0, 1], clamp);
  const target = { ...here, w: here.w * (1 - 0.06 * push) };
  const m = interpolate(frame - t.from, [0, MOVE], [0, 1], { ...clamp, easing: ease });
  if (m >= 1 || (k > 0 && turns[k - 1]!.agent === t.agent)) return target;
  const cam = mix(prevCam, target, m);
  // un léger recul au milieu du trajet, pour qu'on comprenne où on va
  return { ...cam, w: cam.w * (1 + 0.35 * Math.sin(Math.PI * m) * (k === 0 ? 0 : 1)) };
}

export function Podcast(p: PodcastProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const total = p.totalFrames;
  const env = p.envelope[frame] ?? 0;
  const seatIdx = new Map(p.cast.map((c, i) => [c.agent, i]));
  const seat = (a: string) => seatIdx.get(a) ?? 0;
  const first = p.turns[0]?.from ?? 60;
  const last = p.turns.at(-1)?.to ?? total;
  let k = -1;
  for (let i = 0; i < p.turns.length; i++) if (p.turns[i]!.from <= frame) k = i;
  const turn = k >= 0 && frame < last + 4 ? p.turns[k]! : null;
  const speaker = turn ? p.cast[seat(turn.agent)] : undefined;
  const line = turn ? ([...turn.lines].reverse().find((l) => l.from <= frame) ?? turn.lines[0]) : undefined;
  const talking = !!turn && frame < turn.to && !!line && frame < line.to + 2;
  const cam = camera(frame, p.turns, seat, last);
  const poses: Pose[] = p.cast.map((c) => {
    const on = turn?.agent === c.agent;
    const lit = on ? spring({ frame: frame - turn!.from, fps, config: { damping: 18 } }) : 0;
    const dim = turn && !on && frame < last + 4 ? interpolate(frame - turn.from, [MOVE - 10, MOVE], [0, 1], clamp) : 0;
    return { talking: on && talking, env: on && talking ? env : 0, lit, dim };
  });
  // le texte de droite entre après l'arrivée de la caméra et sort juste avant le changement d'orateur
  const panelIn = turn ? interpolate(frame - turn.from, [MOVE - 6, MOVE + 6], [0, 1], clamp) * interpolate(frame, [turn.to + 6, turn.to + 14], [1, 0], clamp) : 0;
  const titleFrom = turn ? turn.from + MOVE - 4 : 0;
  const intro = interpolate(frame, [0, 8, first - 10, first + 2], [0, 1, 1, 0], clamp);
  const outro = interpolate(frame, [last + 18, last + 34], [0, 1], clamp);
  const live = Math.floor(frame / (fps * 0.8)) % 2 === 0;

  return (
    <AbsoluteFill style={{ background: 'linear-gradient(180deg, #0f1b33 0%, #0b1220 100%)', fontFamily: FONT, overflow: 'hidden' }}>
      <Audio src={staticFile(p.audio)} />
      <Scene cast={p.cast} poses={poses} frame={frame} cam={cam} />

      {/* lisibilité : un voile à droite (les textes) et en bas (les sous-titres) */}
      <AbsoluteFill style={{ background: 'linear-gradient(90deg, rgba(5,8,15,0) 38%, rgba(5,8,15,0.72) 62%, rgba(5,8,15,0.82) 100%)', opacity: panelIn }} />
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(5,8,15,0.55) 0%, rgba(5,8,15,0) 14%, rgba(5,8,15,0) 72%, rgba(5,8,15,0.85) 100%)' }} />

      {/* l'en-tête */}
      <div style={{ position: 'absolute', top: 24, left: 36, right: 36, display: 'flex', alignItems: 'center', gap: 14 }}>
        <span style={{ color: '#0b1220', background: HUD, fontWeight: 800, fontSize: 15, letterSpacing: 2, padding: '5px 10px', borderRadius: 6 }}>LE DAILY DU QG</span>
        <span style={{ color: '#e2e8f0', fontSize: 19, fontWeight: 600, textShadow: '0 2px 6px rgba(0,0,0,0.6)' }}>{p.dateLabel}</span>
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, color: '#fecaca', fontSize: 14, fontWeight: 700, letterSpacing: 2, textShadow: '0 2px 6px rgba(0,0,0,0.6)' }}>
          <span style={{ width: 10, height: 10, borderRadius: 5, background: '#ef4444', opacity: live ? 1 : 0.35, boxShadow: '0 0 10px #ef4444' }} />SALLE DE RÉUNION · EN DIRECT
        </span>
      </div>

      {/* celui qui parle : son nom */}
      {turn && speaker && panelIn > 0 && <LowerThird m={speaker} from={turn.from + MOVE - 8} frame={frame} fps={fps} />}

      {/* à droite : le titre, puis ses infos importantes, ou la rubrique (météo, tâches, anniversaires) */}
      {turn && speaker && panelIn > 0 && (
        <div style={{ position: 'absolute', left: 700, right: 44, top: 92, display: 'flex', flexDirection: 'column', gap: 14, opacity: panelIn, transform: `translateY(${(1 - panelIn) * 14}px)` }}>
          <div style={{ alignSelf: 'flex-start', color: speaker.color, fontSize: 14, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase', borderBottom: `2px solid ${speaker.color}`, paddingBottom: 3 }}>
            {turn.rubrique === 'meteo' ? 'La météo' : turn.rubrique === 'taches' ? 'Ta journée' : turn.rubrique === 'anniversaires' ? 'Les anniversaires' : turn.rubrique === 'dossier' ? 'Le dossier du jour' : speaker.role}
          </div>
          {turn.title && <AnimatedTitle key={`t${k}`} text={turn.title} from={titleFrom} frame={frame} fps={fps} size={turn.title.length > 40 ? 36 : 44} />}
          {turn.rubrique && <RubriqueView kind={turn.rubrique} jour={p.jour} {...(p.dossier ? { dossier: p.dossier } : {})} from={titleFrom} frame={frame} fps={fps} />}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {turn.cards.slice(0, turn.rubrique ? 2 : 4).map((c, i) => <InfoCard key={i} card={{ ...c, from: Math.max(c.from, titleFrom + 6) }} frame={frame} fps={fps} color={speaker.color} />)}
          </div>
        </div>
      )}

      {/* les sous-titres */}
      {speaker && line && talking && (
        <div style={{ position: 'absolute', left: 90, right: 90, bottom: 34 }}>
          <Karaoke line={line} frame={frame} color={speaker.color} />
        </div>
      )}

      {/* la progression : une couleur par orateur */}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, background: 'rgba(148,163,184,0.14)' }}>
        {p.turns.map((t, i) => (
          <div key={i} style={{ position: 'absolute', left: `${(t.from / total) * 100}%`, width: `${((t.to - t.from) / total) * 100}%`, top: 0, bottom: 0, background: p.cast[seat(t.agent)]?.color ?? HUD, opacity: frame >= t.from ? 0.95 : 0.3 }} />
        ))}
        <div style={{ position: 'absolute', left: `${(frame / total) * 100}%`, top: -4, width: 3, height: 14, background: '#fff', borderRadius: 2 }} />
      </div>

      {/* le générique : plan large, le titre mot par mot */}
      {intro > 0 && (
        <AbsoluteFill style={{ background: `rgba(5,8,15,${0.55 * intro})`, alignItems: 'center', justifyContent: 'center', opacity: intro }}>
          <div style={{ color: HUD, fontSize: 22, fontWeight: 800, letterSpacing: 6, marginBottom: 10 }}>LE DAILY DU QG</div>
          <AnimatedTitle text={p.dateLabel} from={6} frame={frame} fps={fps} size={66} />
          <div style={{ color: '#e2e8f0', fontSize: 24, marginTop: 18, maxWidth: 980, textAlign: 'center', lineHeight: 1.35, opacity: interpolate(frame, [20, 34], [0, 1], clamp), textShadow: '0 2px 8px rgba(0,0,0,0.7)' }}>{p.title}</div>
        </AbsoluteFill>
      )}
      {outro > 0 && (
        <AbsoluteFill style={{ background: `rgba(5,8,15,${0.6 * outro})`, alignItems: 'center', justifyContent: 'center', opacity: outro }}>
          <AnimatedTitle text="À demain !" from={last + 20} frame={frame} fps={fps} size={64} />
          <div style={{ color: HUD, fontSize: 20, fontWeight: 700, letterSpacing: 4, marginTop: 14 }}>NEWS · LA GAZETTE DU QG</div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}
