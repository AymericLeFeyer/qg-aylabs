/** Un texte dont les adresses http(s) deviennent des liens (les captures des testeurs, ouvertes depuis le téléphone). */
export function Linked({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"'`)]+[^\s<>"'`).,;:!?*])/g);
  return <>{parts.map((p, i) => (i % 2
    ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="break-all text-hud underline underline-offset-2">{p}</a>
    : p))}</>;
}
