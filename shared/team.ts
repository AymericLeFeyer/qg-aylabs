// L'équipe : les outils d'Aymeric et les agents qui s'en servent.
// Phase 1 : la structure est ici, dans le code ; seuls le nom et la phrase de chaque agent se changent depuis la page.
import type { AgentDef, Tool } from './types.ts';

const REMOTION = '-Users-aymeric-Git-aylabs-remotion';

export const TOOLS: Tool[] = [
  // homelab (stacks Dockhand)
  { id: 'creator-studio', name: 'Creator Studio', what: 'régie de la chaîne : vidéos, planning, stats, sponsos, mails des marques', where: 'homelab', probe: { host: 'homelab', port: 8080 }, url: 'https://aylabs-creator-studio.lefeyer.fr', repo: 'aylabs-creator-studio', mcp: 'oui' },
  { id: 'fineprint', name: 'Fine Print', what: 'contrats de marque, lus par un agent IA', where: 'homelab', probe: { host: 'homelab', port: 3010 }, url: 'https://fineprint.lefeyer.fr', repo: 'fineprint', mcp: 'non' },
  { id: 'ai-image', name: 'Image Studio', what: 'génération d’images (OpenAI)', where: 'homelab', probe: { host: 'homelab', port: 3220 }, repo: 'ai-image', mcp: 'non' },
  { id: 'aybot', name: 'AyBot', what: 'relais des nouvelles vidéos vers Discord', where: 'homelab', probe: { host: 'homelab', port: 3210 }, repo: 'aybot-discord', mcp: 'non' },
  { id: 'linktree-admin', name: 'Linktree admin', what: 'liens du linktree AyLabs', where: 'homelab', probe: { host: 'homelab', port: 8083 }, repo: 'linktree', mcp: 'non' },
  { id: 'tierlists', name: 'Tier lists', what: 'tier list annuelle des produits testés', where: 'homelab', probe: { host: 'homelab', port: 3260 }, repo: 'aylabs-tierlists', mcp: 'non' },
  { id: 'dockhand', name: 'Dockhand', what: 'stacks Docker du homelab', where: 'homelab', probe: { host: 'homelab', port: 3000 }, mcp: 'non' },
  { id: 'glance-admin', name: 'Glance admin', what: 'config du tableau de bord Glance et état des services', where: 'homelab', probe: { host: 'homelab', port: 8084 }, repo: 'glance-admin', mcp: 'non' },
  { id: 'health', name: 'Health', what: 'bague, sorties, sommeil, alimentation, poids', where: 'homelab', probe: { host: 'homelab', port: 3230 }, url: 'https://health.lefeyer.fr', repo: 'move', mcp: 'non' },
  { id: 'screen-time', name: 'Screen Time', what: 'temps d’écran Mac, iPhone, iPad, PS5, Plex', where: 'homelab', probe: { host: 'homelab', port: 3250 }, url: 'https://screentime.lefeyer.fr', repo: 'screen-time', mcp: 'non' },
  { id: 'people', name: 'People', what: 'proches, anniversaires, Noël', where: 'homelab', probe: { host: 'homelab', port: 3141 }, repo: 'people', mcp: 'non' },
  { id: 'todo', name: 'Todo', what: 'tâches du quotidien et de la chaîne (API REST par tags)', where: 'homelab', probe: { host: 'homelab', port: 3333 }, repo: 'todo', mcp: 'non' },
  { id: 'awtrix', name: 'AWTRIX Manager', what: 'afficheurs AWTRIX par MQTT', where: 'homelab', probe: { host: 'homelab', port: 4444 }, repo: 'awtrix-manager', mcp: 'non' },
  { id: 'nfc', name: 'NFC Manager', what: 'puces NFC qui déclenchent des actions', where: 'homelab', probe: { host: 'homelab', port: 3240 }, repo: 'nfc-manager', mcp: 'non' },
  { id: 'dofus-kamas', name: 'Dofus Kamas', what: 'farm, brisage, hôtel des ventes', where: 'homelab', probe: { host: 'homelab', port: 3270 }, repo: 'dofus-farm', mcp: 'non' },
  // Mac mini (services natifs, logiciels, fichiers)
  { id: 'mac-admin', name: 'Mac admin', what: 'services natifs du Mac (launchd)', where: 'mac', probe: { host: 'mac', port: 8090 }, repo: 'mac-admin', mcp: 'non' },
  { id: 'ollama', name: 'Ollama', what: 'modèles IA locaux', where: 'mac', probe: { host: 'mac', port: 11434 }, mcp: 'non' },
  { id: 'whisper', name: 'Whisper', what: 'transcription (API OpenAI)', where: 'mac', probe: { host: 'mac', port: 8000 }, mcp: 'non' },
  { id: 'searxng', name: 'SearXNG', what: 'recherche web sans pistage', where: 'mac', probe: { host: 'mac', port: 8888 }, mcp: 'non' },
  { id: 'davinci', name: 'DaVinci Resolve', what: 'montage des vidéos (API Python)', where: 'mac', mcp: 'non' },
  { id: 'remotion', name: 'Remotion', what: 'animations et Montage Studio (dépôt aylabs-remotion)', where: 'mac', repo: 'aylabs-remotion', mcp: 'non' },
  { id: 'interrail', name: 'Interrail planner', what: 'itinéraire du voyage (local)', where: 'mac', probe: { host: 'mac', port: 3240 }, repo: 'interrail-better-planner', mcp: 'non' },
  { id: 'memoire', name: 'Mémoire Claude', what: 'mémoire globale et mémoires de projet (~/.claude)', where: 'mac', mcp: 'non' },
  // NAS
  { id: 'nas', name: 'NAS Multimedia', what: 'rushs, assets AyLabs, charte', where: 'nas', probe: { host: 'nas', port: 445 }, mcp: 'non' },
  // ailleurs
  { id: 'home-assistant', name: 'Home Assistant', what: 'la maison (uniquement par ha-mcp)', where: 'ailleurs', mcp: 'oui' },
  { id: 'mealie', name: 'Mealie / Bonap', what: 'recettes, planning des repas, courses', where: 'ailleurs', repo: 'bonap', mcp: 'prevu' },
  { id: 'github', name: 'GitHub', what: 'dépôts et pipelines de release', where: 'cloud', mcp: 'non' },
  { id: 'ayquipe', name: 'Ayquipe', what: 'cette page : l’annuaire de l’équipe', where: 'homelab', repo: 'ayquipe', mcp: 'prevu' },
];

export const AGENTS: AgentDef[] = [
  {
    id: 'ayko', name: 'Ayko', role: 'Assistant vocal', kind: 'entree', color: '#5fd4ff', model: 'ollama', internet: false,
    mission: 'Ta voix à la maison : il t’écoute, transmet ta demande à l’équipe et te répond avec le nom de l’agent qui s’en occupe.',
    grants: [
      { tool: 'ayquipe', access: 'lecture', via: 'a-faire', note: 'outil « demander à un agent » à exposer par Ayquipe' },
      { tool: 'home-assistant', access: 'ecriture', via: 'mcp' },
    ],
    today: 'Ayko Core (Ollama + MCP) pilote déjà Home Assistant ; il n’est pas encore relié à Ayquipe.',
    running: 'autonome', with: ['standard'],
  },
  {
    id: 'standard', name: 'Standard', role: 'Standardiste', kind: 'standard', chef: 'ayko', color: '#e8f6ff', model: 'ollama', internet: false,
    mission: 'Reçoit chaque demande, choisit le bon agent (par son nom ou son domaine) et lui passe le travail.',
    grants: [{ tool: 'ayquipe', access: 'lecture', via: 'a-faire', note: 'annuaire des agents et lanceur (étape 2)' }],
  },

  // ─── Vidéo ───
  {
    id: 'chef-video', name: 'Chef vidéo', role: 'Chef d’équipe vidéo', kind: 'chef', chef: 'standard', color: '#f0782f', model: 'claude', internet: false,
    mission: 'Suit chaque vidéo de l’idée à la publication et répartit le travail entre le script, le montage, les animations, la miniature et la diffusion.',
    grants: [
      { tool: 'creator-studio', access: 'ecriture', via: 'mcp', note: 'planning et étapes de production' },
      { tool: 'todo', access: 'ecriture', via: 'api', note: 'tâches tagguées chaîne' },
      { tool: 'tierlists', access: 'lecture', via: 'api' },
    ],
    with: ['chef-business'],
  },
  {
    id: 'scripts', name: 'Scénariste', role: 'Scripts', kind: 'agent', chef: 'chef-video', color: '#f0782f', model: 'claude', internet: true,
    mission: 'Prépare les plans et les scripts des vidéos à partir des fiches produits et de la recherche.',
    grants: [
      { tool: 'creator-studio', access: 'ecriture', via: 'mcp' },
      { tool: 'searxng', access: 'lecture', via: 'api', note: 'recherche web' },
    ],
    with: ['miniatures', 'montage'],
  },
  {
    id: 'montage', name: 'Monteur', role: 'Montage', kind: 'agent', chef: 'chef-video', color: '#f0782f', model: 'claude', internet: false,
    mission: 'Dérush, préparation de la timeline, intro et outro, son, looks, shorts : applique tes conventions de montage sans que tu les répètes.',
    grants: [
      { tool: 'davinci', access: 'ecriture', via: 'scripts', note: 'import scripté instable : il te demande de glisser le fichier' },
      { tool: 'remotion', access: 'ecriture', via: 'fichiers' },
      { tool: 'whisper', access: 'lecture', via: 'api' },
      { tool: 'nas', access: 'lecture', via: 'fichiers' },
      { tool: 'creator-studio', access: 'lecture', via: 'mcp' },
    ],
    memory: REMOTION, today: 'Sessions Claude Code dans aylabs-remotion (Montage Studio).', running: 'session',
    with: ['animations', 'publication'],
  },
  {
    id: 'animations', name: 'Animateur', role: 'Animations', kind: 'agent', chef: 'chef-video', color: '#f0782f', model: 'claude', internet: false,
    mission: 'Anime les vidéos en preset Tech : cartes, rappels, CTA, schémas. Jamais le texte que tu dis mot à mot.',
    grants: [
      { tool: 'remotion', access: 'ecriture', via: 'fichiers' },
      { tool: 'nas', access: 'lecture', via: 'fichiers' },
    ],
    memory: REMOTION, today: 'Sessions Claude Code dans aylabs-remotion.', running: 'session',
    with: ['montage'],
  },
  {
    id: 'miniatures', name: 'Miniaturiste', role: 'Miniatures', kind: 'agent', chef: 'chef-video', color: '#f0782f', model: 'claude', internet: true,
    mission: 'Propose et génère les miniatures de chaque vidéo à partir du titre et du sujet.',
    grants: [
      { tool: 'ai-image', access: 'ecriture', via: 'api', note: 'génération chez OpenAI' },
      { tool: 'creator-studio', access: 'lecture', via: 'mcp' },
    ],
    with: ['scripts'],
  },
  {
    id: 'publication', name: 'Diffuseur', role: 'Publication', kind: 'agent', chef: 'chef-video', color: '#f0782f', model: 'claude', internet: false,
    mission: 'Programme les vidéos et les shorts (YouTube, Instagram avec DM automatique, TikTok), le relais Discord et le linktree.',
    grants: [
      { tool: 'creator-studio', access: 'ecriture', via: 'mcp', note: 'publication : toujours avec ta confirmation' },
      { tool: 'aybot', access: 'lecture', via: 'api' },
      { tool: 'linktree-admin', access: 'ecriture', via: 'api' },
    ],
    with: ['montage'],
  },

  // ─── Business ───
  {
    id: 'chef-business', name: 'Chef business', role: 'Chef d’équipe business', kind: 'chef', chef: 'standard', color: '#e9c46a', model: 'claude', internet: false,
    mission: 'Garde un œil sur l’argent de la chaîne : revenus, sponsos en cours, contrats, relances.',
    grants: [{ tool: 'creator-studio', access: 'lecture', via: 'mcp', note: 'stats, revenus, sponsos' }],
    with: ['chef-video'],
  },
  {
    id: 'contrats', name: 'Juriste', role: 'Contrats', kind: 'agent', chef: 'chef-business', color: '#e9c46a', model: 'claude', internet: false,
    mission: 'Lit les contrats de marque selon tes attentes, prépare les demandes de modification et le TL;DR pour la vidéo.',
    grants: [{ tool: 'fineprint', access: 'ecriture', via: 'api' }],
    today: 'Fine Print fait déjà lire chaque contrat par Claude.', running: 'autonome',
    with: ['sponsors'],
  },
  {
    id: 'sponsors', name: 'Négociateur', role: 'Sponsos et marques', kind: 'agent', chef: 'chef-business', color: '#e9c46a', model: 'claude', internet: false,
    mission: 'Trie les mails des marques, suit les sponsos et prépare les réponses (envoi toujours validé par toi).',
    grants: [{ tool: 'creator-studio', access: 'ecriture', via: 'mcp', note: 'mails des marques, sponsos' }],
    with: ['contrats'],
  },

  // ─── Infra ───
  {
    id: 'chef-infra', name: 'Chef infra', role: 'Chef d’équipe infra', kind: 'chef', chef: 'standard', color: '#7bd88f', model: 'claude', internet: true,
    mission: 'Fait sa ronde et te prévient : mises à jour à faire, stack rouge, pipeline cassée, service du Mac arrêté, disque qui se remplit.',
    grants: [
      { tool: 'dockhand', access: 'ecriture', via: 'api', note: 'redémarrer / redéployer ; arrêt ou suppression avec ta confirmation' },
      { tool: 'mac-admin', access: 'ecriture', via: 'api' },
      { tool: 'glance-admin', access: 'lecture', via: 'api' },
      { tool: 'github', access: 'lecture', via: 'api', note: 'pipelines' },
    ],
    schedules: [{ label: 'Ronde', when: 'à programmer (étape 2)' }],
    with: ['deploiement'],
  },
  {
    id: 'deploiement', name: 'Déployeur', role: 'Mises en prod', kind: 'agent', chef: 'chef-infra', color: '#7bd88f', model: 'claude', internet: true,
    mission: 'Commit, pousse, attend la pipeline Release et redéploie la stack si elle est verte (flux ship).',
    grants: [
      { tool: 'github', access: 'ecriture', via: 'api' },
      { tool: 'dockhand', access: 'ecriture', via: 'api' },
    ],
    today: 'Le flux ~/.claude/bin/ship, dans chaque session Claude Code.', running: 'session',
  },
  {
    id: 'archiviste', name: 'Archiviste', role: 'Mémoire', kind: 'agent', chef: 'chef-infra', color: '#7bd88f', model: 'claude', internet: false,
    mission: 'Range la mémoire de l’équipe : fusionne les doublons, corrige ce qui est faux, fait remonter ce qui vaut partout.',
    grants: [{ tool: 'memoire', access: 'ecriture', via: 'fichiers' }],
    schedules: [{ label: 'Consolidation de la mémoire', when: 'chaque dimanche, 20 h' }],
    today: 'Tâche planifiée « Consolidation hebdo de la mémoire » dans l’app Claude.', running: 'autonome',
  },

  // ─── Maison et perso (en direct sous le standard) ───
  {
    id: 'domotique', name: 'Domotique', role: 'Maison connectée', kind: 'agent', chef: 'standard', color: '#5fd4ff', model: 'ollama', internet: false,
    mission: 'Lumières, chauffage, scènes, afficheurs et puces NFC. Caméras jamais en direct : seulement par ha-mcp.',
    grants: [
      { tool: 'home-assistant', access: 'ecriture', via: 'mcp' },
      { tool: 'awtrix', access: 'ecriture', via: 'api' },
      { tool: 'nfc', access: 'ecriture', via: 'api' },
    ],
  },
  {
    id: 'cuisine', name: 'Cuisine', role: 'Repas et courses', kind: 'agent', chef: 'standard', color: '#f48fb1', model: 'ollama', internet: false,
    mission: 'Planning des repas, recettes et liste de courses dans Bonap.',
    grants: [
      { tool: 'mealie', access: 'ecriture', via: 'a-faire', note: 'MCP mealie-api prévu dans les docs de Bonap, pas encore écrit' },
      { tool: 'health', access: 'lecture', via: 'api', note: 'calories du jour' },
    ],
    with: ['perso'],
  },
  {
    id: 'perso', name: 'Intendant', role: 'Santé, proches, tâches', kind: 'agent', chef: 'standard', color: '#b39ddb', model: 'ollama', internet: false,
    mission: 'Ta santé et ton temps d’écran, tes proches (anniversaires, Noël) et tes tâches du quotidien. Données perso : reste en local.',
    grants: [
      { tool: 'health', access: 'lecture', via: 'api' },
      { tool: 'screen-time', access: 'lecture', via: 'api' },
      { tool: 'people', access: 'ecriture', via: 'api' },
      { tool: 'todo', access: 'ecriture', via: 'api' },
    ],
    with: ['cuisine'],
  },
  {
    id: 'loisirs', name: 'Loisirs', role: 'Jeux et voyages', kind: 'agent', chef: 'standard', color: '#90caf9', model: 'ollama', internet: false,
    mission: 'Dofus (farm, hôtel des ventes) et le voyage Interrail.',
    grants: [
      { tool: 'dofus-kamas', access: 'ecriture', via: 'api', note: 'jamais api.dofusdb.fr directement (licence LPNC-IA)' },
      { tool: 'interrail', access: 'ecriture', via: 'api' },
    ],
  },
];
