// Les textes animés : le titre de la prise de parole (mot par mot), les infos importantes écrites à l'écran quand il en
// parle (un chiffre qui défile, sa légende), le bandeau du nom, les sous-titres karaoké.
import { interpolate, spring } from 'remotion';
import type { Card, CastMember, Line } from './types';

export const FONT = 'Inter, "SF Pro Display", system-ui, -apple-system, sans-serif';
export const HUD = '#5fd4ff';
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

/** Le titre, mot par mot : chaque mot monte et apparaît, un peu après le précédent. */
export function AnimatedTitle({ text, from, frame, fps, size = 46, color = '#fff' }: { text: string; from: number; frame: number; fps: number; size?: number; color?: string }) {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: `0 ${size * 0.28}px`, fontFamily: FONT, fontSize: size, fontWeight: 800, lineHeight: 1.08, color, letterSpacing: -0.5 }}>
      {words.map((w, i) => {
        const s = spring({ frame: frame - from - i * 3, fps, config: { damping: 14, mass: 0.5 } });
        return (
          <span key={i} style={{ display: 'inline-block', overflow: 'hidden', paddingBottom: 4 }}>
            <span style={{ display: 'inline-block', transform: `translateY(${(1 - s) * 105}%) rotate(${(1 - s) * 6}deg)`, opacity: s }}>{w}</span>
          </span>
        );
      })}
    </div>
  );
}

/** Un chiffre qui défile jusqu'à sa valeur (« 17 », « 55 % », « 1 367 pas ») ; un texte sans chiffre apparaît tel quel. */
export function countUp(big: string, p: number): string {
  const m = /^(\D*?)(\d+(?:[\s  ]\d{3})*(?:[.,]\d+)?)(.*)$/.exec(big);
  if (!m) return big;
  const raw = m[2]!.replace(/[\s  ]/g, '').replace(',', '.');
  const target = Number(raw);
  if (!Number.isFinite(target)) return big;
  const dec = raw.includes('.') ? raw.split('.')[1]!.length : 0;
  const v = target * p;
  const txt = dec ? v.toFixed(dec).replace('.', ',') : Math.round(v).toLocaleString('fr-FR');
  return `${m[1]}${txt}${m[3]}`;
}

const TONES = { alert: '#f87171', ok: '#4ade80', info: HUD } as const;

/** Une info importante : elle surgit quand il en parle et reste à l'écran jusqu'à la fin de sa prise de parole. */
export function InfoCard({ card, frame, fps, color }: { card: Card; frame: number; fps: number; color: string }) {
  const s = spring({ frame: frame - card.from, fps, config: { damping: 13, mass: 0.6 } });
  if (s <= 0.001) return null;
  const count = interpolate(frame - card.from, [2, 22], [0, 1], { ...clamp, easing: (t) => 1 - (1 - t) ** 3 });
  const tone = card.tone ? TONES[card.tone] : color;
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 16, padding: '12px 18px', borderRadius: 14, fontFamily: FONT,
      background: 'rgba(8,13,25,0.82)', border: `1px solid ${tone}55`, boxShadow: `0 10px 30px rgba(0,0,0,0.4), inset 4px 0 0 ${tone}`,
      transform: `translateX(${(1 - s) * 60}px) scale(${0.85 + 0.15 * s})`, opacity: Math.min(1, s * 1.4), transformOrigin: 'left center',
    }}>
      <div style={{ color: tone, fontSize: card.big.length > 9 ? 26 : 38, fontWeight: 900, minWidth: 70, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{countUp(card.big, count)}</div>
      <div style={{ color: '#e2e8f0', fontSize: 19, fontWeight: 600, lineHeight: 1.25 }}>{card.label}</div>
    </div>
  );
}

/** Le bandeau du nom, sous celui qui parle. */
export function LowerThird({ m, from, frame, fps }: { m: CastMember; from: number; frame: number; fps: number }) {
  const s = spring({ frame: frame - from - 4, fps, config: { damping: 16 } });
  return (
    <div style={{ position: 'absolute', left: 56, top: 470, display: 'flex', alignItems: 'stretch', fontFamily: FONT, transform: `translateX(${(1 - s) * -380}px)`, opacity: s }}>
      <div style={{ width: 8, background: m.color, borderRadius: '6px 0 0 6px' }} />
      <div style={{ background: 'rgba(8,13,25,0.88)', padding: '8px 18px 9px', borderRadius: '0 10px 10px 0' }}>
        <div style={{ color: '#fff', fontSize: 30, fontWeight: 800, lineHeight: 1.1 }}>{m.name}</div>
        <div style={{ color: m.color, fontSize: 15, fontWeight: 700, letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 2 }}>{m.role}</div>
      </div>
    </div>
  );
}

/** Les sous-titres karaoké : la phrase entière, le mot dit s'allume, ceux à venir restent pâles. */
export function Karaoke({ line, frame, color }: { line: Line; frame: number; color: string }) {
  const words = line.text.split(/\s+/).filter(Boolean);
  const total = words.reduce((s, w) => s + w.length + 1, 0);
  const dur = Math.max(1, line.to - line.from);
  let acc = 0;
  const appear = interpolate(frame - line.from, [0, 5], [0, 1], clamp);
  const size = line.text.length > 150 ? 23 : line.text.length > 95 ? 26 : 29;
  return (
    <div style={{ fontFamily: FONT, fontSize: size, fontWeight: 600, lineHeight: 1.32, textAlign: 'center', opacity: appear, transform: `translateY(${(1 - appear) * 8}px)` }}>
      {words.map((w, i) => {
        const start = line.from + (acc / total) * dur;
        acc += w.length + 1;
        const said = frame >= start;
        const now = said && frame < line.from + (acc / total) * dur;
        return <span key={i} style={{ color: now ? color : said ? '#f8fafc' : 'rgba(248,250,252,0.38)', textShadow: '0 2px 8px rgba(0,0,0,0.8)' }}>{w}{i < words.length - 1 ? ' ' : ''}</span>;
      })}
    </div>
  );
}
