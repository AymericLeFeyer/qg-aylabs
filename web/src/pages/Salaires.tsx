// Les salaires : ce que chaque agent coûte de l'abonnement Claude. Le forfait du mois (100 €) se partage selon ce que
// chacun a consommé (tokens, au prix de l'API) ; tes propres sessions avec Claude en prennent aussi leur part.
import { useState } from 'react';
import { Link } from 'react-router';
import { PageHeader, Notice, Empty } from 'vibe-design';
import { dollars, euros, pourcent, tokens, useSalaires, useTeam, type Periode } from '@/lib/queries';
import { Avatar } from '@/components/Avatar';

const PERIODES: [Periode, string][] = [['7j', '7 jours'], ['30j', '30 jours'], ['mois', 'Ce mois-ci']];
const HORS: Record<string, string> = { aymeric: 'Toi (tes sessions avec Claude)', _autre: 'Autres sessions', _moteur: 'Réponses du QG (agent non noté)' };

export function Salaires() {
  const [periode, setPeriode] = useState<Periode>('30j');
  const { data, error } = useSalaires(periode);
  const team = useTeam().data;
  if (error) return <Notice tone="warn">Impossible de charger les salaires : {String((error as Error).message)}</Notice>;
  const rows = data?.rows ?? [];
  const agents = rows.filter((r) => !HORS[r.who]);
  const equipe = agents.reduce((s, r) => s + r.euros, 0);
  const max = rows[0]?.euros || 1;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="QG AyLabs" title="Salaires" />
      <div className="flex flex-wrap items-center gap-2">
        {PERIODES.map(([p, label]) => (
          <button key={p} type="button" className={`btn ${p === periode ? 'btn-primary' : ''}`} onClick={() => setPeriode(p)}>{label}</button>
        ))}
      </div>

      {!data ? <Empty>Chargement…</Empty> : !rows.length ? (
        <Empty>Pas encore de relevé : le moteur du Mac l’envoie toutes les 15 minutes.</Empty>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="panel p-4">
              <div className="text-xs text-muted">Forfait sur la période</div>
              <div className="num text-2xl text-text">{euros(data.budget)}</div>
              <div className="text-xs text-faint">{euros(data.forfait)} par mois</div>
            </div>
            <div className="panel p-4">
              <div className="text-xs text-muted">L’équipe d’agents</div>
              <div className="num text-2xl text-hud">{euros(equipe)}</div>
              <div className="text-xs text-faint">{pourcent(data.budget ? equipe / data.budget : 0)} du forfait</div>
            </div>
            <div className="panel p-4">
              <div className="text-xs text-muted">Consommé en équivalent API</div>
              <div className="num text-2xl text-text">{dollars(data.total)}</div>
              <div className="text-xs text-faint">ce que ça coûterait sans l’abonnement</div>
            </div>
          </div>

          <div className="panel flex flex-col gap-1 p-4">
            {rows.map((r, i) => {
              const a = team?.agents.find((x) => x.id === r.who);
              const name = a?.name ?? HORS[r.who] ?? r.who;
              const inner = (
                <>
                  <span className="num w-6 text-right text-xs text-faint">{i + 1}</span>
                  <span className="inline-flex min-w-0 items-center gap-2 truncate">{a && <Avatar agent={a} size={22} />} <span className="truncate">{name}</span></span>
                  <span className="hidden h-1.5 overflow-hidden rounded-full bg-panel-2 sm:block"><span className="block h-full rounded-full bg-hud" style={{ width: `${Math.max(1.5, (r.euros / max) * 100)}%` }} /></span>
                  <span className="num text-right font-semibold text-text">{euros(r.euros)}</span>
                  <span className="num text-right text-xs text-muted">{pourcent(r.part)}</span>
                  <span className="num hidden text-right text-xs text-muted md:block" title="Tokens traités (lus, en cache, écrits)">{tokens(r.tokens)} tok</span>
                  <span className="num hidden text-right text-xs text-faint md:block">{r.sessions ? `${r.sessions} sess.` : ''}</span>
                </>
              );
              const cls = 'grid grid-cols-[1.5rem_minmax(0,1fr)_auto_auto] items-center gap-3 rounded px-1 py-1.5 text-sm sm:grid-cols-[1.5rem_12rem_1fr_6rem_4.5rem] md:grid-cols-[1.5rem_12rem_1fr_6rem_4.5rem_5.5rem_4.5rem]';
              return a ? <Link key={r.who} to={`/agents/${a.id}`} className={`${cls} hover:bg-panel-2 hover:text-hud`}>{inner}</Link> : <div key={r.who} className={cls}>{inner}</div>;
            })}
          </div>
          <p className="text-xs text-faint">
            Le forfait se partage selon ce que chacun a consommé, au prix de l’API (tokens lus, en cache et écrits) : toutes les sessions Claude du Mac,
            les tiennes comme celles des agents (QG, Montage Studio, Journaliste…). Les réponses du QG d’avant le 19/12 sont réparties selon les coûts notés pour chaque agent.
            {data.at && <> Relevé du {new Date(data.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</>}
          </p>
        </>
      )}
    </div>
  );
}
