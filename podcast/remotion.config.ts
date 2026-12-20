// Le rendu du podcast importe le plan et le décor du labo depuis le site du QG (web/src) : mêmes alias que Vite
// (@ → web/src, @shared → shared), et une seule copie de React (celle de ce dossier).
import path from 'node:path';
import { Config } from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);
Config.overrideWebpackConfig((c) => ({
  ...c,
  resolve: {
    ...c.resolve,
    alias: {
      ...(c.resolve?.alias as Record<string, string> | undefined),
      '@': path.resolve(process.cwd(), '../web/src'),
      '@shared': path.resolve(process.cwd(), '../shared'),
      react: path.resolve(process.cwd(), 'node_modules/react'),
      'react-dom': path.resolve(process.cwd(), 'node_modules/react-dom'),
      '@tanstack/react-query': path.resolve(process.cwd(), 'node_modules/@tanstack/react-query'),
    },
  },
}));
