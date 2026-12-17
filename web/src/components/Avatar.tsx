// Pastille d'un agent : ses initiales, dans sa couleur d'équipe.
import { cx } from 'vibe-design';
import { initials } from '@shared/org';
import type { Agent } from '@shared/types';

export function Avatar({ agent, size = 40 }: { agent: Pick<Agent, 'name' | 'color'>; size?: number }) {
  return (
    <span
      className={cx('inline-grid shrink-0 place-items-center rounded-full border-[1.5px] font-semibold')}
      style={{
        width: size, height: size, fontSize: size * 0.36, color: agent.color, borderColor: agent.color,
        background: `color-mix(in srgb, ${agent.color} 12%, transparent)`, boxShadow: `0 0 12px color-mix(in srgb, ${agent.color} 30%, transparent)`,
        fontFamily: 'var(--font-mono)',
      }}
      aria-hidden
    >
      {initials(agent.name)}
    </span>
  );
}
