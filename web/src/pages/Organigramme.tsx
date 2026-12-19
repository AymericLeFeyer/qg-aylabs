// Organigramme : Aymeric en haut (le chef des chefs), le Standardiste, puis une colonne par domaine : son chef, son équipe.
import { useState } from 'react';
import { PageHeader, Notice, Empty, Segmented, cx } from 'vibe-design';
import { useTeam } from '@/lib/queries';
import { branches } from '@/lib/org';
import { AgentCard, type ColorBy } from '@/components/AgentCard';

const VLine = ({ h = 20 }: { h?: number }) => <div className="org-line mx-auto w-px" style={{ height: h }} />;

const COLOR_KEY = 'qg-aylabs:organigramme-couleur';
const savedColor = (): ColorBy => { try { return localStorage.getItem(COLOR_KEY) === 'llm' ? 'llm' : 'equipe'; } catch { return 'equipe'; } };

/** Le chef de toute l'équipe : Aymeric. Sa photo vient de web/public/aymeric.jpg si elle existe, sinon son initiale. */
function Boss() {
  const [photo, setPhoto] = useState(true);
  return (
    <div className="panel flex items-center gap-4 p-4" style={{ borderLeft: '2px solid #398fba' }}>
      <span className="relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full text-2xl font-bold text-white"
        style={{ background: 'radial-gradient(circle at 35% 30%, #7cc4e6, #398fba 60%, #1f5f80)', boxShadow: '0 0 0 3px var(--panel), 0 0 0 5px #398fba' }}>
        A
        {photo && <img src="/aymeric.jpg" alt="" className="absolute inset-0 h-full w-full object-cover" onError={() => setPhoto(false)} />}
      </span>
      <div className="min-w-0">
        <div className="label !text-[#398fba]">Le chef</div>
        <div className="text-lg font-semibold text-text">Aymeric</div>
        <div className="text-xs text-muted">Il donne le travail, valide ce qui sort et garde la main sur tout.</div>
      </div>
    </div>
  );
}

export function Organigramme() {
  const { data: team, error } = useTeam();
  const [colorBy, setColorBy] = useState<ColorBy>(savedColor);
  const pick = (v: ColorBy) => { setColorBy(v); try { localStorage.setItem(COLOR_KEY, v); } catch { /* navigation privée */ } };
  if (error) return <Notice tone="warn">Impossible de charger l’équipe : {String((error as Error).message)}</Notice>;
  if (!team) return <Empty>Chargement de l’équipe…</Empty>;

  const standard = team.agents.find((a) => a.kind === 'standard');
  const cols = branches(team.agents);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="QG AyLabs" title="L’équipe" right={
        <Segmented label="Couleur des cartes" value={colorBy} onChange={pick}
          options={[{ value: 'equipe', label: 'Par équipe' }, { value: 'llm', label: 'Par LLM' }]} />
      } />


      {colorBy === 'llm' && (
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-xs text-muted">
          {team.llms.map((l) => (
            <span key={l.id} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: l.color, boxShadow: `0 0 6px ${l.color}` }} />
              {l.name} <span className="num text-text">{team.agents.filter((a) => a.llm === l.id).length}</span>
            </span>
          ))}
        </div>
      )}

      <section aria-label="Organigramme" className="flex flex-col">
        <div className="mx-auto w-full max-w-sm"><Boss /></div>
        <VLine />
        {standard && <><div className="mx-auto w-full max-w-sm"><AgentCard agent={standard} team={team} colorBy={colorBy} /></div><VLine /></>}
        {/* barre horizontale qui relie les équipes (écrans larges) */}
        <div className="relative hidden 2xl:block" style={{ height: 1 }}>
          <div className="org-line absolute h-px" style={{ left: `${50 / cols.length}%`, right: `${50 / cols.length}%` }} />
        </div>
        <div className={cx('grid gap-5 md:grid-cols-2 xl:grid-cols-3 xl:gap-4 2xl:gap-3', cols.length >= 6 ? '2xl:grid-cols-6' : '2xl:grid-cols-5')}>
          {cols.map((b) => (
            <div key={b.key} className="flex min-w-0 flex-col">
              <div className="hidden 2xl:block"><VLine h={16} /></div>
              <div className="label mb-2 text-center">{b.title}{b.chef ? '' : ' · sans chef'}</div>
              {b.chef && <AgentCard agent={b.chef} team={team} colorBy={colorBy} />}
              <div className={b.chef ? 'ml-4 flex flex-col gap-2 border-l border-hud/30 pl-3 pt-2' : 'flex flex-col gap-2'}>
                {b.members.map((a) => <AgentCard key={a.id} agent={a} team={team} colorBy={colorBy} />)}
              </div>
            </div>
          ))}
        </div>
      </section>

      <p className="text-xs text-faint">
        Chaque chef parle pour son domaine (et dans son sujet du groupe Telegram) ; le Standardiste aiguille tout le reste. Clique sur un agent pour voir sa fiche et lui donner le nom que tu veux. Le nom ne change rien à ses droits, sa mémoire ni son historique.
      </p>
    </div>
  );
}
