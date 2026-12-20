// Ce que le moteur du QG (moteur/podcast.ts) donne à la vidéo : le son déjà monté, son enveloppe, qui parle quand.
import type { Look } from '@shared/types';

export interface CastMember { agent: string; name: string; role: string; color: string; look?: Look }
/** Une phrase sous-titrée, en images (frames) depuis le début de la vidéo. */
export interface Line { text: string; from: number; to: number }
export interface Turn { agent: string; from: number; to: number; lines: Line[] }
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
}
