import { Composition } from 'remotion';
import { Podcast } from './Podcast';
import type { PodcastProps, Turn } from './types';

const turn = (agent: string, from: number, to: number, title: string, text: string, extra: Partial<Turn> = {}): Turn =>
  ({ agent, from, to, title, cards: [], lines: [{ text, from, to }], ...extra });

/** Un exemple pour le studio Remotion et les images de contrôle (le vrai contenu vient du moteur). */
const sample: PodcastProps = {
  date: '2026-12-20', dateLabel: 'dimanche 20 décembre', title: 'Les sauvegardes en panne, ta journée, et un anniversaire', audio: 'podcast.wav', fps: 30, totalFrames: 1200,
  envelope: Array.from({ length: 1200 }, (_, i) => Math.abs(Math.sin(i / 3)) * (i > 75 ? 1 : 0)),
  cast: [
    { agent: 'journaliste', name: 'Journaliste', role: 'Animateur', color: '#f5b14c' },
    { agent: 'chef-tech', name: 'Tony', role: 'Chef tech', color: '#7bd88f', look: { hat: { kind: 'casquette', color: '#1f2937' } } },
    { agent: 'domotique', name: 'Alfred', role: 'Domotique', color: '#38bdf8' },
    { agent: 'intendant', name: 'Stagiaire', role: 'Stagiaire', color: '#f48fb1' },
  ],
  turns: [
    turn('journaliste', 75, 220, 'Bonjour Aymeric !', 'Bonjour Aymeric, voici le daily du QG, en direct de la salle de réunion.'),
    turn('chef-tech', 230, 420, 'Les sauvegardes échouent', 'Les sauvegardes Proxmox échouent chaque nuit depuis trois jours, et le disque du NAS est plein à 92 pour cent.', {
      cards: [{ from: 260, big: '3 nuits', label: 'sauvegardes Proxmox en échec', tone: 'alert' }, { from: 320, big: '92 %', label: 'disque du NAS rempli', tone: 'alert' }],
    }),
    turn('domotique', 430, 580, 'Gris et frais', 'Côté météo, ciel couvert, entre 3 et 8 degrés, avec un risque de pluie de 40 pour cent l’après-midi.', { rubrique: 'meteo' }),
    turn('intendant', 590, 740, 'Ta journée', 'Aujourd’hui, trois tâches : répondre aux mails, contacter Navimow et mettre en vente les détecteurs.', { rubrique: 'taches' }),
    turn('intendant', 745, 860, 'C’est son anniversaire', 'Et n’oublie pas : c’est l’anniversaire de Bastian aujourd’hui !', { rubrique: 'anniversaires' }),
    turn('journaliste', 870, 1170, 'Ta semaine de sport', 'Pour finir, le dossier du jour : le Coach a regardé ta semaine. Tu bouges bien, mais tu dors peu. Trois conseils, à lire dans News.', { rubrique: 'dossier' }),
  ],
  dossier: { label: 'Rapport du Coach', title: 'Une semaine active, mais des nuits trop courtes', kpis: [{ label: 'séances', value: '4' }, { label: 'sommeil moyen', value: '6,2 h' }, { label: 'pas par jour', value: '9 400' }] },
  jour: {
    meteo: { condition: 'cloudy', temp: 6, min: 3, max: 8, rain: 40, summary: 'Couvert, averses possibles l’après-midi' },
    taches: [{ title: 'Répondre aux mails' }, { title: 'Contacter Navimow pour un test de produit', time: '14:00' }, { title: 'Mettre en vente les détecteurs X-Sense', overdue: true }],
    agenda: [{ time: '10:30', title: 'Appel avec le comptable' }],
    anniversaires: [{ name: 'Bastian', when: 'aujourd’hui', age: 30 }, { name: 'Léa', when: 'dans 4 j' }],
  },
};

export const Root = () => (
  <Composition id="Podcast" component={Podcast} width={1280} height={720} fps={30} durationInFrames={1200} defaultProps={sample}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.max(30, props.totalFrames), fps: props.fps })} />
);
