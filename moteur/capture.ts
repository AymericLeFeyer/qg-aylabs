// Captures d'une page locale pour le testeur du Tech lead : il regarde une modif d'interface avant de dire qu'elle passe.
//   node ~/Git/qg-aylabs/moteur/capture.ts [--serve "<commande du serveur de dev>"] [--wait <ms>] <http://127.0.0.1:PORT/page> …
// Lancé depuis le dossier de l'appli testée (n'importe quel dépôt de ~/Git). Ordinateur 1280×800 et mobile 375×812, thème
// clair et sombre (les applis d'Aymeric suivent le thème du système), pleine page : 4 PNG par adresse dans
// <tmpdir>/qg-captures/<horodatage>/, avec les erreurs de console et les requêtes en échec de chaque page.
// Playwright n'est pas une dépendance du QG : il est pris dans le dépôt courant, sinon dans un dépôt connu qui l'a, pourvu
// que son navigateur soit déjà dans le cache (rien ne s'installe). Seulement des adresses locales.
// --serve : le serveur est lancé dans son propre groupe de processus et arrêté avec tous ses enfants à la fin, même en
// cas d'erreur ou de Ctrl-C (personne n'a à le tuer à la main).
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** Dépôts d'Aymeric qui ont Playwright, essayés après le dépôt courant. */
export const KNOWN = ['bonap', 'move', 'aylabs-creator-studio'].map((r) => path.join(os.homedir(), 'Git', r));
const SERVE_MS = 60_000;

export interface Shot { name: string; viewport: { width: number; height: number }; deviceScaleFactor: number; isMobile: boolean; colorScheme: 'light' | 'dark' }
export const SHOTS: Shot[] = [
  { name: 'ordinateur-clair', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, colorScheme: 'light' },
  { name: 'ordinateur-sombre', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, colorScheme: 'dark' },
  { name: 'mobile-clair', viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, colorScheme: 'light' },
  { name: 'mobile-sombre', viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, colorScheme: 'dark' },
];

/** Une adresse locale (http://127.0.0.1, localhost, [::1]) ; null pour tout le reste. */
export function localUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'http:' || u.username || u.password) return null;
  return LOCAL_HOSTS.has(u.hostname) ? u : null;
}

export interface Args { serve: string | null; wait: number; urls: URL[] }

/** Lit les arguments ; lève une erreur au message clair si quelque chose ne va pas. */
export function parseArgs(argv: string[]): Args {
  const out: Args = { serve: null, wait: 0, urls: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const eq = a.indexOf('=');
    const [flag, inline] = a.startsWith('--') && eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : [a, undefined];
    const value = () => {
      const v = inline ?? argv[++i];
      if (v === undefined || v === '') throw new Error(`${flag} attend une valeur`);
      return v;
    };
    if (flag === '--serve') out.serve = value();
    else if (flag === '--wait') {
      const v = value();
      if (!/^\d+$/.test(v) || Number(v) > 120_000) throw new Error(`--wait attend un nombre de millisecondes (0 à 120000), pas « ${v} »`);
      out.wait = Number(v);
    } else if (a.startsWith('-')) throw new Error(`option inconnue : ${a}`);
    else {
      const u = localUrl(a);
      if (!u) throw new Error(`adresse refusée : ${a} (seulement http://127.0.0.1, http://localhost ou http://[::1], le serveur de dev local)`);
      out.urls.push(u);
    }
  }
  if (!out.urls.length) throw new Error('aucune adresse à capturer');
  return out;
}

/** Nom de fichier d'une capture : 1-reglages-mobile-sombre.png. */
export function shotFile(index: number, url: URL, shot: Shot): string {
  let raw = url.pathname + url.search;
  try { raw = decodeURIComponent(raw); } catch { /* encodage cassé : tel quel */ }
  const slug = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'accueil';
  return `${index + 1}-${slug}-${shot.name}.png`;
}

// --- Playwright, pris ailleurs -------------------------------------------------------------------------------------

interface PwPage {
  on(event: 'console', fn: (m: { type(): string; text(): string }) => void): void;
  on(event: 'pageerror', fn: (e: Error) => void): void;
  on(event: 'requestfailed', fn: (r: { url(): string; method(): string; failure(): { errorText: string } | null }) => void): void;
  on(event: 'response', fn: (r: { url(): string; status(): number; request(): { method(): string } }) => void): void;
  goto(url: string, o: { waitUntil: 'load'; timeout: number }): Promise<{ status(): number } | null>;
  waitForLoadState(state: 'networkidle', o: { timeout: number }): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  screenshot(o: { path: string; fullPage: boolean }): Promise<unknown>;
}
interface PwContext { newPage(): Promise<PwPage>; close(): Promise<void> }
interface PwBrowser { newContext(o: Omit<Shot, 'name'> & { hasTouch: boolean }): Promise<PwContext>; close(): Promise<void> }
interface Playwright { chromium: { launch(o: { headless: boolean; handleSIGINT: boolean; handleSIGTERM: boolean; handleSIGHUP: boolean }): Promise<PwBrowser> } }

const browsersDir = () => process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');

/** Playwright du dépôt `dir` (s'il l'a), sa version et la révision de chromium qu'il attend. */
function playwrightIn(dir: string): { req: NodeJS.Require; version: string; revision: string | null } | null {
  try {
    const req = createRequire(path.join(dir, 'x'));
    const pkg = req.resolve('playwright/package.json');
    const version = String(JSON.parse(fs.readFileSync(pkg, 'utf8')).version);
    let revision: string | null = null;
    try {
      const core = createRequire(pkg).resolve('playwright-core/package.json');
      const list = JSON.parse(fs.readFileSync(path.join(path.dirname(core), 'browsers.json'), 'utf8')).browsers as { name: string; revision: string }[];
      revision = list.find((b) => b.name === 'chromium-headless-shell')?.revision ?? list.find((b) => b.name === 'chromium')?.revision ?? null;
    } catch { /* révision inconnue : on essaie quand même */ }
    return { req, version, revision };
  } catch {
    return null;
  }
}

/** Le premier Playwright qui lance chromium : dépôt courant d'abord, puis les dépôts connus. */
export async function launch(): Promise<{ browser: PwBrowser; from: string }> {
  const tried: string[] = [];
  const cache = browsersDir();
  for (const dir of [...new Set([process.cwd(), ...KNOWN])]) {
    const pw = playwrightIn(dir);
    if (!pw) { tried.push(`${dir} : pas de playwright`); continue; }
    if (pw.revision && !['chromium_headless_shell', 'chromium'].some((b) => fs.existsSync(path.join(cache, `${b}-${pw.revision}`)))) {
      tried.push(`${dir} : playwright ${pw.version} attend chromium ${pw.revision}, absent de ${cache}`);
      continue;
    }
    try {
      const mod = pw.req('playwright') as Playwright;
      // les signaux sont à nous : navigateur fermé puis serveur arrêté, dans cet ordre (onSignal)
      const browser = await mod.chromium.launch({ headless: true, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
      return { browser, from: `${dir} (playwright ${pw.version})` };
    } catch (e) {
      tried.push(`${dir} : playwright ${pw.version} ne lance pas chromium (${String((e as Error).message).split('\n')[0]})`);
    }
  }
  throw new Error(`aucun Playwright utilisable (rien n'est installé par ce script) :\n  ${tried.join('\n  ')}`);
}

// --- Serveur de dev ------------------------------------------------------------------------------------------------

let server: ChildProcess | null = null;
let browser: PwBrowser | null = null;
let serverLog = '';

const alive = (pid: number) => { try { process.kill(-pid, 0); return true; } catch { return false; } };

/** Arrête le serveur et tous ses enfants (son groupe de processus) : TERM, puis KILL s'il traîne. */
async function stopServer(): Promise<void> {
  const pid = server?.pid;
  server = null;
  if (!pid) return;
  try { process.kill(-pid, 'SIGTERM'); } catch { return; }
  for (let t = 0; t < 30 && alive(pid); t++) await new Promise((r) => setTimeout(r, 100));
  if (alive(pid)) try { process.kill(-pid, 'SIGKILL'); } catch { /* déjà parti */ }
}

const answers = (url: URL) => fetch(url, { signal: AbortSignal.timeout(2_000), redirect: 'manual' }).then(() => true, () => false);

/** La même adresse sur chaque nom local, celui demandé d'abord (Vite écoute sur « localhost », souvent ::1 seul sur le Mac). */
export function sameServer(url: URL): URL[] {
  return [url.hostname, ...[...LOCAL_HOSTS].filter((h) => h !== url.hostname)].map((h) => Object.assign(new URL(url.href), { hostname: h }));
}

const firstAnswering = async (url: URL) => {
  for (const u of sameServer(url)) if (await answers(u)) return u;
  return null;
};

/** Lance le serveur et attend qu'il réponde ; rend l'adresse qui répond (peut-être sur un autre nom local). */
async function startServer(cmd: string, url: URL): Promise<URL> {
  if (await firstAnswering(url)) throw new Error(`le port ${url.port || 80} répond déjà avant --serve : un autre serveur tourne dessus. Prends un autre port, ou capture sans --serve.`);
  const child = spawn(cmd, { shell: true, cwd: process.cwd(), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  server = child;
  const keep = (b: Buffer) => { serverLog = (serverLog + b.toString()).slice(-4_000); };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  let exited: number | null | undefined;
  child.on('exit', (code) => { exited = code; });
  const end = Date.now() + SERVE_MS;
  while (Date.now() < end) {
    if (exited !== undefined) throw new Error(`le serveur s'est arrêté (code ${exited}) avant de répondre :\n${serverLog.trim()}`);
    const ok = await firstAnswering(url);
    if (ok) return ok;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url.href} ne répond pas après ${SERVE_MS / 1000} s (ni sur les autres noms locaux) :\n${serverLog.trim()}`);
}

// --- Captures ------------------------------------------------------------------------------------------------------

interface Result { file: string; ok: boolean; problems: string[] }

async function shoot(browser: PwBrowser, url: URL, shot: Shot, file: string, wait: number): Promise<Result> {
  const { name: _, ...options } = shot;
  const ctx = await browser.newContext({ ...options, hasTouch: shot.isMobile });
  const problems: string[] = [];
  try {
    const page = await ctx.newPage();
    // « Failed to load resource » redit une réponse 4xx/5xx, déjà notée avec son adresse
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`console : ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`erreur JS : ${e.message.split('\n')[0]}`));
    page.on('requestfailed', (r) => problems.push(`requête en échec : ${r.method()} ${r.url()} (${r.failure()?.errorText ?? '?'})`));
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`requête en échec : ${r.request().method()} ${r.url()} → ${r.status()}`); });
    let res: { status(): number } | null;
    try {
      res = await page.goto(url.href, { waitUntil: 'load', timeout: 30_000 });
    } catch (e) {
      return { file, ok: false, problems: [`la page ne charge pas : ${String((e as Error).message).split('\n')[0]}`, ...problems] };
    }
    const status = res?.status() ?? 0;
    // repli : une page qui interroge sans fin (SSE, sondage) n'est jamais « au repos »
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => problems.push('le réseau ne se calme pas en 10 s (capture faite quand même)'));
    if (wait) await page.waitForTimeout(wait);
    await page.screenshot({ path: file, fullPage: true });
    return { file, ok: status > 0 && status < 400, problems: status >= 400 ? [`la page répond ${status}`, ...problems] : problems };
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function main(argv: string[]): Promise<number> {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    console.error(`capture : ${(e as Error).message}\nUsage : node ~/Git/qg-aylabs/moteur/capture.ts [--serve "<commande>"] [--wait <ms>] <http://127.0.0.1:PORT/page> …`);
    return 2;
  }
  let interrupted = false;
  const onSignal = (sig: NodeJS.Signals) => {
    if (interrupted) return;
    interrupted = true;
    console.error(`\ncapture : interrompu (${sig}), navigateur et serveur arrêtés`);
    void Promise.resolve(browser?.close()).catch(() => {}).then(stopServer).finally(() => process.exit(sig === 'SIGINT' ? 130 : 143));
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  process.on('SIGHUP', onSignal);
  // dernier recours si node sort sans passer par stopServer
  process.on('exit', () => { if (server?.pid) try { process.kill(-server.pid, 'SIGKILL'); } catch { /* déjà parti */ } });
  try {
    if (args.serve) {
      console.log(`Serveur : ${args.serve} (dans ${process.cwd()})`);
      const first = args.urls[0]!;
      const ok = await startServer(args.serve, first);
      if (ok.hostname !== first.hostname) {
        console.log(`${first.host} ne répond pas, ${ok.host} si : les adresses de ce port passent par ${ok.hostname}`);
        args.urls = args.urls.map((u) => (u.host === first.host ? Object.assign(new URL(u.href), { hostname: ok.hostname }) : u));
      }
    }
    const launched = await launch();
    browser = launched.browser;
    console.log(`Navigateur : chromium de ${launched.from}`);
    const dir = path.join(os.tmpdir(), 'qg-captures', new Date().toISOString().replace(/[:.]/g, '-'));
    fs.mkdirSync(dir, { recursive: true });
    let failed = false;
    for (const [i, url] of args.urls.entries()) {
      console.log(`\n${url.href}`);
      for (const shot of SHOTS) {
        const r = await shoot(browser, url, shot, path.join(dir, shotFile(i, url, shot)), args.wait);
        if (!r.ok) failed = true;
        console.log(`${r.ok ? '' : '[ÉCHEC] '}${r.ok || fs.existsSync(r.file) ? r.file : `${shot.name} : pas de capture`}`);
        const uniq = [...new Set(r.problems)];
        for (const p of uniq.slice(0, 20)) console.log(`  - ${p}`);
        if (uniq.length > 20) console.log(`  - … et ${uniq.length - 20} autres`);
        if (!uniq.length) console.log('  aucune erreur de console ni requête en échec');
      }
    }
    console.log(`\nCaptures dans ${dir}`);
    return failed ? 1 : 0;
  } catch (e) {
    // interrompu : le navigateur fermé fait échouer la capture en cours, rien de plus à dire
    if (!interrupted) console.error(`capture : ${(e as Error).message}`);
    return 1;
  } finally {
    await browser?.close().catch(() => {});
    await stopServer();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exit(await main(process.argv.slice(2)));
}
