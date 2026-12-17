// Routes de l'API : l'équipe (agents, outils, sondes) et le nom de chaque agent.
import { z } from 'zod';
import { route, fields, notFound } from './http.ts';
import { overrides, saveOverride } from './db.ts';
import { probes, probeAll } from './probes.ts';
import { AGENTS, LLMS, TOOLS } from '../shared/team.ts';
import { withOverrides } from '../shared/org.ts';
import type { Team } from '../shared/types.ts';

export const team = (): Team => ({ agents: withOverrides(AGENTS, overrides()), tools: TOOLS, llms: LLMS, probes: probes() });

route('GET', '/api/team', () => team());

route('POST', '/api/probes', async () => { await probeAll(); return team(); });

const nameFields = {
  name: z.string().max(40, 'Nom trop long (40 caractères au plus)').nullable(),
  phrase: z.string().max(200, 'Phrase trop longue (200 caractères au plus)').nullable(),
};

route('PUT', '/api/agents/:id', ({ params, body }) => {
  if (!AGENTS.some((a) => a.id === params.id)) throw notFound();
  saveOverride(params.id, fields(nameFields, body, true));
  return team().agents.find((a) => a.id === params.id);
});
