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
export function commandScript(opts: { cwd: string; claude: string; promptFile: string; mcpFile?: string; settingsFile?: string; title: string }): string {
  const mcp = opts.mcpFile ? ` --mcp-config ${q(opts.mcpFile)}` : '';
  // garde-fous : réglages en plus (hook qui bloque), et chaque commande demande l'accord d'Aymeric
  const guard = opts.settingsFile ? ` --settings ${q(opts.settingsFile)} --permission-mode default` : '';
  // --remote-control : la session se reprend aussi depuis l'appli Claude du téléphone (onglet Code)
  return [
    '#!/bin/zsh',
    `printf '\\e]0;%s\\a' ${q(opts.title)}`,
    `cd ${q(opts.cwd)} || exit 1`,
    `PROMPT="$(cat ${q(opts.promptFile)})"`,
    `rm -f ${q(opts.promptFile)}`,
    `exec ${q(opts.claude)} -n ${q(opts.title)} --remote-control=${q(opts.title)}${mcp}${guard} "$PROMPT"`,
    '',
  ].join('\n');
}

/** Les réglages d'une session sous garde-fou : le hook qui bloque le destructif, et des refus en double sécurité. */
export function guardSettings(hook: string): string {
  return JSON.stringify({
    hooks: { PreToolUse: [{ matcher: 'Bash|Write|Edit|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: `python3 ${q(hook)}` }] }] },
    permissions: {
      defaultMode: 'default',
      deny: ['Bash(docker:*)', 'Bash(ssh:*)', 'Bash(scp:*)', 'Bash(sudo:*)', 'Bash(git push:*)', 'Bash(rm -rf:*)', 'Bash(~/.claude/bin/dockhand down:*)', 'Bash(~/.claude/bin/dockhand stop:*)'],
    },
  }, null, 2);
}
