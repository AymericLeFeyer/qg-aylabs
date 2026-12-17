# AI Labs — contexte pour Claude

Annuaire de l'équipe d'agents IA d'Aymeric (décisions dans la mémoire globale, `ailabs.md` ; ex-« Ayquipe », renommé le 2026-12-17).
Étape 1 livrée : organigramme, fiches, accès, outils, en lecture ; seuls le nom et la phrase des agents se changent.

## Où tourne quoi
- Ce site : stack Dockhand `ailabs` sur le homelab, port hôte **3280**, volume `ailabs-data` (SQLite : noms choisis).
- Toute l'IA (étape 2 et suivantes) tourne sur le **Mac** ; le site ne fait que l'annuaire et l'affichage.
- Ayko = porte d'entrée vocale, il parlera à AI Labs par MCP (étape 4).

## Modèle
- `shared/team.ts` : `TOOLS` (outils, machine, port sondé, MCP oui/prévu/non) et `AGENTS` (id fixe, nom par défaut, chef, modèle, internet, accès `grants`, mémoire, tâches, collègues, `running`).
- `shared/org.ts` : état calculé (`stateOf` : `running` l'emporte, sinon un accès `via: 'a-faire'` → à outiller), noms choisis (`withOverrides`), `checkTeam` (cohérence, testée).
- **L'id d'un agent ne change jamais** : droits, mémoire, historique, coûts s'y rattachent. Le nom affiché vient de la table `agent_names` (`PUT /api/agents/:id`, `name`/`phrase`, `null` = défaut).
- Sondes (`server/probes.ts`) : connexion TCP chaque minute vers `HOSTS[probe.host]:port`. Depuis le Mac, les ports du homelab ne répondent pas (seul Dockhand) : en local, presque tout est rouge, c'est normal.

## Stack
Node 24 (TypeScript exécuté directement), `node:http` + petit routeur (`server/http.ts`), `node:sqlite`, zod ; React 19 + Vite + Tailwind 4 + Vibe Design 1.7.0, react-query.
Tests : `npm test` (base en mémoire, sans sondes). Captures du README : prises sur une base vide, sans sondes.

## Ajouter un agent ou un outil
Modifier `shared/team.ts`, lancer `npm test` (cohérence), tenir à jour la carte des projets de la mémoire globale si un outil change de port.
