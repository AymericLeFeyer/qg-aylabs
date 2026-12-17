// Ouvrir la session d'un agent : un script `.command` que Terminal exécute, qui se place dans le
// dossier de l'agent et lance Claude Code avec la demande. Claude reste en mode normal : il te
// demande avant d'agir. Le dossier vient toujours de l'annuaire (shared/team.ts), jamais du QG.
import os from 'node:os';
import path from 'node:path';
import type { AgentDef } from '../shared/types.ts';

export const expandHome = (p: string) => (p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p);
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** La première consigne de la session : qui il est, et la demande telle qu'Aymeric l'a écrite. */
export function firstMessage(agent: Pick<AgentDef, 'id'>, name: string, role: string, text: string): string {
  return `[QG AyLabs] Le Standardiste t’a transmis une demande d’Aymeric. Tu es ${name} (${role}, agent « ${agent.id} »).\n\n${text}`;
}

/** Le script shell qui ouvre la session (lancé par `open -a Terminal`). */
export function commandScript(opts: { cwd: string; claude: string; promptFile: string; mcpFile?: string; title: string }): string {
  const mcp = opts.mcpFile ? ` --mcp-config ${q(opts.mcpFile)}` : '';
  // --remote-control : la session se reprend aussi depuis l'appli Claude du téléphone (onglet Code)
  return [
    '#!/bin/zsh',
    `printf '\\e]0;%s\\a' ${q(opts.title)}`,
    `cd ${q(opts.cwd)} || exit 1`,
    `PROMPT="$(cat ${q(opts.promptFile)})"`,
    `rm -f ${q(opts.promptFile)}`,
    `exec ${q(opts.claude)} -n ${q(opts.title)} --remote-control=${q(opts.title)}${mcp} "$PROMPT"`,
    '',
  ].join('\n');
}
