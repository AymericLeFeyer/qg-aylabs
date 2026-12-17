// Pastille d'état d'un agent (autonome, en session, à brancher, à outiller).
import { STATE_HELP, STATE_LABEL, type State } from '@shared/types';

export const STATE_COLOR: Record<State, string> = {
  autonome: 'var(--st-autonome)', appli: 'var(--st-appli)', session: 'var(--st-session)', demande: 'var(--st-demande)', 'a-brancher': 'var(--st-brancher)', 'a-outiller': 'var(--st-outiller)',
};

export function StateChip({ state }: { state: State }) {
  const c = STATE_COLOR[state];
  return (
    <span title={STATE_HELP[state]} className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap"
      style={{ color: c, borderColor: `color-mix(in srgb, ${c} 45%, transparent)`, background: `color-mix(in srgb, ${c} 10%, transparent)` }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />
      {STATE_LABEL[state]}
    </span>
  );
}
