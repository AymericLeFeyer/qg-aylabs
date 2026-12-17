// Ce que Whisper invente quand il n'entend rien (silence, souffle) : des génériques de sous-titres et des
// politesses en anglais. Une transcription réduite à ça ne vaut rien.
const GHOSTS = [
  /^(thank you( (so much|very much|for watching))?|thanks( for watching)?|you|bye)[.!]*$/i,
  /^(merci( beaucoup)?( d'avoir regardé( cette vidéo)?)?|au revoir)[.!]*$/i,
  /^sous-titr(es|age)\b.*$/i,
  /amara\.org/i,
  /^\[?(musique|music|silence|applause|applaudissements|rires)\]?[.!]*$/i,
];

export function withoutGhosts(text: string): string {
  const t = text.trim();
  return GHOSTS.some((g) => g.test(t)) ? '' : t;
}
