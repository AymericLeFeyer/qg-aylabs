// Ce que le moteur du QG (moteur/podcast.ts) donne à la vidéo : le son déjà monté, son enveloppe, qui parle quand,
// ce qu'il faut écrire à l'écran, et le point du jour (météo, tâches, anniversaires).
import type { Look } from '@shared/types';

export interface CastMember { agent: string; name: string; role: string; color: string; look?: Look }
/** Une phrase sous-titrée, en images (frames) depuis le début de la vidéo. */
export interface Line { text: string; from: number; to: number }
/** Une info importante écrite à l'écran pendant qu'il en parle : `big` (un chiffre, un mot) et sa légende. */
export interface Card { from: number; big: string; label: string; tone?: 'alert' | 'ok' | 'info' }
export type Rubrique = 'meteo' | 'taches' | 'anniversaires' | 'dossier';
export interface Turn { agent: string; from: number; to: number; title: string; cards: Card[]; rubrique?: Rubrique; lines: Line[] }
export interface Meteo { condition: string; temp?: number; min?: number; max?: number; rain?: number; summary?: string }
export interface Jour {
  meteo?: Meteo | null;
  taches: { title: string; time?: string; overdue?: boolean }[];
  agenda: { time: string; title: string }[];
  anniversaires: { name: string; when: string; age?: number }[];
}
/** Le dossier du jour de News, montré pendant le segment de clôture : son sujet, son titre, 3 chiffres au plus. */
export interface Dossier { label: string; title: string; kpis: { label: string; value: string; hint?: string }[] }
export interface PodcastProps {
  [key: string]: unknown;
  date: string;
  dateLabel: string;
  title: string;
  /** le fichier son, dans le dossier public du rendu */
  audio: string;
  fps: number;
  totalFrames: number;
  /** volume de la voix à chaque image, de 0 à 1 (la bouche suit) */
  envelope: number[];
  cast: CastMember[];
  turns: Turn[];
  jour: Jour;
  dossier?: Dossier;
}
