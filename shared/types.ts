// Types partagés par le serveur et l'interface : outils, agents, état calculé.

/** Où vit un outil. */
export type Where = 'homelab' | 'mac' | 'nas' | 'cloud' | 'ailleurs';
/** Hôte sondé pour savoir si l'outil répond (adresse lue dans la configuration du serveur). */
export type ProbeHost = 'homelab' | 'mac' | 'nas';

export interface Tool {
  id: string;
  name: string;
  /** ce que c'est, en une ligne */
  what: string;
  where: Where;
  /** sondage TCP : l'outil est « en ligne » si le port répond */
  probe?: { host: ProbeHost; port: number };
  /** adresse publique (Pangolin) */
  url?: string;
  /** dossier du dépôt dans ~/Git */
  repo?: string;
  /** un agent peut-il déjà s'y brancher par MCP ? */
  mcp: 'oui' | 'prevu' | 'non';
}

export type Access = 'lecture' | 'ecriture';
/** Comment l'agent atteint l'outil ; `a-faire` = il manque le branchement (MCP ou API à écrire). */
export type Via = 'mcp' | 'api' | 'fichiers' | 'scripts' | 'a-faire';

export interface Grant { tool: string; access: Access; via: Via; note?: string }

export type Kind = 'entree' | 'standard' | 'chef' | 'agent';
export type ModelKind = 'claude' | 'ollama';

export interface AgentDef {
  /** identifiant technique fixe : droits, mémoire, historique et coûts s'y rattachent, jamais au nom */
  id: string;
  /** nom par défaut, remplacé par celui que choisit Aymeric */
  name: string;
  role: string;
  mission: string;
  kind: Kind;
  /** agent au-dessus dans l'organigramme */
  chef?: string;
  color: string;
  model: ModelKind;
  /** sort-il sur internet pour son travail ? */
  internet: boolean;
  grants: Grant[];
  /** mémoire de projet (dossier ~/.claude/projects/…) ; la mémoire globale est commune à tous */
  memory?: string;
  schedules?: { label: string; when: string }[];
  with?: string[];
  /** ce qui tourne déjà aujourd'hui pour ce rôle */
  today?: string;
  /** déjà autonome (tourne seul) ou déjà au travail en session Claude Code avec Aymeric */
  running?: 'autonome' | 'session';
}

/**
 * État d'un agent :
 * - autonome : il tourne déjà seul (tâche planifiée, agent intégré à une app) ;
 * - session : il existe, mais travaille avec Aymeric dans une session Claude Code ;
 * - a-brancher : ses outils sont prêts, il reste à le lancer depuis Ayquipe (étape 2) ;
 * - a-outiller : il lui manque au moins un branchement (MCP ou API).
 */
export type State = 'autonome' | 'session' | 'a-brancher' | 'a-outiller';

export const STATE_LABEL: Record<State, string> = {
  autonome: 'Autonome',
  session: 'En session',
  'a-brancher': 'À brancher',
  'a-outiller': 'À outiller',
};
export const STATE_HELP: Record<State, string> = {
  autonome: 'Il tourne déjà tout seul.',
  session: 'Il existe déjà, mais travaille avec toi dans une session Claude Code.',
  'a-brancher': 'Ses outils sont prêts : il reste à le lancer depuis Ayquipe.',
  'a-outiller': 'Il lui manque au moins un branchement (MCP ou API) pour faire son travail.',
};
export const VIA_LABEL: Record<Via, string> = { mcp: 'MCP', api: 'API', fichiers: 'Fichiers', scripts: 'Scripts', 'a-faire': 'À faire' };
export const WHERE_LABEL: Record<Where, string> = { homelab: 'Homelab', mac: 'Mac mini', nas: 'NAS', cloud: 'Cloud', ailleurs: 'Ailleurs' };
export const MODEL_LABEL: Record<ModelKind, string> = { claude: 'Claude', ollama: 'Ollama' };

/** Agent tel que l'interface l'affiche : définition + nom choisi + état calculé. */
export interface Agent extends AgentDef {
  defaultName: string;
  phrase: string;
  state: State;
}

export interface Probe { up: boolean; ms: number | null; at: string }

export interface Team { agents: Agent[]; tools: Tool[]; probes: Record<string, Probe> }
