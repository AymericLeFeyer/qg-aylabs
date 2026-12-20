import { Composition } from 'remotion';
import { Podcast } from './Podcast';
import type { PodcastProps } from './types';

const sample: PodcastProps = {
  date: '2026-12-20', dateLabel: 'dimanche 20 décembre', title: 'Le daily du QG', audio: 'podcast.wav', fps: 30, totalFrames: 300,
  envelope: Array.from({ length: 300 }, (_, i) => Math.abs(Math.sin(i / 3)) * (i > 75 ? 1 : 0)),
  cast: [
    { agent: 'journaliste', name: 'Journaliste', role: 'animateur', color: '#f5b14c' },
    { agent: 'chef-tech', name: 'Tony', role: 'Chef tech', color: '#7bd88f', look: { hat: { kind: 'casquette', color: '#1f2937' } } },
    { agent: 'chef-projet', name: 'Matthew', role: 'Chef de projet', color: '#38bdf8' },
  ],
  turns: [
    { agent: 'journaliste', from: 75, to: 180, lines: [{ text: 'Bonjour Aymeric, voici le daily du QG.', from: 75, to: 180 }] },
    { agent: 'chef-tech', from: 190, to: 290, lines: [{ text: 'Les sauvegardes Proxmox échouent chaque nuit.', from: 190, to: 290 }] },
  ],
};

export const Root = () => (
  <Composition id="Podcast" component={Podcast} width={1280} height={720} fps={30} durationInFrames={300} defaultProps={sample}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.max(30, props.totalFrames), fps: props.fps })} />
);
