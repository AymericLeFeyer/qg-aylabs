<div align="center">

<img src="web/public/icon.svg" alt="" width="72" />

# QG AyLabs

**Toute l’IA d’AyLabs au même endroit.**<br/>
Qui fait quoi, qui rend compte à qui, qui a accès à quel outil, et ce qui tourne déjà. Ayko, l’assistant vocal, est la porte d’entrée ; derrière, des chefs (vidéo, business, infra) et leurs agents.

[![Image Docker](https://github.com/aymericlefeyer/qg-aylabs/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/aymericlefeyer/qg-aylabs/actions/workflows/release.yml)
![Node ≥ 24](https://img.shields.io/badge/node-%E2%89%A5%2024-417e38?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-2b4593?logo=typescript&logoColor=white)
[![Vibe Design](https://img.shields.io/badge/Vibe%20Design-1.8.0-0ea5e9)](https://github.com/AymericLeFeyer/vibe-design)
![Auto-hébergé](https://img.shields.io/badge/auto--h%C3%A9berg%C3%A9-SQLite%20%2B%20Docker-2f7a4d?logo=docker&logoColor=white)
[![Vibe Design](https://img.shields.io/badge/Vibe%20Design-1.7.0-0ea5e9)](https://github.com/AymericLeFeyer/vibe-design)

<br/>

<img src=".github/assets/organigramme.png" alt="Organigramme : Ayko, le standard, puis les équipes vidéo, business, infra et maison" width="900" />

</div>

## Ce que ça fait

<table>
<tr>
<td width="50%" valign="top">

### 🧭 L’organigramme
Ayko en haut, le standard qui aiguille les demandes, puis une colonne par équipe. Chaque agent montre son état (autonome, en session, à brancher, à outiller), son modèle (Claude ou Ollama en local) et si ses outils répondent.

</td>
<td width="50%" valign="top">

### 🪪 La fiche d’un agent
Sa mission, ses accès (lecture ou écriture, par MCP, API, fichiers ou scripts), son chef, son équipe, ses collègues, sa mémoire, ses tâches planifiées et son coût. **Le nom se change d’un clic** : droits, mémoire et historique restent attachés à l’agent, pas au nom.

<img src=".github/assets/fiche.png" alt="Fiche du Monteur" />

</td>
</tr>
<tr>
<td valign="top">

### 🔑 Qui a accès à quoi
Un tableau agents × outils : lecture, écriture, ou branchement encore à faire.

<img src=".github/assets/acces.png" alt="Tableau des accès" />

</td>
<td valign="top">

### 🛠️ Les outils
Les apps du homelab, les services du Mac, le NAS : sondés chaque minute, avec leur branchement MCP et les agents qui s’en servent.

</td>
</tr>
</table>

## Feuille de route

1. **Organigramme** (cette version) : l’équipe, ses accès, ses outils, en lecture ; seuls les noms se changent.
2. **Lancer un agent** depuis la page, journal en direct et coût par travail. Le moteur tourne sur le Mac.
3. **Les MCP manquants** (Bonap / Mealie en premier).
4. **Ayko → QG AyLabs** : un outil MCP « demander à un agent », pour déclencher à la voix.
5. **Délégation** entre agents (le chef vidéo confie la miniature au miniaturiste…).

## Lancer

```bash
npm install
npm run build && npm start      # http://localhost:3000
npm run dev & npm run dev:web    # développement (Vite sur :5173)
npm test && npm run typecheck
```

En production : stack Dockhand `qg-aylabs` (port 3280), image publiée sur GHCR par la CI. Variables : `HOMELAB_HOST`, `MAC_HOST`, `NAS_HOST` (machines sondées), `PUBLIC_URL`.

L’équipe elle-même (agents, outils, accès) est décrite dans [`shared/team.ts`](shared/team.ts).
