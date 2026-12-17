// Zone de saisie, au clavier ou à la voix (la même dictée que le brainstorming de Creator Studio) :
// Espace pour parler, Espace pour envoyer, Échap pour annuler. Whisper (sur le Mac, via le moteur) transcrit
// les morceaux pendant qu'on parle ; à l'arrêt, le texte part avec la première action.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2, Mic, Square, X } from 'lucide-react';
import { cx } from 'vibe-design';
import { api } from '@/lib/api';
import { listMics, saveMic, savedMic, useVoiceRecorder, type Recording } from '@/lib/useVoiceRecorder';

const transcribe = (r: Recording) => api<{ text: string }>('/api/transcribe', 'POST', { audio: r.audio, mime: r.mime }).then((x) => x.text.trim());

export interface ComposerAction { id: string; label: string; busyLabel?: string; icon: ReactNode; primary?: boolean; title?: string }

export function Composer({ actions, onSubmit, busy, voiceReady, placeholder, rows = 3, compact = false }: {
  /** les boutons d'envoi ; la voix envoie avec le premier */
  actions: ComposerAction[];
  onSubmit: (text: string, action: string) => void;
  /** l'action en cours, s'il y en a une */
  busy: string | null;
  /** la dictée passe par le moteur du Mac : sans lui, pas de micro */
  voiceReady: boolean;
  placeholder: string;
  rows?: number;
  /** une seule ligne (micro, texte, bouton), sans aide ni choix du micro : pour le labo */
  compact?: boolean;
}) {
  const [text, setText] = useState('');
  const segments = useRef<Promise<string>[]>([]);
  const [segmentsDone, setSegmentsDone] = useState(0);
  const onSegment = useCallback((r: Recording) => {
    segments.current.push(transcribe(r).then((t) => { setSegmentsDone((n) => n + 1); return t; }));
  }, []);
  const voice = useVoiceRecorder(onSegment);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const first = actions[0]?.id;
  // le choix du micro : sur un Mac avec webcam et micro USB, celui du système n'est pas forcément le bon
  const [mics, setMics] = useState<{ id: string; label: string }[]>([]);
  const [micId, setMicId] = useState(savedMic);
  const refreshMics = useCallback(() => { void listMics().then(setMics).catch(() => setMics([])); }, []);
  useEffect(() => {
    refreshMics();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshMics);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refreshMics);
  }, [refreshMics]);
  // une fois le micro autorisé, les noms apparaissent
  useEffect(() => { if (voice.recording) refreshMics(); }, [voice.recording, refreshMics]);

  const toggleMic = useCallback(async () => {
    if (transcribing || busy || !first) return;
    if (!voice.recording) { segments.current = []; setSegmentsDone(0); setVoiceError(null); void voice.start(); return; }
    const rec = await voice.stop();
    const jobs = segments.current; segments.current = [];
    if (rec && rec.seconds >= 0.5) jobs.push(transcribe(rec));
    if (!jobs.length) return;
    setTranscribing(true);
    try {
      const results = await Promise.allSettled(jobs);
      const said = results.map((r) => (r.status === 'fulfilled' ? r.value : '')).filter(Boolean).join(' ');
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      const message = [text.trim(), said].filter(Boolean).join(' ');
      setText(message);
      const why = failed ? (failed.reason as Error).message : '';
      if (/rien capté/.test(why) && !said) setVoiceError(`Le micro n’a rien capté${voice.mic ? ` (enregistré avec « ${voice.mic} »)` : ''}. Choisis le bon micro à côté du bouton, puis réessaie.`);
      else if (failed) setVoiceError(`Un morceau n’a pas pu être transcrit (${why}). Le reste est dans la zone de texte.`);
      else if (!said) setVoiceError('Je n’ai rien entendu dans cet enregistrement.');
      else { onSubmit(message, first); setText(''); }
    } finally { setTranscribing(false); setSegmentsDone(0); }
  }, [voice, transcribing, busy, first, text, onSubmit]);

  const cancelVoice = useCallback(() => { segments.current = []; setSegmentsDone(0); voice.cancel(); }, [voice]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest('textarea, input, select');
      if (e.code === 'Space' && !typing && voiceReady && voice.supported) { e.preventDefault(); if (!e.repeat) void toggleMic(); }
      else if (e.key === 'Escape' && voice.recording) { e.preventDefault(); cancelVoice(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleMic, cancelVoice, voice, voiceReady]);

  // la demande part : la zone se vide (le texte reste dans la réponse et l'historique)
  const send = (action: string) => { if (text.trim().length >= 2 && !busy) { onSubmit(text.trim(), action); setText(''); } };
  const locked = !!busy || voice.recording || transcribing;

  if (compact) {
    return (
      <div>
        <div className="flex items-center gap-2">
          {voice.supported && (
            <button type="button" onClick={() => void toggleMic()} disabled={!voiceReady || transcribing || !!busy}
              aria-label={voice.recording ? 'Arrêter et envoyer' : 'Parler'} title={voice.recording ? 'Arrêter et envoyer (Espace)' : 'Parler (Espace)'}
              className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all disabled:opacity-40',
                voice.recording ? 'bg-bad text-white shadow-[0_0_0_5px_rgba(239,68,68,0.18)]' : 'bg-hud/15 text-hud hover:bg-hud/25')}>
              {voice.recording ? <Square size={14} fill="currentColor" /> : <Mic size={17} />}
            </button>
          )}
          {voice.recording || transcribing ? (
            <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-hud/40 bg-panel-2 px-3 text-sm">
              {transcribing ? <><Loader2 size={14} className="animate-spin text-hud" /><span className="text-muted">Whisper transcrit…</span></> : (
                <>
                  <span className="num text-xs">{Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, '0')}</span>
                  <span className="flex h-5 flex-1 items-center gap-[3px]" aria-hidden>
                    {Array.from({ length: 20 }, (_, i) => (
                      <span key={i} className="w-1 rounded-full bg-hud transition-[height] duration-75"
                        style={{ height: `${Math.max(12, Math.min(100, voice.level * 140 * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7 + voice.seconds)))))}%` }} />
                    ))}
                  </span>
                  <button type="button" className="text-muted hover:text-text" onClick={cancelVoice} title="Annuler (Échap)" aria-label="Annuler"><X size={14} /></button>
                </>
              )}
            </div>
          ) : (
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={4000}
              onKeyDown={(e) => { if (e.key === 'Enter' && first) { e.preventDefault(); send(first); } }}
              placeholder={placeholder}
              className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-panel-2 px-3 text-sm text-text outline-none focus:border-hud/60" />
          )}
          {actions.map((a) => (
            <button key={a.id} type="button" className={cx('btn h-10 shrink-0', a.primary && 'btn-primary')} title={a.title}
              disabled={locked || text.trim().length < 2} onClick={() => send(a.id)}>
              {busy === a.id ? <Loader2 size={14} className="animate-spin" /> : a.icon} {a.label}
            </button>
          ))}
        </div>
        {(voiceError || voice.error) && <p className="mt-1.5 text-xs text-bad">{voiceError ?? voice.error}</p>}
      </div>
    );
  }

  return (
    <div>
      {voice.recording || transcribing ? (
        <div className="flex min-h-[4.6rem] items-center gap-3 rounded-lg border border-hud/40 bg-panel-2 px-3 py-2 text-sm">
          {transcribing ? (
            <><Loader2 size={16} className="animate-spin text-hud" /><span className="text-muted">Whisper transcrit…</span></>
          ) : (
            <>
              <span className="num">{Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, '0')}</span>
              {/* le niveau du micro : on voit que ça capte */}
              <span className="flex h-6 flex-1 items-center gap-[3px]" aria-hidden>
                {Array.from({ length: 28 }, (_, i) => (
                  <span key={i} className="w-1 rounded-full bg-hud transition-[height] duration-75"
                    style={{ height: `${Math.max(12, Math.min(100, voice.level * 140 * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7 + voice.seconds)))))}%` }} />
                ))}
              </span>
              <span className="text-muted">J’écoute{voice.mic && <span className="ml-1.5 text-xs text-faint">· {voice.mic}</span>}{segmentsDone > 0 && <span className="ml-1.5 text-xs text-faint">· {segmentsDone} morceau{segmentsDone > 1 ? 'x' : ''} déjà transcrit{segmentsDone > 1 ? 's' : ''}</span>}</span>
            </>
          )}
        </div>
      ) : (
        <textarea
          value={text} onChange={(e) => setText(e.target.value)} rows={rows} maxLength={4000}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && first) send(first); }}
          placeholder={placeholder}
          className="w-full resize-y rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-text outline-none focus:border-hud/60"
        />
      )}
      {(voiceError || voice.error) && <p className="mt-2 text-xs text-bad">{voiceError ?? voice.error}</p>}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          {voice.supported && (
            <button type="button" onClick={() => void toggleMic()} disabled={!voiceReady || transcribing || !!busy}
              aria-label={voice.recording ? 'Arrêter et envoyer' : 'Parler'}
              title={voiceReady ? (voice.recording ? 'Arrêter et envoyer (Espace)' : 'Parler (Espace)') : 'La dictée passe par le moteur du Mac'}
              className={cx('relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-all disabled:opacity-40',
                voice.recording ? 'bg-bad text-white shadow-[0_0_0_6px_rgba(239,68,68,0.18)]' : 'bg-hud/15 text-hud hover:bg-hud/25')}>
              {voice.recording ? <Square size={16} fill="currentColor" /> : <Mic size={18} />}
            </button>
          )}
          {voice.recording && <button type="button" className="btn !px-2" onClick={cancelVoice} title="Annuler (Échap)"><X size={14} /></button>}
          {voice.supported && !voice.recording && voiceReady && mics.length === 0 && (
            <button type="button" className="text-xs text-muted underline decoration-dotted hover:text-text"
              title="Le navigateur ne montre les micros qu’une fois l’accès autorisé"
              onClick={() => { void navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((x) => x.stop()); refreshMics(); }).catch(() => {}); }}>
              Choisir le micro
            </button>
          )}
          {voice.supported && !voice.recording && mics.length > 1 && (
            <select aria-label="Micro" title="Le micro qui enregistre" value={micId}
              onChange={(e) => { saveMic(e.target.value); setMicId(e.target.value); }}
              className="max-w-[11rem] truncate rounded-md border border-line bg-panel-2 px-1.5 py-1 text-xs text-muted">
              <option value="">Micro du système</option>
              {mics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          )}
          <span className="text-xs text-faint">
            {voice.recording ? 'Espace pour envoyer · Échap pour annuler' : voice.supported ? 'Espace pour parler · ⌘ + Entrée pour envoyer' : '⌘ + Entrée pour envoyer'}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {actions.map((a) => (
            <button key={a.id} type="button" className={cx('btn', a.primary && 'btn-primary')} title={a.title}
              disabled={locked || text.trim().length < 2} onClick={() => send(a.id)}>
              {busy === a.id ? <Loader2 size={14} className="animate-spin" /> : a.icon} {busy === a.id ? (a.busyLabel ?? a.label) : a.label}
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}
