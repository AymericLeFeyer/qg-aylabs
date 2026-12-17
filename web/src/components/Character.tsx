// Personnage d'un agent en pastille (organigramme, fiches, listes) : le dessin + son icône de métier.
import { useId } from 'react';
import { cx } from 'vibe-design';
import { iconOf } from '@/lib/icons';
import { CharacterArt, type Mood } from './CharacterArt';
import type { Look } from '@shared/types';

export type { Mood };

export function Character({ id, color, name, look, mood = 'idle', size = 64, className, badge = size >= 34 }: {
  id: string; color: string; name: string; look?: Look; mood?: Mood; size?: number; className?: string; badge?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const Icon = iconOf(id);
  const asleep = mood === 'sleep';
  return (
    <span className={cx('relative inline-block shrink-0', className)} style={{ width: size, height: size * 1.1 }} role="img" aria-label={`${name}${asleep ? ' (endormi)' : ''}`}>
      <svg viewBox="0 0 100 110" width={size} height={size * 1.1} className="overflow-visible">
        <CharacterArt color={color} look={look} mood={mood} uid={uid} />
      </svg>
      {badge && (
        <span className="chr-badge absolute grid place-items-center rounded-full border-2 bg-panel" aria-hidden
          style={{ right: -size * 0.06, top: size * 0.12, width: size * 0.36, height: size * 0.36, borderColor: color, color }}>
          <Icon size={Math.round(size * 0.2)} strokeWidth={2.4} />
        </span>
      )}
      {asleep && badge && (
        <span className="pointer-events-none absolute font-bold text-muted" aria-hidden style={{ left: size * 0.62, top: -size * 0.12, fontSize: size * 0.18 }}>
          <span className="chr-z chr-z1">z</span><span className="chr-z chr-z2">z</span><span className="chr-z chr-z3">Z</span>
        </span>
      )}
    </span>
  );
}
