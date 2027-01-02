// L'équipe : les outils d'Aymeric et les agents qui s'en servent.
// Phase 1 : la structure est ici, dans le code ; seuls le nom et la phrase de chaque agent se changent depuis la page.
import type { AgentDef, Llm, Tool } from './types.ts';

const REMOTION = '-Users-aymeric-Git-aylabs-remotion';

/** Le planning des vidéos (productions pas encore sorties de Creator Studio), sans les scripts. */
/** La date et l'heure de Paris d'un instant ISO : « 2027-01-02 10:00 ». */
const parisHeure = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 16);
const parisJour = (decalage = 0) => parisHeure(new Date(Date.now() + decalage * 864e5).toISOString()).slice(0, 10);

/** Où en est un post, en toutes lettres : le 02/01/2027, le Diffuseur (IA locale) lisait « publie: null » sur les posts
 *  programmés du jour et annonçait qu'ils étaient à publier à la main, et que ceux de la veille n'étaient pas partis. */
export function etatPost(p: any): string {
  const ratees = (p.attempts ?? []).filter((a: any) => a.status === 'failed').map((a: any) => a.platform);
  const parties = (p.attempts ?? []).filter((a: any) => a.status === 'published').map((a: any) => a.platform);
  const manquees = ratees.filter((x: string) => !parties.includes(x));
  if (manquees.length) return `ÉCHEC sur ${[...new Set(manquees)].join(', ')}`;
  if (parties.length) return `publié tout seul le ${parisHeure(p.publishStartedAt ?? p.scheduledAt)}`;
  if (p.publishStartedAt) return 'publication en cours';
  if (p.scheduledAt) return `programmé : partira tout seul le ${parisHeure(p.scheduledAt)}, rien à faire`;
  return 'brouillon, pas programmé';
}

/** Une vidéo déjà déposée sur YouTube n'est pas publique avant sa date de sortie : en avant-première pour les membres
 *  (annoncée sur Discord), ou programmée. */
export function visibiliteVideo(p: any, jour = parisJour()): string | undefined {
  if (!p.videoExternalId || !p.plannedDate) return undefined;
  const membres = p.discordAnnouncedAt ? 'en avant-première, réservée aux membres' : 'programmée, pas encore visible';
  if (p.plannedDate > jour) return `PAS PUBLIQUE : ${membres} ; devient publique le ${p.plannedDate}`;
  if (p.plannedDate === jour) return `devient publique AUJOURD’HUI pour tout le monde (jusque-là ${membres})`;
  return `publique depuis le ${p.plannedDate}`;
}

const PLANNING = {
  label: 'Planning des vidéos pas encore sorties (productions Creator Studio : idea = idée, in_progress = en cours, done = prête ; prevue = date de sortie prévue ; programmee = déjà déposée sur YouTube, elle sortira toute seule à sa date : rien à faire ni à attendre ; visibilite = qui peut la voir : ne dis « en ligne » ou « sortie » que si elle est publique ; etapes = ce qui est coché dans la fiche, la seule source de vérité sur l’avancée)',
  url: 'https://aylabs-creator-studio.lefeyer.fr/api/productions',
  // une vidéo « done » dont la sortie est à venir est programmée (le 28/12, Ayko #2, prête pour le 02/01, avait disparu
  // du planning et le Chef vidéo croyait son script encore attendu)
  pick: (d: any) => (Array.isArray(d) ? d : d.items).filter((p: any) => p.status !== 'done' || String(p.plannedDate ?? '') >= parisJour(-1))
    .sort((a: any, b: any) => (a.status === 'in_progress' ? 0 : 1) - (b.status === 'in_progress' ? 0 : 1) || String(a.plannedDate ?? '9').localeCompare(String(b.plannedDate ?? '9')))
    .map((p: any) => {
      const fait = new Set((p.steps ?? []).map((s: any) => s.stepId));
      const nommees = (p.stepIds ?? []).filter((s: string) => !/^[0-9a-f-]{36}$/.test(s));
      return {
        titre: p.title, statut: p.status, prevue: p.plannedDate, programmee: p.status === 'done' && p.videoExternalId ? true : undefined, visibilite: p.status === 'done' ? visibiliteVideo(p) : undefined, commencee: p.startDate, chaine: p.channelName, format: p.format,
        enPause: p.pausedAt ? (p.pausedReason || 'oui') : undefined,
        etapes: (p.stepIds ?? []).length ? `${fait.size}/${p.stepIds.length} faites${nommees.length ? ` (restent : ${nommees.filter((s: string) => !fait.has(s)).join(', ') || 'aucune nommée'})` : ''}` : undefined,
        aFaire: (p.todos ?? []).filter((t: any) => !t.checked).map((t: any) => t.label).slice(0, 8),
        sponsos: (p.sponsorships ?? []).length || undefined, produits: (p.products ?? []).length || undefined,
      };
    }),
};

/** L'agenda de la semaine tel que le planning de Creator Studio le montre : agenda (Home Assistant), créneaux de travail posés, tâches Todo, lives. */
const AGENDA = {
  label: 'Ton agenda des 7 prochains jours (planning de Creator Studio, heures de Paris) : rendez-vous de ton calendrier, créneaux de travail posés sur les vidéos (fait = approuvé), tâches Todo du jour (avec leur heure si elles sont placées), lives, heures de travail, pile de travail des vidéos ; les id servent à modifier le planning',
  url: 'https://aylabs-creator-studio.lefeyer.fr/api/planning/board?from={today}&to={in:6}&today={today}',
  pick: (d: any) => {
    const hm = (m: number | null | undefined) => (m == null ? undefined : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
    return {
      calendrierConnecte: d.calendarConnected, erreurCalendrier: d.calendarError ?? undefined, todoConnecte: d.todo?.connected,
      jours: (d.days ?? []).map((j: any) => ({
        date: j.date,
        heuresDeTravail: (j.windows ?? []).map((w: any) => `${hm(w.start)}-${hm(w.end)}`),
        // l'id entre crochets : le Stagiaire renomme, déplace ou supprime ce rendez-vous à la demande (agendas perso et couple)
        agenda: (j.events ?? []).map((e: any) => {
          const cal = e.calendarId === 'calendar.lefeyer_aymeric_gmail_com' ? 'perso' : e.calendarId === 'calendar.aymeric_emilie' ? 'couple' : null;
          const id = cal && e.uid && !String(e.uid).startsWith(`${e.calendarId}:`) ? ` [${cal}, id ${e.uid}]` : '';
          return `${e.allDay ? 'toute la journée :' : `${hm(e.start)}-${hm(e.end)}`} ${e.summary}${id}`;
        }),
        creneaux: (j.slots ?? []).map((c: any) => ({ id: c.id, quand: `${c.startTime ?? 'sans heure'}${c.endTime ? `-${c.endTime}` : ''}`, quoi: `${c.stepName ?? c.label} (${c.productionTitle})`, fait: c.done || undefined })),
        taches: (j.tasks ?? []).map((t: any) => ({ id: t.id, titre: t.title, heure: t.placement ? `${t.placement.startTime} (${t.placement.minutes} min)` : 'pas encore placée', duree: t.duration ?? undefined, echeance: t.dueDate, enRetard: t.overdue || undefined, faite: t.done || undefined })),
        lives: (j.lives ?? []).length ? j.lives.map((l: any) => l.title ?? l.name) : undefined,
      })),
      pileDeTravail: (d.items ?? []).filter((i: any) => i.status !== 'done').slice(0, 15)
        .map((i: any) => ({ id: i.id, quoi: `${i.label} (${i.productionTitle})`, minutesPrevues: i.plannedMinutes, minutesPosees: i.scheduledMinutes ?? 0, sortie: i.plannedDate ?? undefined })),
    };
  },
};

/** Tes proches dans People (jeton des agents) : qui, quand vous vous êtes vus, anniversaires. Les id servent à noter une visite. */
const PROCHES = {
  label: 'Tes proches (People) : id, nom, dernière visite (vus) et dernières nouvelles, jours depuis, en retard sur la fréquence voulue, prochain anniversaire, centres d’intérêt et notes ; cache = masqué dans People',
  url: 'https://people.lefeyer.fr/api/contacts',
  pick: (d: any) => d.map((c: any) => ({
    id: c.id, nom: c.name, surnom: c.nickname ?? undefined,
    vus: c.last_seen ?? undefined, nouvelles: c.last_news ?? undefined, joursDepuis: c.days_since ?? undefined,
    enRetard: c.tracked && c.overdue ? `oui (voulu tous les ${c.threshold} j)` : undefined,
    anniversaire: c.next_birthday ? `${c.next_birthday.date}${c.next_birthday.turning ? ` (${c.next_birthday.turning} ans)` : ''}, dans ${c.next_birthday.days} j` : undefined,
    interets: c.interests ? String(c.interests).slice(0, 200) : undefined, notes: c.notes ? String(c.notes).slice(0, 200) : undefined,
    cache: c.hidden ? true : undefined,
  })),
};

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
  { id: 'news', name: 'News', what: 'la newsletter du QG : récap du matin et dossier du jour, écrits par le Journaliste', where: 'homelab', probe: { host: 'homelab', port: 3300 }, url: 'https://news.lefeyer.fr', repo: 'news', mcp: 'non' },
  { id: 'projets', name: 'Projets', what: 'projets, stories et tâches à dépiler ; une tâche datée part dans Todo', where: 'homelab', probe: { host: 'homelab', port: 3290 }, repo: 'projets', mcp: 'non' },
  { id: 'todo', name: 'Todo', what: 'tâches du quotidien et de la chaîne (API REST par tags)', where: 'homelab', probe: { host: 'homelab', port: 3333 }, repo: 'todo', mcp: 'non' },
  { id: 'awtrix', name: 'AWTRIX Manager', what: 'afficheurs AWTRIX par MQTT', where: 'homelab', probe: { host: 'homelab', port: 4444 }, repo: 'awtrix-manager', mcp: 'non' },
  { id: 'nfc', name: 'NFC Manager', what: 'puces NFC qui déclenchent des actions', where: 'homelab', probe: { host: 'homelab', port: 3240 }, repo: 'nfc-manager', mcp: 'non' },
  { id: 'watched', name: 'Watched', what: 'journal de films : notes /10, visionnages (Plex), sagas, tier lists, export Letterboxd', where: 'homelab', probe: { host: 'homelab', port: 3320 }, url: 'https://watched.lefeyer.fr', repo: 'watched', mcp: 'non' },
  { id: 'books', name: 'Books', what: 'journal de lecture : chapitres racontés à la voix, résumés, questions sur tout ce qui a été lu', where: 'homelab', probe: { host: 'homelab', port: 3330 }, url: 'https://books.lefeyer.fr', repo: 'books', mcp: 'non' },
  { id: 'ayko', name: 'Ayko Core', what: 'assistant vocal : réveil, transcription, synthèse, Ollama ou Claude + MCP', where: 'homelab', probe: { host: 'homelab', port: 3340 }, url: 'https://ayko.lefeyer.fr', repo: 'ayko', mcp: 'non' },
  { id: 'dofus-kamas', name: 'Dofus Kamas', what: 'farm, brisage, hôtel des ventes', where: 'homelab', probe: { host: 'homelab', port: 3270 }, repo: 'dofus-farm', mcp: 'non' },
  // Mac mini (services natifs, logiciels, fichiers)
  { id: 'mac-admin', name: 'Mac admin', what: 'services natifs du Mac (launchd)', where: 'mac', probe: { host: 'mac', port: 8090 }, repo: 'mac-admin', mcp: 'non' },
  { id: 'ollama', name: 'Ollama', what: 'modèles IA locaux', where: 'mac', probe: { host: 'mac', port: 11434 }, mcp: 'non' },
  { id: 'whisper', name: 'Whisper', what: 'transcription locale (whisper.cpp, API au format OpenAI)', where: 'mac', probe: { host: 'mac', port: 8000 }, mcp: 'non' },
  { id: 'piper', name: 'Piper', what: 'synthèse vocale locale (voix françaises, une par agent)', where: 'mac', probe: { host: 'mac', port: 8010 }, mcp: 'non' },
  { id: 'searxng', name: 'SearXNG', what: 'recherche web sans pistage', where: 'mac', probe: { host: 'mac', port: 8888 }, mcp: 'non' },
  { id: 'davinci', name: 'DaVinci Resolve', what: 'montage des vidéos (API Python)', where: 'mac', mcp: 'non' },
  { id: 'remotion', name: 'Remotion', what: 'animations et Montage Studio (dépôt aylabs-remotion)', where: 'mac', repo: 'aylabs-remotion', mcp: 'non' },
  { id: 'interrail', name: 'Interrail planner', what: 'itinéraire du voyage (local)', where: 'mac', probe: { host: 'mac', port: 3240 }, repo: 'interrail-better-planner', mcp: 'non' },
  { id: 'memoire', name: 'Mémoire Claude', what: 'mémoire globale et mémoires de projet (~/.claude)', where: 'mac', mcp: 'non' },
  // NAS
  { id: 'nas', name: 'NAS Multimedia', what: 'rushs, assets AyLabs, charte', where: 'nas', probe: { host: 'nas', port: 445 }, mcp: 'non' },
  // ailleurs
  { id: 'home-assistant', name: 'Home Assistant', what: 'la maison (uniquement par ha-mcp ; la sonde ouvre seulement le port de ha-mcp, sans rien lire)', where: 'ailleurs', probe: { host: 'ha', port: 9583 }, mcp: 'oui' },
  { id: 'mealie', name: 'Mealie / Bonap', what: 'recettes, planning des repas, courses', where: 'ailleurs', repo: 'bonap', mcp: 'prevu' },
  { id: 'plex', name: 'Plex', what: 'films et séries de la maison (LXC 120, 192.168.68.86 ; webhook vers Watched)', where: 'ailleurs', mcp: 'non' },
  { id: 'radarr', name: 'Radarr', what: 'films à venir et téléchargements (emplacement à confirmer)', where: 'ailleurs', mcp: 'non' },
  { id: 'sonarr', name: 'Sonarr', what: 'séries, épisodes à venir et téléchargements (emplacement à confirmer)', where: 'ailleurs', mcp: 'non' },
  { id: 'proxmox', name: 'Proxmox', what: 'hyperviseur du homelab : nœud, VM, LXC, stockage (token en lecture seule, docs/proxmox.md)', where: 'ailleurs', mcp: 'non' },
  { id: 'github', name: 'GitHub', what: 'dépôts et pipelines de release', where: 'cloud', mcp: 'non' },
  { id: 'qg-aylabs', name: 'QG AyLabs', what: 'cette page : l’annuaire de l’équipe ; MCP pour Ayko (POST /api/agent/mcp)', where: 'homelab', repo: 'qg-aylabs', mcp: 'oui' },
];

export const LLMS: Llm[] = [
  { id: 'claude-opus', name: 'Claude Opus 5.5', short: 'Opus 5.5', vendor: 'Anthropic', where: 'cloud', runs: 'Cloud Anthropic, lancé depuis le Mac', color: '#e07a5f', model: 'claude-opus-5-5',
    strength: 'Le plus capable : décisions, coordination, travaux longs et délicats.' },
  { id: 'claude-sonnet', name: 'Claude Sonnet 5.5', short: 'Sonnet 5.5', vendor: 'Anthropic', where: 'cloud', runs: 'Cloud Anthropic, lancé depuis le Mac', color: '#c792ea', model: 'claude-sonnet-5-5',
    strength: 'L’équilibre : le travail courant, bien fait et plus vite.' },
  { id: 'claude-haiku', name: 'Claude Haiku 5.5', short: 'Haiku 5.5', vendor: 'Anthropic', where: 'cloud', runs: 'Cloud Anthropic, lancé depuis le Mac', color: '#82aaff', model: 'claude-haiku-5-5',
    strength: 'Le plus rapide et le moins cher : aiguiller, trier, répondre vite.' },
  { id: 'claude-opus-5', name: 'Claude Opus 5', short: 'Opus 5', vendor: 'Anthropic', where: 'cloud', runs: 'Cloud Anthropic, appelé par Creator Studio (clé API)', color: '#f4a261', model: 'claude-opus-5',
    strength: 'Le modèle de l’assistant IA de Creator Studio.', note: 'Fournisseur et modèle se règlent tâche par tâche dans Creator Studio → Paramètres → API ; c’est le réglage par défaut.' },
  { id: 'openai-image', name: 'OpenAI Images', short: 'GPT Image', vendor: 'OpenAI', where: 'cloud', runs: 'Cloud OpenAI, appelé par Creator Studio', color: '#10a37f', model: 'gpt-image-2.5-sunburst',
    strength: 'Génère les images : les miniatures des vidéos.', note: 'Seul OpenAI génère des images : la tâche Miniatures ne peut pas passer chez Anthropic.' },
  { id: 'whisper', name: 'Whisper large-v3-turbo', short: 'Whisper', vendor: 'OpenAI (libre)', where: 'local', runs: 'Mac mini (whisper.cpp, puce graphique)', color: '#38bdf8', model: 'large-v3-turbo',
    strength: 'IA locale elle aussi (un réseau de neurones sur le Mac), mais pas un modèle de langage : elle ne raisonne pas, elle transforme la voix en texte, sans rien envoyer hors de la maison.' },
  { id: 'voix', name: 'Piper (synthèse vocale)', short: 'Piper', vendor: 'Piper (libre)', where: 'local', runs: 'Mac mini (service fr.aylabs.piper, port 8010)', color: '#f472b6', model: 'voix françaises siwis, tom, upmc, gilles',
    strength: 'IA locale elle aussi (un réseau de neurones sur le Mac), mais pas un modèle de langage : elle lit le texte à voix haute, rien ne sort de la maison.', note: 'Une voix par agent (voix.json) ; sert au podcast du daily.' },
  { id: 'local', name: 'IA locale (modèle « maison »)', short: 'maison', vendor: 'Ollama', where: 'local', runs: 'Mac mini (Ollama), rien ne sort de la maison', color: '#7bd88f', model: 'maison (gpt-oss:20b, ministral-3:14b ou 8b selon le mode)',
    strength: 'Gratuite et privée : les données restent à la maison. Plus lente (1 à 4 min) et moins fine que Claude : pour lire, trier, résumer et agir sur des données privées.', note: 'Le moteur du Mac fait la boucle avec les outils MCP (moteur/ollama.ts) : un agent `llm: \'local\'` avec `reply.mcp` lit et agit sans passer par le cloud. Une demande à la fois (moteur/maison.ts). Le modèle suit le mode IA de Mac admin (boost gpt-oss:20b, normal ministral-3:14b, léger ministral-3:8b, libre = rien de chargé) : la mémoire prise varie avec le besoin.' },
];

/** Les montants en centimes de Creator Studio passés en euros, à toute profondeur : une clé `…Cents` (ou `…_cents`) devient
 *  la même clé sans le suffixe, valeur / 100 (`amountCents: 40000` → `amount: 400`). Pour les agents locaux, qui ne
 *  convertissent pas de façon sûre. */
export function euros(v: unknown): any {
  if (Array.isArray(v)) return v.map(euros);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => {
    const m = /^(.*?)_?[Cc]ents$/.exec(k);
    if (m && (typeof x === 'number' || x === null)) return [m[1] || 'montant', x === null ? null : Math.round(x) / 100];
    return [k, euros(x)];
  }));
}

export const AGENTS: AgentDef[] = [
  {
    id: 'ayko', name: 'Ayko', role: 'Assistant vocal', kind: 'agent', team: 'maison', color: '#5fd4ff',
    look: { hat: { kind: 'casque-audio', color: '#1f2937' }, shirt: { color: '#1e3a5f', motif: 'logo', motifColor: '#5fd4ff' }, shoes: '#f4f6fb' },
    llm: 'local', internet: false,
    mission: 'Ta voix à la maison : il t’écoute et pilote la maison. Ce qui n’est pas la maison, il le passe à l’équipe du QG (le Standardiste aiguille), sans commander personne.',
    grants: [
      { tool: 'qg-aylabs', access: 'lecture', via: 'mcp', note: 'MCP du QG (POST /api/agent/mcp, clé AGENT_TOKEN) : demander_a_l_equipe, qui_fait_quoi ; jamais de chantier de code lancé, seulement proposé' },
      { tool: 'home-assistant', access: 'ecriture', via: 'mcp' },
    ],
    today: 'Tourne sur le homelab (Core + tablettes, stack ayko) ; parle à Ollama sur le Mac mini ou à Claude Haiku / Sonnet selon le rôle choisi, pilote Home Assistant et passe ses demandes hors maison au QG par l’outil MCP.',
    running: 'autonome',
    with: ['domotique', 'domoticien'],
  },
  {
    id: 'standard', name: 'Standardiste', role: 'Aiguille les demandes', kind: 'standard', color: '#e8f6ff',
    look: { hat: { kind: 'casque-audio', color: '#398fba' }, shirt: { color: '#398fba', motif: 'logo', motifColor: '#f4f6fb' }, neck: { kind: 'noeud-pap', color: '#1f2937' }, shoes: '#1f2937' },
    llm: 'claude-haiku', internet: false,
    mission: 'Reçoit chaque demande (page « Demander », Ayko à la voix), choisit le bon agent d’après l’annuaire du QG, te dit qui et pourquoi, puis le lance ou t’ouvre la bonne page.',
    grants: [{ tool: 'qg-aylabs', access: 'lecture', via: 'api', note: 'annuaire des agents ; lance les sessions par le moteur du Mac' }],
    today: 'Page « Demander » du QG ; tourne sur le Mac (moteur du QG, Claude Code + Haiku).', running: 'autonome',
  },
  {
    id: 'montage', name: 'Monteur', role: 'Montage', kind: 'agent', team: 'video', color: '#f0782f',
    look: { hat: { kind: 'bonnet', color: '#2b3242' }, shirt: { color: '#111827', motif: 'eclair', motifColor: '#f0782f' }, shoes: '#f4f6fb' },
    llm: 'claude-opus', internet: false,
    mission: 'Dérush, préparation de la timeline, intro et outro, son, looks, shorts : applique tes conventions de montage sans que tu les répètes.',
    launch: { cwd: '~/Git/aylabs-remotion' },
    // « il en est où le montage ? » : il répond avec ce que le moteur voit (bulle de Montage Studio, sessions Claude Code)
    // « lance l'export en 4K » : il lance le rendu comme le Chef vidéo (moteur/montage.ts, file si DaVinci est occupé), rien d'autre
    reply: { context: [
      { label: 'Où il en est maintenant (bulle envoyée par Montage Studio, sessions Claude Code dans aylabs-remotion, dernier échange)', url: 'atelier:' },
      { label: 'Montage Studio : les projets, leurs étapes, leur rendu et la file d’attente', url: 'montage:' },
    ], actions: 'montage' },
    grants: [
      { tool: 'davinci', access: 'ecriture', via: 'scripts', note: 'import scripté instable : il te demande de glisser le fichier' },
      { tool: 'remotion', access: 'ecriture', via: 'fichiers' },
      { tool: 'whisper', access: 'lecture', via: 'api' },
      { tool: 'nas', access: 'lecture', via: 'fichiers' },
      { tool: 'creator-studio', access: 'lecture', via: 'mcp' },
    ],
    memory: REMOTION, today: 'Montage Studio (workflow guidé, ~/Git/aylabs-remotion/montage) : il prépare, dérushe et habille la timeline DaVinci, puis passe la main à l’Animateur. Sa bulle s’allume quand il y travaille ; sur Telegram, il dit où en est le montage et lance l’export (rendu 4K, en file si DaVinci est occupé, il prévient à la fin). Il peut demander au Développeur de construire un composant Remotion tiré d’un site AyLabs.', running: 'session',
    with: ['animations', 'developpeur'],
  },
  {
    id: 'animations', name: 'Animateur', role: 'Animations', kind: 'agent', team: 'video', color: '#f0782f',
    look: { hat: { kind: 'beret', color: '#c2410c' }, shirt: { color: '#f4f6fb', motif: 'rayures', motifColor: '#1e3a8a' }, neck: { kind: 'echarpe', color: '#e11d48' }, shoes: '#1f2937' },
    llm: 'claude-sonnet', internet: false,
    mission: 'Anime les vidéos en preset Tech : cartes, rappels, CTA, schémas. Jamais le texte que tu dis mot à mot.',
    launch: { cwd: '~/Git/aylabs-remotion' },
    grants: [
      { tool: 'remotion', access: 'ecriture', via: 'fichiers' },
      { tool: 'nas', access: 'lecture', via: 'fichiers' },
    ],
    memory: REMOTION, today: 'Montage Studio, après le dérush validé : propose les animations, tu coches, il les fabrique en preset Tech. Chaque matin, il monte aussi la vidéo du daily (Remotion) et assiste à la réunion sans parler.', running: 'session',
    with: ['montage', 'journaliste', 'interprete'],
  },
  {
    id: 'chef-video', name: 'Chef vidéo', role: 'Mène chaque vidéo au bout', kind: 'chef', team: 'video', color: '#f0782f',
    look: { hat: { kind: 'casquette', color: '#f0782f' }, glasses: { kind: 'rondes', color: '#111827' }, shirt: { color: '#1f2937', motif: 'logo', motifColor: '#f0782f' }, neck: { kind: 'echarpe', color: '#f0782f' }, shoes: '#f4f6fb' },
    llm: 'claude-sonnet', internet: false,
    mission: 'Pilote chaque vidéo de bout en bout : il sait où elle en est (script, montage, animations, miniature, publication), fait travailler le bon agent à chaque étape et relance ceux qui bloquent. Il te demande seulement ce qui est à toi : valider, choisir, tourner.',
    launch: { cwd: '~/Git/aylabs-remotion' },
    // moteur/montage.ts : il transmet une consigne à un agent de Montage Studio, lance une étape ou le rendu (file d'attente si occupé)
    reply: { context: [
      { label: 'Où en est son équipe maintenant (bulles de Montage Studio, sessions Claude Code, dernier échange de chacun)', url: 'atelier:' },
      { label: 'Montage Studio (ouvert seulement quand Aymeric monte) : les projets, leurs étapes, leur rendu et la file d’attente', url: 'montage:' },
      PLANNING,
    ], actions: 'montage' },
    grants: [
      { tool: 'remotion', access: 'lecture', via: 'fichiers', note: 'l’état des montages dans Montage Studio' },
      { tool: 'creator-studio', access: 'lecture', via: 'mcp' },
    ],
    memory: REMOTION, today: 'Dans Montage Studio : enchaîne les étapes (Monteur, Animateurs, Miniaturiste, Référenceur, Diffuseur) et te prévient quand c’est à toi ; sur Telegram, il dit où en est chaque vidéo.', running: 'session',
    with: ['montage', 'animations', 'miniatures', 'referenceur', 'diffuseur', 'scenariste'],
  },
  // ─── Vidéo, dans Creator Studio ───
  {
    id: 'scenariste', name: 'Scénariste', role: 'Brainstorming et script', kind: 'agent', team: 'video', color: '#f0782f',
    look: { hat: { kind: 'chapeau', color: '#3b2f2f' }, shirt: { color: '#f4f6fb', motif: 'rayures', motifColor: '#f0782f' }, shoes: '#3b2416' },
    llm: 'claude-opus', internet: false,
    mission: 'Écrit le script avec toi, à la voix : plan, passages, angles de tournage. Il apprend de tes retours (STYLE.md, RETOURS.md).',
    open: { url: 'https://aylabs-creator-studio.lefeyer.fr/production', label: 'Production, puis Brainstorming de la vidéo' },
    reply: { context: [
      { label: 'Son style (aylabs-scripts/STYLE.md)', url: 'file:~/Git/aylabs-scripts/STYLE.md' },
      { label: 'Ses derniers retours (aylabs-scripts/RETOURS.md)', url: 'file:~/Git/aylabs-scripts/RETOURS.md' },
      { label: 'La vidéo et son script dans Creator Studio (HTML)', url: 'studio-script:' },
    ], actions: 'script' },
    grants: [
      { tool: 'creator-studio', access: 'ecriture', via: 'api', note: 'lit le script de la vidéo et le modifie quand tu le demandes (ancienne version gardée, « annule »)' },
      { tool: 'whisper', access: 'lecture', via: 'api', note: 'ta voix transcrite' },
    ],
    memory: '~/Git/aylabs-scripts (CLAUDE.md, STYLE.md, RETOURS.md)',
    today: 'Brainstorming à la voix dans Creator Studio ; sur Telegram et dans « Demander », il lit le script de la vidéo et le modifie directement.', running: 'appli',
    with: ['redacteur', 'referenceur'],
  },
  {
    id: 'redacteur', name: 'Rédacteur', role: 'Passages du script', kind: 'agent', team: 'video', color: '#f0782f',
    look: { glasses: { kind: 'rondes', color: '#1f2937' }, shirt: { color: '#1e3a8a' }, neck: { kind: 'echarpe', color: '#f0782f' }, shoes: '#f4f6fb' },
    llm: 'claude-opus-5', internet: false,
    mission: 'Écrit, réécrit ou complète un passage du script depuis la fiche de la vidéo.',
    open: { url: 'https://aylabs-creator-studio.lefeyer.fr/production', label: 'Fiche de la vidéo, onglet Script' },
    reply: { context: [] },
    grants: [{ tool: 'creator-studio', access: 'ecriture', via: 'api', note: 'tâche « Script » de l’assistant IA' }],
    today: 'Assistant IA de Creator Studio, tâche « Script ».', running: 'appli',
    with: ['scenariste'],
  },
  {
    id: 'referenceur', name: 'Référenceur', role: 'Titres, tags, description', kind: 'agent', team: 'video', color: '#f0782f',
    look: { hat: { kind: 'casquette', color: '#e11d48' }, shirt: { color: '#111827', motif: 'logo', motifColor: '#f0782f' }, shoes: '#f4f6fb' },
    llm: 'claude-opus-5', internet: false,
    mission: 'Propose les titres, tire les tags et hashtags du script et rédige la description de la vidéo.',
    open: { url: 'https://aylabs-creator-studio.lefeyer.fr/production', label: 'Fiche de la vidéo : titres, tags, description' },
    reply: { context: [] },
    grants: [{ tool: 'creator-studio', access: 'ecriture', via: 'api', note: 'tâches « Titres », « Tags et hashtags », « Description »' }],
    today: 'Assistant IA de Creator Studio, fiche de vidéo.', running: 'appli',
    with: ['scenariste', 'miniatures'],
  },
  {
    id: 'miniatures', name: 'Miniaturiste', role: 'Miniatures', kind: 'agent', team: 'video', color: '#f0782f',
    look: { hat: { kind: 'beret', color: '#7c3aed' }, shirt: { color: '#fde68a', motif: 'coeur', motifColor: '#e11d48' }, shoes: '#7c3aed' },
    llm: 'openai-image', internet: false,
    mission: 'Génère les miniatures d’une vidéo à partir de son script et de tes images.',
    open: { url: 'https://aylabs-creator-studio.lefeyer.fr/production', label: 'Fiche de la vidéo, onglet Miniatures' },
    grants: [{ tool: 'creator-studio', access: 'ecriture', via: 'api', note: 'tâche « Miniatures »' }],
    today: 'Creator Studio, onglet Miniatures (OpenAI).', running: 'appli',
    with: ['referenceur'],
  },

  // ─── Business ───
  {
    id: 'secretaire', name: 'Secrétaire', role: 'Mails des marques', kind: 'agent', team: 'business', color: '#e9c46a',
    look: { glasses: { kind: 'carrees', color: '#7c2d12' }, shirt: { color: '#0f766e' }, neck: { kind: 'collier', color: '#facc15' }, shoes: '#111827', ring: '#e5e7eb' },
    // sur Claude Haiku depuis le 2026-12-29 (choix d'Aymeric : réponses aux mails trop faibles en local) ; en local du 26 au 29/12, sur Claude du 22 au 26/12
    llm: 'claude-haiku', internet: false,
    mission: 'Résume les échanges, vérifie les dates, tient la note « Échanges » de la vidéo et prépare brouillons, relances et traductions. N’envoie jamais rien.',
    open: { url: 'https://aylabs-creator-studio.lefeyer.fr/mails', label: 'Mails' },
    // moteur/mails.ts : les fils dont le dernier message n'est pas d'Aymeric ; sa ronde prévient dans Business
    reply: { context: [
      { label: 'Les mails qui attendent la réponse d’Aymeric (boîte mail de Creator Studio)', url: 'mails:' },
      // moteur/mails.ts : le texte entier des fils nommés dans la demande (à défaut, les 3 plus récents qui attendent)
      { label: 'Le texte entier des mails dont parle Aymeric (boîte mail de Creator Studio)', url: 'mails-complets:' },
    ] },
    grants: [{ tool: 'creator-studio', access: 'ecriture', via: 'api', note: 'boîte mail : propose, n’envoie jamais' }],
    today: 'Sur Claude Haiku depuis le 29/12 : sur Telegram, dans « Demander » et dans News (interview du matin), elle dit quels mails attendent ta réponse et trie les importants (qui traînent depuis 2 jours, alerte dans le sujet Business). Dans Creator Studio, c’est elle qui tient la boîte mail (résumés, brouillons, traductions, dates, note de vidéo).', running: 'appli',
    with: ['contrats'],
  },

  {
    id: 'contrats', name: 'Juriste', role: 'Contrats', kind: 'agent', team: 'business', color: '#e9c46a',
    look: { glasses: { kind: 'carrees', color: '#111827' }, shirt: { color: '#f4f6fb' }, neck: { kind: 'cravate', color: '#7f1d1d' }, shoes: '#3b2416', ring: '#facc15' },
    llm: 'local', internet: false,
    mission: 'Lit les contrats de marque selon tes attentes, prépare les demandes de modification et le TL;DR pour la vidéo.',
    open: { url: 'https://fineprint.lefeyer.fr', label: 'Fine Print' },
    reply: { context: [] },
    grants: [{ tool: 'fineprint', access: 'ecriture', via: 'api' }],
    today: 'Répond en local (Ollama) sur Telegram et dans « Demander ». Dans Fine Print, la lecture des contrats passe encore par Claude.', running: 'appli',
  },
  {
    id: 'deploiement', name: 'Déployeur', role: 'Mises en prod', kind: 'agent', team: 'infra', color: '#7bd88f',
    look: { hat: { kind: 'casquette-envers', color: '#2563eb' }, shirt: { color: '#166534', motif: 'eclair', motifColor: '#fde047' }, shoes: '#ef4444' },
    llm: 'local', internet: true,
    mission: 'Commit, pousse, attend la pipeline Release et redéploie la stack si elle est verte (flux ship).',
    launch: { cwd: '~/Git' },
    grants: [
      { tool: 'github', access: 'ecriture', via: 'api' },
      { tool: 'dockhand', access: 'ecriture', via: 'api' },
    ],
    today: 'Le flux ~/.claude/bin/ship (un script, sans IA), dans chaque session Claude Code, et après chaque modif du Développeur. Rangé en IA locale depuis le 26/12 ; une session ouverte avec lui reste sur Claude.', running: 'session',
    with: ['archiviste', 'developpeur'],
  },
  {
    id: 'mecano', name: 'Sysadmin', role: 'Surveille et répare l’infra', kind: 'agent', team: 'infra', color: '#7bd88f',
    look: { hat: { kind: 'casquette-envers', color: '#ef4444' }, shirt: { color: '#1f2937', motif: 'eclair', motifColor: '#ef4444' }, shoes: '#111827' },
    llm: 'claude-sonnet', internet: true,
    mission: 'Surveille tout (rondes du homelab, du Mac, de Proxmox et des pipelines) et répare : quand sa ronde trouve une stack qui tombe, il lit les logs et la redémarre ou la redéploie lui-même si ça suffit ; sinon il dit précisément quoi faire. En session, il corrige le code ou le compose puis redéploie.',
    launch: { cwd: '~/Git', guard: 'homelab' },
    grants: [
      { tool: 'dockhand', access: 'ecriture', via: 'api', note: 'redémarrer, démarrer, redéployer à ta demande ; jamais arrêter ni supprimer ; stacks vitales interdites' },
      { tool: 'github', access: 'ecriture', via: 'api', note: 'en session : corriger puis ship' },
      { tool: 'proxmox', access: 'ecriture', via: 'api', note: 'tout (administrateur, SSH root sur les 3 nœuds), mais seulement après ton GO sur la tâche Homelab qu’il a préparée' },
      { tool: 'mac-admin', access: 'ecriture', via: 'api', note: 'relancer ou démarrer un service du Mac (Whisper, Ollama, SearXNG…) ; jamais arrêter, jamais le moteur du QG ni Mac admin' },
    ],
    schedules: [{ label: 'Ronde', when: 'toutes les 10 min : un message Telegram si une stack plante, si un service du Mac s’arrête, ou si Proxmox va mal (nœud, VM/LXC arrêtée, stockage ou RAM pleins)' },
      { label: 'Ronde CI', when: 'toutes les 30 min : les GitHub Actions de tous tes dépôts ; une pipeline cassée = un message Telegram et une tâche dans son projet (story « Pipelines en échec »)' }],
    reply: { context: [
      { label: 'Services du Mac (Mac admin)', url: 'http://127.0.0.1:8090/api/services',
        pick: (d: any) => d.map((s: any) => ({ id: s.id, nom: s.name, etat: s.status, repond: s.health?.ok ?? null })) },
      { label: 'Le homelab maintenant (stacks, conteneurs, logs de ce qui va mal, services du Mac par id)', url: 'homelab:' },
      { label: 'Proxmox maintenant (nœuds, VM, LXC et leurs snapshots, stockage, tâches en échec, sauvegardes : jobs, dernières tâches vzdump, fin du log des échecs ; ram/disque/plein en %)', url: 'proxmox-detail:' },
      { label: 'Les nœuds en SSH (paquets à mettre à jour, redémarrage demandé)', url: 'noeuds:' },
    ], actions: 'homelab' },
    running: 'autonome',
    today: 'Fait ses rondes (10 min pour l’infra, 30 min pour les pipelines) ; quand une stack tombe, il tente la réparation tout seul (redémarrage ou redéploiement, jamais une stack vitale, 15 min entre deux relances) et te dit sur Telegram ce qu’il a fait. Répond aussi à « tout va bien ? » et à « répare ».',
    with: ['deploiement', 'developpeur'],
  },
  {
    id: 'chef-tech', name: 'Chef tech', role: 'Mène l’équipe tech', kind: 'chef', team: 'infra', color: '#7bd88f',
    look: { hat: { kind: 'casque-audio', color: '#111827' }, glasses: { kind: 'carrees', color: '#7bd88f' }, shirt: { color: '#0f172a', motif: 'logo', motifColor: '#7bd88f' }, shoes: '#7bd88f' },
    llm: 'claude-sonnet', internet: false,
    mission: 'Chef de la tech : il sait ce que font le Tech lead, le Sysadmin, le Déployeur, l’Archiviste, le Transcripteur et l’Interprète, dit où en sont les chantiers et l’infra, et confie le code au Tech lead. Sur Telegram, sujet « Tech » : il te répond et relaie ce que dit son équipe.',
    reply: { context: [{ label: 'Où en est son équipe maintenant (bulles, chantiers de code, sessions, dernier échange de chacun)', url: 'atelier:' }, { label: 'État du homelab (Dockhand, ce qui va mal)', url: 'homelab:' }], relay: ['developpeur'] },
    grants: [
      { tool: 'dockhand', access: 'lecture', via: 'api', note: 'l’état des stacks ; réparer, c’est le Sysadmin' },
      { tool: 'github', access: 'lecture', via: 'api' },
    ],
    running: 'demande',
    today: 'Répond sur Telegram (sujet « Tech »), dans « Demander » et dans le labo ; passe le code au Tech lead.',
    with: ['developpeur', 'mecano', 'deploiement', 'archiviste', 'transcripteur', 'interprete'],
  },
  {
    id: 'chef-business', name: 'Chef business', role: 'Mène l’équipe business', kind: 'chef', team: 'business', color: '#e9c46a',
    look: { glasses: { kind: 'rondes', color: '#1f2937' }, shirt: { color: '#1f2937', motif: 'rayures', motifColor: '#e9c46a' }, neck: { kind: 'noeud-pap', color: '#e9c46a' }, shoes: '#3b2416' },
    llm: 'claude-sonnet', internet: false,
    mission: 'Chef du business : il sait ce que font l’Analyste, le Comptable, le Juriste, la Secrétaire et le Journaliste, fait le point (chiffres, contrats, mails des marques, newsletter) et dit qui doit s’y mettre. Sur Telegram, sujet « Business » : il te répond et relaie ce que dit son équipe.',
    reply: { context: [{ label: 'Où en est son équipe maintenant (bulles, sessions, dernier échange de chacun)', url: 'atelier:' }] },
    grants: [{ tool: 'creator-studio', access: 'lecture', via: 'mcp' }],
    running: 'demande',
    today: 'Répond sur Telegram (sujet « Business »), dans « Demander » et dans le labo.',
    with: ['analyste', 'comptable', 'contrats', 'secretaire', 'journaliste'],
  },
  {
    id: 'developpeur', name: 'Tech lead', role: 'Mène les chantiers de code', kind: 'agent', team: 'infra', color: '#7bd88f',
    look: { glasses: { kind: 'carrees', color: '#111827' }, hat: { kind: 'casque-audio', color: '#334155' }, shirt: { color: '#3730a3', motif: 'logo', motifColor: '#a5b4fc' }, shoes: '#f8fafc' },
    llm: 'claude-opus', internet: true,
    mission: 'Reçoit les tâches de la Cheffe de projet et les mène au bout dans n’importe quelle appli de ~/Git (le labo compris). Simple : il la fait lui-même. Compliquée ou délicate : il crée autant de développeurs et de testeurs qu’il faut, répartit le travail, relit, vérifie et commite. Puis le Déployeur met en ligne et il prévient la Cheffe de projet, qui fait avancer le board.',
    work: 'code',
    launch: { cwd: '~/Git', guard: 'homelab' },
    grants: [
      { tool: 'github', access: 'ecriture', via: 'scripts', note: 'commit sur main dans le dépôt de l’appli ; la mise en ligne passe par le Déployeur (ship)' },
      { tool: 'qg-aylabs', access: 'ecriture', via: 'fichiers', note: 'le labo et l’annuaire sont des applis comme les autres' },
    ],
    running: 'demande',
    today: 'Sur demande (Telegram, « Demander », le labo, ou la Cheffe de projet qui lui passe la main) : Claude Code mène le chantier dans le dépôt, sous garde-fou, avec ses développeurs et testeurs si besoin ; le labo montre qui travaille. Puis le Déployeur lance ship.',
    with: ['deploiement', 'mecano'],
  },
  {
    id: 'archiviste', name: 'Archiviste', role: 'Mémoire', kind: 'agent', team: 'infra', color: '#7bd88f',
    look: { glasses: { kind: 'rondes', color: '#7c5a2a' }, shirt: { color: '#78350f' }, neck: { kind: 'noeud-pap', color: '#065f46' }, shoes: '#3b2416' },
    llm: 'claude-sonnet', internet: false,
    mission: 'Range la mémoire de l’équipe : fusionne les doublons, corrige ce qui est faux, fait remonter ce qui vaut partout. « Souviens-toi » : il retient tout de suite, le dit à l’agent concerné et ajuste un seuil d’alerte.',
    grants: [{ tool: 'memoire', access: 'ecriture', via: 'fichiers' }],
    schedules: [{ label: 'Consolidation de la mémoire', when: 'chaque dimanche, 20 h' }],
    // « souviens-toi » sur Telegram ou dans « Demander » : il retient sans session (moteur/memoire.ts, bloc memoire)
    reply: { context: [], actions: 'memoire' },
    today: 'Tâche planifiée « Consolidation hebdo de la mémoire » dans l’app Claude ; sur Telegram, « souviens-toi » est retenu tout de suite (notes lues par les agents concernés, seuils d’alerte de la ronde).', running: 'autonome',
    with: ['deploiement'],
  },

  // ─── Maison et perso ───
  {
    id: 'domotique', name: 'Chef maison', role: 'Mène l’équipe maison', kind: 'chef', team: 'maison', color: '#ffd166',
    look: { hat: { kind: 'casquette', color: '#0ea5e9' }, shirt: { color: '#1f2937', motif: 'eclair', motifColor: '#ffd166' }, shoes: '#0ea5e9' },
    llm: 'claude-sonnet', internet: false,
    mission: 'Chef de la maison : il coordonne son équipe (le Domoticien pour la domotique, Ayko, le Cuisinier, le Stagiaire et le Coach), répartit les demandes et parle pour eux. Il ne touche plus lui-même à Home Assistant : c’est le Domoticien. Sur Telegram, sujet « Maison ».',
    launch: { cwd: '~/Git/qg-aylabs/agents/domotique' },
    reply: { context: [{ label: 'Où en est son équipe maintenant (bulles, sessions, dernier échange de chacun)', url: 'atelier:' }] },
    grants: [],
    today: 'Coordonne l’équipe maison ; la domotique passe par le Domoticien.', running: 'session',
    with: ['domoticien', 'ayko', 'cuisinier', 'intendant', 'coach'],
  },
  {
    id: 'domoticien', name: 'Domoticien', role: 'Domotique et Home Assistant', kind: 'agent', team: 'maison', color: '#0ea5e9',
    look: { hat: { kind: 'casque-audio', color: '#0ea5e9' }, glasses: { kind: 'carrees', color: '#111827' }, shirt: { color: '#0c4a6e', motif: 'eclair', motifColor: '#ffd166' }, shoes: '#ffd166' },
    // sur Claude depuis le 2026-12-22 (choix d'Aymeric : qwen3 en local mettait 6 min et se perdait) ; avant, tout en local (2026-12-20)
    llm: 'claude-sonnet', internet: false,
    mission: 'Le domoticien de la maison : Home Assistant (lumières, chauffage, scènes, automatisations, appareils hors ligne, batteries), afficheurs AWTRIX et puces NFC. Caméras jamais. Le Chef maison lui passe les demandes.',
    // le moteur du Mac lance `claude -p` avec ha-mcp pour seul serveur MCP et cette liste d'outils (moteur/maison.ts, claudeMcpArgs)
    reply: { context: [], mcp: { server: 'home-assistant', tools: [
      // lire (seulement l'essentiel des outils de ha-mcp ; le guide des bonnes pratiques est ajouté d'office)
      'ha_search', 'ha_get_state', 'ha_get_entity', 'ha_get_overview', 'ha_get_history', 'ha_list_floors_areas', 'ha_eval_template',
      'ha_get_device', 'ha_config_get_automation', 'ha_config_get_script', 'ha_config_get_scene', 'ha_get_automation_traces',
      // lire aussi (23/12, noms et readOnlyHint vérifiés dans ha-mcp 9.5.0) : journaux (logbook, system_log, error_log, add-ons),
      // intégrations et leurs entrées (Reolink, Matter, Alarmo), helpers, santé du système ; les mises à jour = entités update.*
      'ha_get_logs', 'ha_get_integration', 'ha_config_list_helpers', 'ha_get_system_health',
      // agir (absents tant que ha-mcp est réglé en lecture seule)
      'ha_call_service', 'ha_bulk_control', 'ha_config_set_automation', 'ha_config_set_script', 'ha_config_set_scene',
      // dashboards, lire et modifier (accord d'Aymeric, 02/01/2027) ; supprimer un dashboard ou une ressource reste interdit
      'ha_config_get_dashboard', 'ha_config_set_dashboard',
    ], params: {
      ha_search: ['query', 'domain_filter', 'area_filter', 'limit'],
      ha_get_state: ['entity_id'],
      ha_get_history: ['entity_ids', 'start_time', 'end_time', 'period', 'summary'],
      ha_get_overview: ['domains', 'detail_level'],
      ha_get_entity: ['entity_id'],
    } } },
    grants: [
      { tool: 'home-assistant', access: 'ecriture', via: 'mcp', note: 'ha-mcp donné à Claude par le moteur du Mac (MCP_HOME_ASSISTANT_URL) ; jamais supprimer, jamais les caméras' },
      { tool: 'awtrix', access: 'ecriture', via: 'mcp', note: 'par Home Assistant' },
      { tool: 'nfc', access: 'ecriture', via: 'mcp', note: 'par Home Assistant' },
    ],
    schedules: [
      { label: 'Ronde', when: 'toutes les 30 min, sans IA : fuite d’eau, fumée, gaz, monoxyde, alarme déclenchée, batteries < 20 % ; alerte sur Telegram' },
      { label: 'Mises à jour HACS', when: 'chaque jour à 7 h : installe les mises à jour du marketplace (HACS), jamais Core, OS, add-ons ni firmwares ; un mot sur Telegram s’il a mis à jour quelque chose' },
    ],
    today: 'Tourne sur Claude (Sonnet) depuis le 22/12 : il lit et pilote Home Assistant par ha-mcp, ses lectures passent donc par le cloud. La météo du podcast reste en local. Ta demande vaut accord ; il demande si c’est ambigu. Ronde toutes les 30 min (fuite d’eau, fumée, gaz, monoxyde, alarme déclenchée : alerte tout de suite ; batteries < 20 %), alerte sur Telegram. Il lit aussi la météo du podcast et fait le bilan maison de News.', running: 'demande',
    with: ['domotique', 'ayko'],
  },
  {
    id: 'coach', name: 'Coach', role: 'Coach sportif', kind: 'agent', team: 'maison', color: '#34d399',
    look: { hat: { kind: 'casquette', color: '#ef4444' }, shirt: { color: '#ef4444', motif: 'coeur', motifColor: '#f4f6fb' }, neck: { kind: 'collier', color: '#d1d5db' }, shoes: '#f4f6fb' },
    llm: 'local', internet: false,
    mission: 'Lit toutes tes données de santé (bague, sorties, sommeil, alimentation, poids) et te conseille : entraînement, récupération, objectifs.',
    // plus de session Claude Code : elle enverrait tes données de santé au cloud (décision du 2026-12-21)
    reply: { context: [{ label: 'Health, 30 derniers jours', url: 'https://health.lefeyer.fr/api/ai/context?days=30' }] },
    grants: [{ tool: 'health', access: 'lecture', via: 'api', note: 'toutes tes données (/api/ai/context) ; lecture seule' }],
    today: 'Tourne uniquement en local (Ollama) : sur Telegram et dans « Demander », il lit Health sur 30 jours et te conseille ; tes données de santé ne partent jamais dans le cloud (plus de session Claude Code). Health fait aussi ses propres analyses IA.', running: 'demande',
  },
  {
    id: 'transcripteur', name: 'Transcripteur', role: 'La voix en texte', kind: 'agent', team: 'infra', color: '#38bdf8',
    look: { hat: { kind: 'casque-audio', color: '#0f172a' }, glasses: { kind: 'rondes', color: '#0f172a' }, shirt: { color: '#0e7490' }, shoes: '#f4f6fb' },
    llm: 'whisper', internet: false,
    mission: 'Écoute et écrit : tes dictées du brainstorming, et demain tout ce que tu dis à Ayko.',
    grants: [{ tool: 'whisper', access: 'ecriture', via: 'api', note: 'service whisper.cpp du Mac, géré par Mac admin' }],
    today: 'Whisper tourne sur le Mac (port 8000) ; le relais du brainstorming s’en sert déjà.', running: 'autonome',
    with: ['scenariste', 'ayko'],
  },
  {
    id: 'interprete', name: 'Interprète', role: 'Le texte en voix', kind: 'agent', team: 'infra', color: '#f472b6',
    look: { hat: { kind: 'beret', color: '#be185d' }, shirt: { color: '#1f2937', motif: 'coeur', motifColor: '#f472b6' }, neck: { kind: 'noeud-pap', color: '#f472b6' }, shoes: '#be185d' },
    llm: 'voix', internet: false,
    mission: 'Donne une voix aux agents : chaque matin, il enregistre le daily (une voix Piper par agent, phrase par phrase) avant que l’Animateur le monte ; demain, il lira aussi les réponses d’Ayko.',
    grants: [
      { tool: 'piper', access: 'ecriture', via: 'api', note: 'service Piper du Mac (port 8010), géré par Mac admin' },
      { tool: 'ayko', access: 'ecriture', via: 'a-faire', note: 'emplacement « tts » d’Ayko, encore factice' },
    ],
    today: 'Piper tourne sur le Mac (port 8010) : il enregistre les voix du daily, et il est assis à la réunion.', running: 'autonome',
    with: ['journaliste', 'animations', 'ayko'],
  },

  // ─── Rôles proposés : à brancher plus tard (ils dorment dans le labo) ───
  {
    id: 'chef-loisirs', name: 'Chef loisirs', role: 'Mène l’équipe loisirs', kind: 'chef', team: 'loisirs', color: '#a855f7',
    look: { hat: { kind: 'bonnet', color: '#a855f7' }, glasses: { kind: 'soleil', color: '#111827' }, shirt: { color: '#1e1b4b', motif: 'coeur', motifColor: '#f472b6' }, shoes: '#a855f7' },
    llm: 'local', internet: false,
    mission: 'Chef des loisirs : films et séries (Vidéothécaire), veille gaming, animes et sorties (Éclaireur), voyages (Voyagiste). Il te dit quoi regarder, jouer ou préparer, et fait travailler le bon agent. Sur Telegram, sujet « Loisirs ».',
    reply: { context: [{ label: 'Où en est son équipe maintenant (bulles, sessions, dernier échange de chacun)', url: 'atelier:' }] },
    grants: [{ tool: 'interrail', access: 'lecture', via: 'fichiers' }],
    running: 'demande',
    today: 'Répond en local (Ollama) sur Telegram (sujet « Loisirs »), dans « Demander » et dans le labo.',
    with: ['videothecaire', 'eclaireur', 'voyagiste'],
  },
  {
    id: 'eclaireur', name: 'Éclaireur', role: 'Veille gaming, animes, sorties', kind: 'agent', team: 'loisirs', color: '#a855f7',
    look: { hat: { kind: 'casque-audio', color: '#a855f7' }, shirt: { color: '#111827', motif: 'eclair', motifColor: '#a855f7' }, shoes: '#f472b6' },
    llm: 'local', internet: true,
    mission: 'Fait la veille de tes loisirs : sorties de jeux vidéo, patchs et annonces, saisons d’animes et de mangas, séries attendues. Il te fait un point quand tu le demandes et te signale ce qui sort cette semaine.',
    launch: { cwd: '~/Git/qg-aylabs/agents/eclaireur' },
    reply: { context: [] },
    grants: [{ tool: 'searxng', access: 'lecture', via: 'api', note: 'en session : recherche web sans pistage' }],
    today: 'Répond en local (Ollama) de ce qu’il sait ; une vraie veille sur le web se fait en session, qui reste sur Claude.', running: 'session',
    with: ['videothecaire', 'journaliste'],
  },
  {
    id: 'voyagiste', name: 'Voyagiste', role: 'Prépare tes voyages', kind: 'agent', team: 'loisirs', color: '#a855f7',
    look: { hat: { kind: 'chapeau', color: '#d97706' }, glasses: { kind: 'soleil', color: '#111827' }, shirt: { color: '#0e7490', motif: 'uni' }, neck: { kind: 'echarpe', color: '#f59e0b' }, shoes: '#78350f' },
    llm: 'local', internet: true,
    mission: 'Prépare tes voyages : itinéraire, trains (Interrail), étapes, hébergements à regarder, budget et liste de choses à ne pas oublier. Il ne réserve et ne paie jamais rien : il te prépare tout, c’est toi qui réserves.',
    launch: { cwd: '~/Git/qg-aylabs/agents/voyagiste' },
    reply: { context: [] },
    grants: [
      { tool: 'interrail', access: 'lecture', via: 'fichiers', note: 'l’itinéraire du voyage en cours' },
      { tool: 'searxng', access: 'lecture', via: 'api', note: 'en session' },
    ],
    today: 'Répond en local (Ollama) de ce qu’il sait ; un vrai voyage se prépare en session (recherches web, Interrail planner), qui reste sur Claude.', running: 'session',
    with: ['intendant'],
  },
  {
    id: 'videothecaire', name: 'Vidéothécaire', role: 'Plex, films et séries', kind: 'agent', team: 'loisirs', color: '#e5a00d',
    look: { glasses: { kind: 'soleil', color: '#111827' }, shirt: { color: '#111827', motif: 'rayures', motifColor: '#e5a00d' }, shoes: '#e5a00d' },
    llm: 'claude-haiku', internet: true,
    mission: 'Quand tu finis un film sur Plex, te demande ta note sur 10 dans Telegram (Loisirs) et la range dans Watched. Plus tard : les sorties (Radarr, Sonarr).',
    grants: [
      { tool: 'watched', access: 'ecriture', via: 'api', note: 'Watched prévient le QG à chaque film fini (webhook Plex) ; la note choisie sur Telegram repart vers Watched par le QG' },
      { tool: 'plex', access: 'lecture', via: 'api', note: 'webhook media.scrobble de Plex vers Watched (pas d’accès direct à l’API Plex)' },
      { tool: 'radarr', access: 'ecriture', via: 'a-faire', note: 'API Radarr : ajouter, file d’attente' },
      { tool: 'sonarr', access: 'ecriture', via: 'a-faire', note: 'API Sonarr : ajouter, épisodes à venir' },
    ],
    today: 'Demande la note de chaque film fini sur Plex (boutons 1 à 10 dans Loisirs), sans IA : c’est le moteur qui envoie le message. Radarr et Sonarr restent à brancher.',
    running: 'autonome',
  },
  {
    id: 'bibliothecaire', name: 'Bibliothécaire', role: 'Livres et lectures', kind: 'agent', team: 'loisirs', color: '#8d6e63',
    look: { glasses: { kind: 'rondes', color: '#3b2416' }, shirt: { color: '#f5efe0', motif: 'uni' }, neck: { kind: 'echarpe', color: '#8d6e63' }, shoes: '#3b2416' },
    llm: 'local', internet: false,
    mission: 'Ton ami lecteur dans Books : après un chapitre, il écoute ce que tu en as retenu, te relance d’une question, puis le résume (TL;DR et points clés). Il répond à tes questions sur tout ce que tu as lu, en citant tes notes, et te relance le soir quand un livre en cours dort depuis quelques jours.',
    open: { url: 'https://books.lefeyer.fr', label: 'Books' },
    grants: [
      { tool: 'books', access: 'ecriture', via: 'api', note: 'Books lui confie la discussion, les résumés et les questions (POST /api/agent/bibliothecaire du QG) ; le moteur lit les livres en cours pour la relance du soir' },
    ],
    schedules: [{ label: 'Relance de lecture', when: 'chaque soir à 20 h 30 dans Loisirs, pour un livre en cours sans nouvelles depuis 3 jours (une fois tous les 3 jours au plus par livre)' }],
    today: 'Vit dans Books, en local (Ollama) depuis le 26/12, rien ne part dans le cloud : discussion à la voix après chaque chapitre, résumés, questions sur toute ta bibliothèque. Le soir, le moteur te relance sur Telegram (Loisirs) pour un livre qui dort, sans IA.',
    running: 'appli',
    with: ['videothecaire'],
  },
  {
    id: 'cuisinier', name: 'Cuisinier', role: 'Repas et courses', kind: 'agent', team: 'maison', color: '#f48fb1',
    look: { hat: { kind: 'bonnet', color: '#f4f6fb' }, shirt: { color: '#f4f6fb' }, neck: { kind: 'echarpe', color: '#ef4444' }, shoes: '#1f2937' },
    llm: 'local', internet: false,
    mission: 'Te dit ce qu’on mange, repère les repas pas encore prévus, propose des idées tirées de tes recettes Bonap et modifie le planning quand tu le demandes (inverser, décaler, ajouter un repas).',
    grants: [
      { tool: 'mealie', access: 'ecriture', via: 'api', note: 'lit le planning et les recettes ; déplace, change ou ajoute un repas planifié ; jamais supprimer (jeton de Bonap, sur le Mac)' },
    ],
    reply: { context: [
      { label: 'Repas prévus cette semaine (Bonap)', url: 'mealie:/api/households/mealplans?start_date={today}&end_date={in:7}&perPage=100',
        pick: (d: any) => (d.items ?? []).map((i: any) => ({ id: i.id, date: i.date, repas: i.entryType, plat: i.recipe?.name ?? i.title })) },
      { label: 'Tes recettes (Bonap)', url: 'mealie:/api/recipes?perPage=400&orderBy=name',
        pick: (d: any) => (d.items ?? []).map((r: any) => r.name) },
    ], actions: 'repas' },
    running: 'demande',
    today: 'Tourne en local (Ollama). Répond sur Telegram et dans « Demander » : lit ton planning de repas et tes recettes dans Bonap, et le modifie quand tu le demandes (jamais de suppression).',
    with: ['coach'],
  },
  {
    id: 'intendant', name: 'Stagiaire', role: 'Proches, cadeaux, tâches', kind: 'agent', team: 'maison', color: '#b39ddb',
    look: { glasses: { kind: 'carrees', color: '#4c1d95' }, shirt: { color: '#ede9fe' }, neck: { kind: 'cravate', color: '#4c1d95' }, shoes: '#111827' },
    llm: 'local', internet: false,
    mission: 'Organise ta vie et te remet sur le droit chemin : te dit ce que tu as à faire et ce qui remplit ta journée (ton agenda et le planning de Creator Studio), pose, renomme, déplace ou supprime tes rendez-vous dans ton agenda à ta demande (resto, appel, médecin), organise ton planning (place tes tâches Todo à une heure, déplace ou pose des créneaux de travail), ajoute, modifie et coche tes tâches dans Todo, note tes visites et nouvelles dans People, et te relance sur ce qui traîne (tâches en retard, produits reçus sans vidéo, proches pas vus depuis longtemps, anniversaires). Point du matin sur Telegram.',
    grants: [
      { tool: 'todo', access: 'ecriture', via: 'api', note: 'lire, ajouter, modifier, cocher ; jamais supprimer' },
      { tool: 'creator-studio', access: 'lecture', via: 'api', note: 'ton agenda (pose, renomme, déplace ou supprime un rendez-vous perso ou couple, seulement à ta demande) ; organise le planning (heure des tâches Todo, créneaux de travail) ; produits reçus sans vidéo' },
      { tool: 'people', access: 'ecriture', via: 'api', note: 'lit tes proches (visites, anniversaires, notes) ; note et modifie des visites ; jamais supprimer' },
    ],
    reply: { context: [
      AGENDA,
      PROCHES,
      { label: 'Tes tâches ouvertes (Todo)', url: 'https://todo.lefeyer.fr/api/tasks?status=open&limit=300' },
      { label: 'Produits reçus sans vidéo (Creator Studio), du plus ancien au plus récent', url: 'https://aylabs-creator-studio.lefeyer.fr/api/products',
        pick: (d: any) => d.filter((p: any) => !p.videoId && p.productionStatus !== 'done')
          .sort((a: any, b: any) => String(a.receivedAt ?? a.createdAt).localeCompare(String(b.receivedAt ?? b.createdAt)))
          .map((p: any) => ({ produit: p.name, marque: p.brandName, statut: p.status, recuLe: p.receivedAt, demandeLe: p.requestedAt, echeance: p.deadline, production: p.productionTitle ? `${p.productionTitle} (${p.productionStatus})` : null, notes: p.notes ? String(p.notes).slice(0, 200) : null })) },
    ], actions: 'todo' },
    running: 'demande',
    schedules: [{ label: 'Point du matin', when: 'chaque jour à 9 h sur Telegram : le programme du jour et une chose qui traîne' }],
    today: 'Tourne en local (Ollama) : tes tâches, ton agenda et tes proches ne partent pas dans le cloud. Répond sur Telegram et dans « Demander » ; ajoute, modifie et coche tes tâches dans Todo ; pose tes rendez-vous dans ton agenda et organise ton planning dans Creator Studio ; lit tes proches et note tes visites dans People ; point du matin à 9 h.',
  },
  {
    id: 'diffuseur', name: 'Diffuseur', role: 'Calendrier des sorties et diffusion', kind: 'agent', team: 'video', color: '#f0782f',
    look: { hat: { kind: 'casquette-envers', color: '#f0782f' }, shirt: { color: '#f4f6fb', motif: 'logo', motifColor: '#398fba' }, shoes: '#398fba' },
    llm: 'local', internet: false,
    mission: 'Tient le calendrier des sorties : la prochaine vidéo, ce qui sort quand, les vidéos en cours et leurs dates prévues, les shorts et les posts programmés. Gère la diffusion (shorts YouTube, Instagram, TikTok, relais Discord, linktree), toujours avec ta confirmation avant de publier.',
    grants: [
      { tool: 'creator-studio', access: 'lecture', via: 'api', note: 'calendrier des vidéos (productions), planning (créneaux de travail, agenda) et brouillons de posts ; la publication reste dans Creator Studio' },
    ],
    reply: { context: [
      { label: 'Posts prévus et en brouillon (Creator Studio ; heures de Paris). « etat » dit tout : un post programmé part TOUT SEUL, Instagram compris, Aymeric n’a rien à faire ; un post publié est bien parti', url: 'https://aylabs-creator-studio.lefeyer.fr/api/post-drafts',
        pick: (d: any) => d.filter((p: any) => !p.archivedAt && (!p.plannedDate || p.plannedDate >= new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)))
          .sort((a: any, b: any) => String(a.plannedDate ?? '9').localeCompare(String(b.plannedDate ?? '9'))).slice(0, 40)
          .map((p: any) => ({ titre: p.title, texte: String(p.description ?? '').slice(0, 300), prevu: p.plannedDate, plateformes: p.platforms, etat: etatPost(p) })) },
      PLANNING,
      AGENDA,
    ] },
    running: 'demande',
    today: 'Répond en local (Ollama) sur Telegram, dans « Demander » et dans le labo : la prochaine sortie, le calendrier des vidéos et des posts, textes et légendes de posts. Il ne publie rien : la publication reste dans Creator Studio.',
    with: ['referenceur'],
  },
  {
    id: 'analyste', name: 'Analyste', role: 'Analyse business', kind: 'agent', team: 'business', color: '#e9c46a',
    look: { glasses: { kind: 'rondes', color: '#111827' }, shirt: { color: '#1e3a8a', motif: 'rayures', motifColor: '#93c5fd' }, shoes: '#f4f6fb' },
    llm: 'local', internet: false,
    mission: 'Analyse tout le business de la chaîne : audience, ce que rapporte chaque vidéo (AdSense, sponsos, affiliation, produits), marques et contrats (ce qu’ils rapportent, ce qui reste à encaisser). Te dit ce qui marche, ce qui rapporte, et où mettre ton temps. Le calendrier des sorties (prochaine vidéo, ce qui sort quand), c’est le Diffuseur.',
    grants: [{ tool: 'creator-studio', access: 'lecture', via: 'api', note: 'stats, revenus par vidéo, sponsos, marques, produits' }],
    reply: { context: [
      // tout en euros, comme pour le Comptable : en local, il lisait mal les centimes (le 28/12, Kaspersky annoncé à 900 € au daily au lieu de 400 €)
      { label: 'Les 30 derniers jours (audience et argent, Creator Studio ; montants en euros)', url: 'https://aylabs-creator-studio.lefeyer.fr/api/analytics?from={ago:30}&to={today}&granularity=week',
        pick: (d: any) => euros({
          totaux: d.totals, periodePrecedente: d.previousTotals, parChaine: d.byChannel, parSemaine: d.series,
          videos: [...(d.videoPerformance ?? [])].sort((a: any, b: any) => (b.periodViews ?? 0) - (a.periodViews ?? 0)).slice(0, 30)
            .map((v: any) => ({ titre: v.title, chaine: v.channelName, sortie: v.date, vues: v.views, vuesPeriode: v.periodViews, heures: v.periodWatchHours, abonnes: v.periodSubscribersGained, likes: v.likes, commentaires: v.comments, adsenseCents: v.adsenseCents, cashCents: v.manualCashCents, natureCents: v.inKindCents, depensesCents: v.expenseCents })),
        }) },
      { label: 'Depuis janvier, mois par mois, et ce que rapporte chaque vidéo (montants en euros)', url: 'https://aylabs-creator-studio.lefeyer.fr/api/analytics?from={yearStart}&to={today}&granularity=month',
        pick: (d: any) => euros({
          totaux: d.totals, anneePrecedente: d.previousTotals, parMois: d.series, parCategorie: d.byCategory, depensesParCategorie: d.byExpenseCategory,
          videos: [...(d.catalogPerformance ?? [])]
            .map((v: any) => ({ titre: v.title, sortie: v.date, vues: v.views, heures: v.watchHours, abonnes: v.subscribersGained, adsenseCents: v.adsenseCents, cashCents: v.manualCashCents, natureCents: v.inKindCents, depensesCents: v.expenseCents }))
            .sort((a: any, b: any) => (b.adsenseCents + b.cashCents + b.natureCents) - (a.adsenseCents + a.cashCents + a.natureCents) || b.vues - a.vues).slice(0, 60),
        }) },
      { label: 'Sponsos et contrats, un par ligne (montant en euros, celui du contrat : ne les additionne pas)', url: 'https://aylabs-creator-studio.lefeyer.fr/api/sponsorships',
        pick: (d: any) => euros(d.map((s: any) => ({ sponso: s.label, marque: s.brandName, montantCents: s.amountCents, statut: s.status, echeance: s.deadline, paye: s.paidAt, video: s.videoTitle ?? s.productionTitle, produits: s.productsCount, valeurProduitsCents: s.productsValueCents, exigences: s.requirements ? String(s.requirements).slice(0, 300) : null }))) },
      { label: 'Produits reçus des marques (valeur en euros)', url: 'https://aylabs-creator-studio.lefeyer.fr/api/products',
        pick: (d: any) => euros(d.map((p: any) => ({ produit: p.name, marque: p.brandName, valeurCents: p.valueCents, statut: p.status, recuLe: p.receivedAt, echeance: p.deadline, video: p.videoTitle ?? (p.productionTitle ? `${p.productionTitle} (${p.productionStatus})` : null) }))) },
      // moteur/aynalytics.ts : tous les sites suivis, en lecture seule (éteint tant que les jetons manquent sur le Mac)
      { label: 'Trafic de tous tes sites (Aynalytics, 30 derniers jours : visites, sites, pages, sources, pays, engagement)', url: 'aynalytics:' },
    ], relay: ['developpeur', 'comptable'] },
    running: 'demande',
    today: 'Répond en local (Ollama) sur Telegram et dans « Demander » : audience, revenus par vidéo, sponsos, marques et produits (Creator Studio), trafic des sites (Aynalytics, dès que ses jetons sont réglés).',
    with: ['comptable', 'contrats', 'referenceur'],
  },
  {
    id: 'chef-projet', name: 'Cheffe de projet', role: 'Projets et tâches à dépiler', kind: 'chef', team: 'projets', color: '#7bd88f',
    look: { glasses: { kind: 'carrees', color: '#0f172a' }, shirt: { color: '#14532d', motif: 'rayures', motifColor: '#86efac' }, neck: { kind: 'collier', color: '#f9a8d4' }, shoes: '#3b2416' },
    llm: 'claude-sonnet', internet: false,
    mission: 'Tient l’appli Projets : note tes idées dans le bon projet (« note pour le labo : … », « mets ça dans les tâches »), les range dans une story, les date (elles partent alors dans Todo), change leur statut, et fait le point sur ce qui reste par projet. Pour FAIRE les tâches d’un projet (« dépile les tâches du labo »), elle passe la main : au Tech lead pour le code, au Sysadmin pour le homelab (Proxmox, sauvegardes, stacks).',
    grants: [{ tool: 'projets', access: 'ecriture', via: 'api', note: 'noter, ranger, dater, changer le statut ; jamais supprimer' }],
    reply: { context: [{ label: 'Les projets et leurs tâches ouvertes (appli Projets)', url: 'projets:' }], actions: 'projets', relay: ['developpeur', 'mecano', 'domoticien'] },
    running: 'demande',
    today: 'Répond sur Telegram, dans « Demander » et dans le labo : note, range, date et fait le point dans Projets ; passe la main au Tech lead pour les tâches de code, au Sysadmin pour celles du homelab (projet Homelab, infra).',
    with: ['developpeur', 'mecano', 'intendant', 'analyste'],
  },
  {
    id: 'comptable', name: 'Comptable', role: 'Revenus et dépenses', kind: 'agent', team: 'business', color: '#e9c46a',
    look: { glasses: { kind: 'carrees', color: '#111827' }, shirt: { color: '#f4f6fb' }, neck: { kind: 'noeud-pap', color: '#b45309' }, shoes: '#3b2416', ring: '#facc15' },
    llm: 'local', internet: false,
    mission: 'Suit le chiffre d’affaires de la chaîne (sponsos, affiliations, plateformes), les dépenses et ce qui reste à facturer ou à encaisser.',
    grants: [{ tool: 'creator-studio', access: 'lecture', via: 'api', note: 'chiffre d’affaires, dépenses, sponsos' }],
    reply: { context: [
      // Creator Studio compte en centimes : tout passe en euros avant d'arriver au Comptable (le 23/12, qwen3 lisait
      // 40000 centimes comme 40 000 €, Kaspersky au lieu de 400 €)
      { label: 'Argent de l’année, mois par mois (Creator Studio, montants en euros)', url: 'https://aylabs-creator-studio.lefeyer.fr/api/analytics?from={yearStart}&to={today}&granularity=month',
        pick: (d: any) => euros({ totaux: d.totals, anneePrecedente: d.previousTotals, parMois: d.series, parCategorie: d.byCategory, depensesParCategorie: d.byExpenseCategory, parChaine: d.byChannel }) },
      { label: 'Sponsos (montants en euros)', url: 'https://aylabs-creator-studio.lefeyer.fr/api/sponsorships',
        pick: (d: any) => euros(d.map((s: any) => ({ sponso: s.label, montantCents: s.amountCents, statut: s.status, echeance: s.deadline, paye: s.paidAt }))) },
      // moteur/compta.ts : la synthèse de Money (grand livre d'Indy déposé par Aymeric chaque semaine, montants en euros)
      { label: 'Synthèse de Money : le grand livre d’Indy déposé par Aymeric chaque semaine (montants en euros)', url: 'compta:' },
    ] },
    running: 'demande',
    today: 'Tourne en local (Ollama) : tes chiffres ne partent pas dans le cloud. Répond sur Telegram et dans « Demander » à partir de Creator Studio et des exports d’Indy et de PayPal (lecture seule) ; le lundi, une tâche Todo s’il manque l’export de la semaine.',
    with: ['secretaire', 'contrats'],
  },
  {
    id: 'ameliorateur', name: 'Améliorateur', role: 'Tes retours sur l’équipe', kind: 'agent', team: 'projets', color: '#38bdf8',
    look: { glasses: { kind: 'rondes', color: '#0f172a' }, shirt: { color: '#0c4a6e', motif: 'eclair', motifColor: '#7dd3fc' }, neck: { kind: 'echarpe', color: '#f59e0b' }, shoes: '#1f2937' },
    llm: 'claude-opus', internet: false,
    mission: 'Relit tous tes échanges avec les agents (labo, « Demander », Telegram). Quand une réponse ne te plaît pas, te paraît bizarre, ou que tu aurais préféré autre chose (« j’aurais préféré que… », « pourquoi il a fait ça ? », « fais attention à… »), c’est à lui qu’il faut le dire : il retrouve l’échange, explique ce qui a coincé et fait noter la correction en tâche par la Cheffe de projet. De lui-même, toutes les heures, il relit les nouveaux échanges, repère les freins et te propose des améliorations dans la story « Suggestions d’amélioration » ; chaque soir, récap et analyse de toute la journée. Il surveille aussi comment les agents en IA locale s’en sortent (lenteur, échecs, réponses à côté) et propose d’en repasser un sur Claude s’il galère.',
    grants: [
      { tool: 'qg-aylabs', access: 'lecture', via: 'api', note: 'tous les échanges avec les agents, les 5 derniers en entier' },
      { tool: 'projets', access: 'ecriture', via: 'api', note: 'par la Cheffe de projet : ajoute des tâches au QG ; jamais de suppression' },
    ],
    reply: { context: [
      { label: 'Les échanges d’Aymeric avec les agents : tous ceux du jour, et au moins les 5 derniers en entier (heure de Paris)', url: 'echanges:' },
      { label: 'Les projets et leurs tâches ouvertes (appli Projets)', url: 'projets:' },
      { label: 'Ce qui a changé dans les applis ces 2 derniers jours (commits) : ne propose pas ce qui vient d’être fait', url: 'changements:' },
      { label: 'Comment les agents en IA locale s’en sortent (7 derniers jours : réponses, échecs, durées, outils en erreur ; jamais le contenu)', url: 'ia-locale:' },
    ], actions: 'projets' },
    running: 'demande',
    schedules: [
      { label: 'Ronde', when: 'toutes les heures de 8 h à 22 h, s’il y a eu des échanges : suggestions dans Projets, un mot sur Telegram s’il en a fait noter' },
      { label: 'Récap du soir', when: 'chaque jour à 22 h sur Telegram : ce qu’il a fait noter, l’analyse de la journée, ses suggestions' },
    ],
    today: 'Répond sur Telegram, dans « Demander » et dans le labo à tes retours sur les agents ; fait noter les corrections par la Cheffe de projet ; récap et analyse chaque soir à 22 h, avec un point sur l’IA locale (qui galère, qui repasser sur Claude).',
    with: ['chef-projet', 'standard', 'developpeur'],
  },
  {
    id: 'journaliste', name: 'Journaliste', role: 'La newsletter du QG', kind: 'agent', team: 'business', color: '#f5b14c',
    look: { hat: { kind: 'chapeau', color: '#3f2a14' }, glasses: { kind: 'rondes', color: '#111827' }, shirt: { color: '#f4f6fb', motif: 'eclair', motifColor: '#f5b14c' }, neck: { kind: 'noeud-pap', color: '#b91c1c' }, shoes: '#3f2a14' },
    llm: 'claude-opus', internet: true,
    mission: 'Chaque matin, il passe voir chaque agent (sa journée d’hier, ses chiffres, ce qui mérite d’être relevé), relit tes échanges et les commits de la veille, fait un peu de veille, et publie dans News un récap bref. Selon le jour (réglages de News), il ajoute un dossier : bilan de la semaine, rapport approfondi du Coach, veille impression 3D, homelab ou domotique, grand bilan de la maison. La nuit, il regarde quelques vidéos YouTube récentes sur les thèmes AyLabs et publie dans l’onglet « Vidéos » de News ce qui les fait marcher.',
    grants: [
      { tool: 'news', access: 'ecriture', via: 'api', note: 'publie les éditions et les analyses de vidéos (/api/agent/*, jeton NEWS_TOKEN) ; lit les réglages (quel sujet quel jour) et le plan de la veille vidéo (vidéos demandées, exclusions)' },
      { tool: 'qg-aylabs', access: 'lecture', via: 'api', note: 'les échanges de la veille et de la semaine' },
    ],
    reply: { context: [
      { label: 'Tes derniers numéros de News (quotidiens et dossiers)', url: 'news:' },
    ] },
    running: 'demande',
    schedules: [
      { label: 'Édition du matin', when: 'chaque jour à l’heure réglée dans News (7 h par défaut) : réunion des chefs (chacun fait d’abord le tour de son équipe), récap de la veille, petite veille ; un mot sur Telegram avec le lien' },
      { label: 'Dossier du jour', when: 'le jour choisi dans les réglages de News : semaine (lundi), Coach (mardi), impression 3D (mercredi), homelab (jeudi), domotique (vendredi), maison (dimanche)' },
      { label: 'Veille vidéo', when: 'chaque nuit à l’heure réglée dans News (minuit par défaut) : 3 vidéos YouTube récentes sur les thèmes AyLabs, lues dans un navigateur (stats publiques, commentaires, transcription ; sans clé API ni image), plafond de coût par nuit ; aussi « Lancer la veille maintenant » et les vidéos collées dans l’onglet, dans les 5 min' },
    ],
    today: 'Publie l’édition du matin dans News et le dossier du jour ; répond sur Telegram et dans « Demander » sur ce qu’il a publié.',
    with: ['coach', 'mecano', 'analyste', 'ameliorateur'],
  },
];
