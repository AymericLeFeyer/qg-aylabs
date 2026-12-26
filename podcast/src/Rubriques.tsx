// Le point du jour, écrit à l'écran pendant qu'on en parle : la météo (icône animée, températures qui défilent), les
// tâches et rendez-vous du jour (qui arrivent une à une), les anniversaires (avec des confettis), et en clôture le
// dossier du jour de News (une une de journal qui se déplie, ses chiffres qui défilent).
import { interpolate, spring } from 'remotion';
import type { Dossier, Jour, Meteo } from './types';
import { FONT, countUp } from './Texts';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const panel = { background: 'rgba(8,13,25,0.84)', borderRadius: 16, border: '1px solid rgba(148,163,184,0.22)', boxShadow: '0 12px 34px rgba(0,0,0,0.45)', fontFamily: FONT } as const;

/** Le genre de temps, d'après l'état Home Assistant (sunny, partlycloudy, rainy…) ou un mot français. */
export function kindOf(condition: string): 'sun' | 'night' | 'partly' | 'cloud' | 'rain' | 'snow' | 'storm' | 'fog' | 'wind' {
  const c = condition.toLowerCase();
  if (/lightning|orage/.test(c)) return 'storm';
  if (/snow|neige/.test(c)) return 'snow';
  if (/rain|pouring|pluie|averse|bruine/.test(c)) return 'rain';
  if (/fog|brouillard|brume/.test(c)) return 'fog';
  if (/partly|éclaircie|eclaircie|mitigé|peu nuageux/.test(c)) return 'partly';
  if (/cloud|nuage|couvert/.test(c)) return 'cloud';
  if (/wind|vent/.test(c)) return 'wind';
  if (/night|nuit/.test(c)) return 'night';
  return 'sun';
}

function WeatherIcon({ kind, frame }: { kind: ReturnType<typeof kindOf>; frame: number }) {
  const sun = (cx: number, cy: number, r: number) => (
    <g>
      <g transform={`rotate(${frame * 0.8} ${cx} ${cy})`}>
        {Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; return <line key={i} x1={cx + Math.cos(a) * (r + 6)} y1={cy + Math.sin(a) * (r + 6)} x2={cx + Math.cos(a) * (r + 15)} y2={cy + Math.sin(a) * (r + 15)} stroke="#fbbf24" strokeWidth="5" strokeLinecap="round" />; })}
      </g>
      <circle cx={cx} cy={cy} r={r} fill="#fcd34d" />
    </g>
  );
  const drift = Math.sin(frame / 20) * 4;
  const cloud = (dx: number, dy: number, fill = '#e2e8f0') => (
    <g transform={`translate(${dx + drift} ${dy})`} fill={fill}>
      <circle cx="40" cy="62" r="20" /><circle cx="62" cy="52" r="25" /><circle cx="84" cy="64" r="18" /><rect x="22" y="62" width="80" height="20" rx="10" />
    </g>
  );
  const drops = (color: string, snow = false) => Array.from({ length: 7 }, (_, i) => {
    const t = ((frame * (snow ? 1.2 : 3) + i * 23) % 60) / 60;
    const x = 34 + i * 10 + (snow ? Math.sin(frame / 10 + i) * 3 : -t * 6);
    const y = 86 + t * 34;
    return snow ? <circle key={i} cx={x} cy={y} r="3.5" fill={color} opacity={1 - t} /> : <line key={i} x1={x} y1={y} x2={x - 3} y2={y + 9} stroke={color} strokeWidth="3.5" strokeLinecap="round" opacity={1 - t * 0.6} />;
  });
  return (
    <svg viewBox="0 0 124 124" width="124" height="124">
      {kind === 'sun' && sun(62, 62, 26)}
      {kind === 'night' && <path d="M78 30 A34 34 0 1 0 96 84 A28 28 0 1 1 78 30 Z" fill="#fde68a" />}
      {kind === 'partly' && <>{sun(44, 44, 20)}{cloud(8, 14)}</>}
      {kind === 'cloud' && <>{cloud(-6, 0, '#94a3b8')}{cloud(8, 14)}</>}
      {kind === 'fog' && <>{cloud(0, 4, '#cbd5e1')}{[96, 106].map((y, i) => <line key={y} x1={24 + (i ? drift : -drift)} y1={y} x2={100 + (i ? drift : -drift)} y2={y} stroke="#cbd5e1" strokeWidth="5" strokeLinecap="round" />)}</>}
      {kind === 'wind' && [44, 62, 80].map((y, i) => <path key={y} d={`M${14 + drift * (i % 2 ? 1 : -1)} ${y} H90 a10 10 0 1 0 -10 -10`} stroke="#cbd5e1" strokeWidth="5" fill="none" strokeLinecap="round" />)}
      {(kind === 'rain' || kind === 'storm') && <>{drops('#60a5fa')}{cloud(0, -8, '#94a3b8')}</>}
      {kind === 'storm' && <path d="M66 78 L54 100 H66 L58 120 L80 92 H68 L76 78 Z" fill="#facc15" opacity={(Math.floor(frame / 6) % 4) === 0 ? 0.35 : 1} />}
      {kind === 'snow' && <>{drops('#f8fafc', true)}{cloud(0, -8)}</>}
    </svg>
  );
}

function MeteoCard({ m, from, frame, fps }: { m: Meteo; from: number; frame: number; fps: number }) {
  const s = spring({ frame: frame - from - 6, fps, config: { damping: 14 } });
  const p = interpolate(frame - from - 10, [0, 24], [0, 1], { ...clamp, easing: (t) => 1 - (1 - t) ** 3 });
  const deg = (v?: number) => (v == null ? '' : countUp(`${Math.round(v)}°`, p));
  return (
    <div style={{ ...panel, padding: '18px 22px', display: 'flex', alignItems: 'center', gap: 18, transform: `scale(${0.8 + 0.2 * s})`, opacity: s, transformOrigin: 'left top' }}>
      <WeatherIcon kind={kindOf(m.condition)} frame={frame} />
      <div>
        {m.temp != null && <div style={{ color: '#fff', fontSize: 64, fontWeight: 900, lineHeight: 1 }}>{deg(m.temp)}</div>}
        <div style={{ color: '#cbd5e1', fontSize: 20, fontWeight: 600, marginTop: 6 }}>
          {m.min != null && <>min <b style={{ color: '#93c5fd' }}>{deg(m.min)}</b></>}{m.min != null && m.max != null && ' · '}{m.max != null && <>max <b style={{ color: '#fca5a5' }}>{deg(m.max)}</b></>}
        </div>
        {m.rain != null && <div style={{ color: '#93c5fd', fontSize: 18, fontWeight: 600, marginTop: 4 }}>pluie {countUp(`${Math.round(m.rain)} %`, p)}</div>}
        {m.summary && <div style={{ color: '#e2e8f0', fontSize: 17, marginTop: 6, maxWidth: 300, lineHeight: 1.3 }}>{m.summary}</div>}
      </div>
    </div>
  );
}

function TachesCard({ jour, from, frame, fps }: { jour: Jour; from: number; frame: number; fps: number }) {
  const rows = [...jour.agenda.map((a) => ({ kind: 'rdv' as const, text: a.title, tag: a.time })), ...jour.taches.map((t) => ({ kind: 'tache' as const, text: t.title, tag: t.time ?? '', overdue: t.overdue }))].slice(0, 7);
  return (
    <div style={{ ...panel, padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 440 }}>
      <div style={{ color: '#94a3b8', fontSize: 14, fontWeight: 800, letterSpacing: 2 }}>AUJOURD’HUI</div>
      {rows.length === 0 && <div style={{ color: '#e2e8f0', fontSize: 20 }}>Rien de prévu.</div>}
      {rows.map((r, i) => {
        const s = spring({ frame: frame - from - 10 - i * 7, fps, config: { damping: 15 } });
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, transform: `translateX(${(1 - s) * 50}px)`, opacity: s }}>
            {r.kind === 'rdv'
              ? <span style={{ fontSize: 14, fontWeight: 800, color: '#0b1220', background: '#a78bfa', borderRadius: 6, padding: '2px 7px', minWidth: 48, textAlign: 'center' }}>{r.tag}</span>
              : <span style={{ width: 20, height: 20, borderRadius: 5, border: `2.5px solid ${'overdue' in r && r.overdue ? '#f87171' : '#5fd4ff'}`, flexShrink: 0 }} />}
            <span style={{ color: '#f1f5f9', fontSize: 20, fontWeight: 600, lineHeight: 1.2 }}>{r.text}</span>
            {'overdue' in r && r.overdue && <span style={{ fontSize: 13, fontWeight: 800, color: '#f87171', border: '1px solid #f8717188', borderRadius: 6, padding: '1px 6px', whiteSpace: 'nowrap' }}>EN RETARD</span>}
            {r.kind === 'tache' && r.tag && <span style={{ color: '#94a3b8', fontSize: 15, marginLeft: 'auto' }}>{r.tag}</span>}
          </div>
        );
      })}
    </div>
  );
}

const CONFETTI = ['#f43f5e', '#facc15', '#38bdf8', '#a78bfa', '#4ade80', '#fb923c'];
function AnniversairesCard({ jour, from, frame, fps }: { jour: Jour; from: number; frame: number; fps: number }) {
  const t = (frame - from) / fps;
  return (
    <div style={{ ...panel, padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 10, minWidth: 420, position: 'relative', overflow: 'visible' }}>
      {/* les confettis, à l'arrivée */}
      {t > 0 && t < 3 && Array.from({ length: 36 }, (_, i) => {
        const a = (i / 36) * Math.PI * 2 + i, v = 160 + (i * 37) % 140;
        const x = 210 + Math.cos(a) * v * t, y = 20 + Math.sin(a) * v * t * 0.6 + 260 * t * t;
        return <div key={i} style={{ position: 'absolute', left: x, top: y, width: 9, height: 5, background: CONFETTI[i % CONFETTI.length], transform: `rotate(${frame * 9 + i * 40}deg)`, opacity: 1 - t / 3, borderRadius: 1 }} />;
      })}
      <div style={{ color: '#94a3b8', fontSize: 14, fontWeight: 800, letterSpacing: 2 }}>ANNIVERSAIRES</div>
      {jour.anniversaires.slice(0, 5).map((b, i) => {
        const s = spring({ frame: frame - from - 8 - i * 8, fps, config: { damping: 11, mass: 0.6 } });
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, transform: `scale(${0.6 + 0.4 * s})`, opacity: s, transformOrigin: 'left center' }}>
            <span style={{ fontSize: 30 }}>{b.when === 'aujourd’hui' ? '🎂' : '🎁'}</span>
            <span style={{ color: '#fff', fontSize: 24, fontWeight: 800 }}>{b.name}</span>
            {b.age != null && <span style={{ color: '#fde68a', fontSize: 18, fontWeight: 700 }}>{b.age} ans</span>}
            <span style={{ marginLeft: 'auto', fontSize: 15, fontWeight: 800, color: b.when === 'aujourd’hui' ? '#0b1220' : '#e2e8f0', background: b.when === 'aujourd’hui' ? '#facc15' : 'rgba(148,163,184,0.2)', borderRadius: 999, padding: '3px 10px', whiteSpace: 'nowrap' }}>{b.when}</span>
          </div>
        );
      })}
    </div>
  );
}

function DossierCard({ d, from, frame, fps }: { d: Dossier; from: number; frame: number; fps: number }) {
  const s = spring({ frame: frame - from - 4, fps, config: { damping: 16 } });
  const p = interpolate(frame - from - 14, [0, 30], [0, 1], { ...clamp, easing: (t) => 1 - (1 - t) ** 3 });
  return (
    <div style={{ ...panel, padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 10, minWidth: 440, maxWidth: 520,
      transform: `perspective(900px) rotateX(${(1 - s) * 70}deg)`, transformOrigin: 'center top', opacity: s }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 13, fontWeight: 900, letterSpacing: 2, color: '#0b1220', background: '#f5b14c', borderRadius: 6, padding: '3px 8px' }}>NEWS</span>
        <span style={{ color: '#fde68a', fontSize: 16, fontWeight: 700 }}>{d.label}</span>
      </div>
      <div style={{ color: '#fff', fontSize: 23, fontWeight: 800, lineHeight: 1.22, fontFamily: 'Georgia, "Times New Roman", serif' }}>{d.title}</div>
      {d.kpis.length > 0 && (
        <div style={{ display: 'flex', gap: 10, marginTop: 2 }}>
          {d.kpis.slice(0, 3).map((k, i) => {
            const t = spring({ frame: frame - from - 16 - i * 7, fps, config: { damping: 14 } });
            return (
              <div key={i} style={{ flex: 1, background: 'rgba(245,177,76,0.1)', border: '1px solid rgba(245,177,76,0.35)', borderRadius: 10, padding: '8px 10px', opacity: t, transform: `translateY(${(1 - t) * 18}px)` }}>
                <div style={{ color: '#f5b14c', fontSize: 24, fontWeight: 900, lineHeight: 1.05 }}>{countUp(k.value.slice(0, 14), p)}</div>
                <div style={{ color: '#cbd5e1', fontSize: 13, fontWeight: 600, marginTop: 3, lineHeight: 1.2 }}>{k.label.slice(0, 40)}</div>
              </div>
            );
          })}
        </div>
      )}
      <div style={{ color: '#94a3b8', fontSize: 14, fontWeight: 700, letterSpacing: 1 }}>À LIRE DANS NEWS</div>
    </div>
  );
}

export function RubriqueView({ kind, jour, dossier, from, frame, fps }: { kind: 'meteo' | 'taches' | 'anniversaires' | 'dossier'; jour: Jour; dossier?: Dossier; from: number; frame: number; fps: number }) {
  if (kind === 'dossier') return dossier ? <DossierCard d={dossier} from={from} frame={frame} fps={fps} /> : null;
  if (kind === 'meteo') return jour.meteo ? <MeteoCard m={jour.meteo} from={from} frame={frame} fps={fps} /> : null;
  if (kind === 'taches') return <TachesCard jour={jour} from={from} frame={frame} fps={fps} />;
  return jour.anniversaires.length ? <AnniversairesCard jour={jour} from={from} frame={frame} fps={fps} /> : null;
}
