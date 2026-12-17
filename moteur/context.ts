// Les pages qu'un agent lit avant de répondre : adresses à dates variables, et sources du réseau de la maison.

const day = (iso: string, plus: number) => {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + plus));
  return d.toISOString().slice(0, 10);
};

/**
 * `{today}`, `{in:7}` (dans 7 jours), `{ago:30}` (il y a 30 jours), `{yearStart}` ; `mealie:/api/…` → Mealie
 * (adresse dans le .env du Mac). `today` : AAAA-MM-JJ, heure de Paris.
 */
export function expandUrl(url: string, today: string, env: Record<string, string | undefined> = process.env): string {
  let u = url
    .replace(/\{today\}/g, today)
    .replace(/\{in:(\d{1,3})\}/g, (_, n: string) => day(today, +n))
    .replace(/\{ago:(\d{1,4})\}/g, (_, n: string) => day(today, -n))
    .replace(/\{yearStart\}/g, `${today.slice(0, 4)}-01-01`);
  if (u.startsWith('mealie:')) {
    const base = (env.MEALIE_URL || '').replace(/\/$/, '');
    if (!base) throw new Error('MEALIE_URL manquant dans le .env du Mac');
    u = base + u.slice('mealie:'.length);
  }
  return u;
}
