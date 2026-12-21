// Pastille d'un LLM : sa couleur, nuage (Claude) ou puce (local, « Local · … »), son nom court.
import { Link } from 'react-router';
import { Cloud, Cpu } from 'lucide-react';
import type { Llm } from '@shared/types';

export function LlmChip({ llm, full, link }: { llm: Llm; full?: boolean; link?: boolean }) {
  const Icon = llm.where === 'cloud' ? Cloud : Cpu;
  const chip = (
    <span title={`${llm.name} · ${llm.runs}`} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap"
      style={{ color: llm.color, borderColor: `color-mix(in srgb, ${llm.color} 45%, transparent)`, background: `color-mix(in srgb, ${llm.color} 10%, transparent)` }}>
      <Icon size={11} /> {full ? llm.name : llm.where === 'local' ? `Local · ${llm.short}` : llm.short}
    </span>
  );
  return link ? <Link to="/llm" onClick={(e) => e.stopPropagation()}>{chip}</Link> : chip;
}

export const llmOf = (llms: Llm[], id: string): Llm => llms.find((l) => l.id === id) ?? llms[0]!;
