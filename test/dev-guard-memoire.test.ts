import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 23/12 : le Tech lead met à jour la mémoire du projet travaillé (ajout ou mise à jour), jamais la mémoire globale,
// jamais celle d'un autre projet, jamais de suppression
const enc = (p: string) => p.replace(/[^A-Za-z0-9]/g, '-');

test('Développeur : il écrit un souvenir dans la mémoire du projet travaillé, rien d’autre sous ~/.claude', () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dev-guard-memoire-')));
  const git = join(home, 'Git'), repo = join(git, 'appli'), autre = join(git, 'autre');
  const ask = '307a4c10-6c67-4a4e-a2f3-cfdd65988569', copy = join(git, '.qg-copies', `appli-${ask}`);
  for (const d of [repo, autre, copy]) mkdirSync(d, { recursive: true });
  const projects = join(home, '.claude', 'projects');
  const mem = join(projects, enc(repo), 'memory'), memCopy = join(projects, enc(copy), 'memory');
  for (const d of [mem, memCopy, join(projects, enc(autre), 'memory'), join(home, '.claude', 'memory'), join(mem, 'sous')]) mkdirSync(d, { recursive: true });
  writeFileSync(join(mem, 'MEMORY.md'), '- [Fait](fait.md)\n');
  symlinkSync(join(home, '.claude', 'memory', 'MEMORY.md'), join(mem, 'lien.md'));
  symlinkSync(join(home, '.claude', 'memory'), join(mem, 'dossier'));
  const run = (dir: string, tool_name: string, tool_input: Record<string, unknown>) =>
    spawnSync('python3', ['moteur/guards/dev-guard.py'], {
      input: JSON.stringify({ tool_name, tool_input, cwd: dir }), env: { ...process.env, HOME: home, QG_DEV_REPO: dir },
    }).status;
  const write = (dir: string, file_path: string, content = '---\nname: x\n---\nUn fait.\n') => run(dir, 'Write', { file_path, content });

  // le dépôt : sa mémoire, MEMORY.md compris
  assert.equal(write(repo, join(mem, 'deploiement-port.md')), 0);
  assert.equal(write(repo, `${mem}/./fait.md`), 0);
  assert.equal(run(repo, 'Edit', { file_path: join(mem, 'MEMORY.md'), old_string: 'x', new_string: 'y' }), 0);
  assert.equal(run(repo, 'MultiEdit', { file_path: join(mem, 'MEMORY.md') }), 0);
  // une copie : sa mémoire et celle du dépôt d'origine
  assert.equal(write(copy, join(memCopy, 'fait.md')), 0);
  assert.equal(write(copy, join(mem, 'fait.md')), 0, 'la copie écrit dans la mémoire du dépôt d’origine');

  for (const [why, p] of [
    ['mémoire globale', join(home, '.claude', 'memory', 'x.md')],
    ['MEMORY.md global', join(home, '.claude', 'memory', 'MEMORY.md')],
    ['un autre projet', join(projects, enc(autre), 'memory', 'x.md')],
    ['../', join(mem, '..', 'x.md')],
    ['../ vers un autre projet', `${mem}/../../${enc(autre)}/memory/x.md`],
    ['sous-dossier', join(mem, 'sous', 'x.md')],
    ['non .md', join(mem, 'x.txt')],
    ['.md caché', join(mem, '.x.md')],
    ['lien symbolique', join(mem, 'lien.md')],
    ['dossier lien', join(mem, 'dossier', 'x.md')],
    ['réglages', join(home, '.claude', 'settings.json')],
    ['dossier du projet', join(projects, enc(repo), 'x.md')],
    ['chemin en ~', '~/.claude/projects/x/memory/x.md'],
  ]) {
    assert.equal(write(repo, p!), 2, why);
  }
  assert.equal(write(repo, join(mem, 'fait.md'), '  \n'), 2, 'vider un souvenir = le supprimer');
  assert.equal(run(repo, 'NotebookEdit', { notebook_path: join(mem, 'x.md') }), 2);
  assert.equal(write(autre, join(mem, 'x.md')), 2, 'un autre dépôt n’écrit pas dans la mémoire de appli');
  // une copie ne prend que la mémoire de son dépôt d'origine
  assert.equal(write(copy, join(projects, enc(autre), 'memory', 'x.md')), 2);
  assert.equal(write(copy, join(home, '.claude', 'memory', 'x.md')), 2);
  // un dossier qui ressemble à une copie sans dépôt d'origine
  const orpheline = join(git, '.qg-copies', `inconnu-${ask}`);
  mkdirSync(orpheline, { recursive: true });
  assert.equal(write(orpheline, join(projects, enc(join(git, 'inconnu')), 'memory', 'x.md')), 2);

  // une demande au nom inattendu (pas un uuid) : le dépôt d'origine est celui que git désigne, s'il colle au nom
  const genv = { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@x', GIT_CONFIG_GLOBAL: '/dev/null' };
  const wt = join(git, 'wt'), wtCopy = join(git, '.qg-copies', 'wt-ask1');
  spawnSync('git', ['init', '-q', '-b', 'main', wt], { env: genv });
  writeFileSync(join(wt, 'a.ts'), '1\n');
  spawnSync('git', ['add', 'a.ts'], { cwd: wt, env: genv });
  spawnSync('git', ['commit', '-q', '-m', 'Départ'], { cwd: wt, env: genv });
  spawnSync('git', ['worktree', 'add', '-q', '-b', 'qg/ask1', wtCopy, 'main'], { cwd: wt, env: genv });
  assert.equal(write(wtCopy, join(projects, enc(wt), 'memory', 'x.md')), 0);
  assert.equal(write(wtCopy, join(projects, enc(autre), 'memory', 'x.md')), 2);

  // Bash : rien de neuf, la lecture reste permise
  const bash = (command: string) => run(repo, 'Bash', { command });
  for (const ko of [`rm ${join(mem, 'fait.md')}`, 'rm ~/.claude/projects/x/memory/fait.md', `echo x > ${join(mem, 'fait.md')}`,
    `echo x >> ${join(mem, 'MEMORY.md')}`, `cp a.md ${join(mem, 'fait.md')}`, `mv ${join(mem, 'fait.md')} ${join(mem, 'b.md')}`, `sed -i "" s/a/b/ ${join(mem, 'MEMORY.md')}`]) {
    assert.equal(bash(ko), 2, ko);
  }
  for (const ok of [`cat ${join(mem, 'MEMORY.md')}`, `ls ${mem}`, `grep -rn port ${mem}`]) {
    assert.equal(bash(ok), 0, ok);
  }

  // les « lectures » qui écrivent : redirection précédée d’un descripteur, options de sortie, commande w de sed
  const global = join(home, '.claude', 'memory', 'MEMORY.md');
  for (const ko of [`echo x 1> ${global}`, `echo x 2>> ${global}`, `echo x &> ${global}`, `cat a.md 1>${join(mem, 'fait.md')}`,
    `echo x | uniq - ${global}`, `uniq a.md ${join(mem, 'fait.md')}`, `sort -uo ${global} a.md`, `sed -ni p ${global}`,
    `sed -n "w ${global}" a.md`, `sed "s/a/b/w ${global}" a.md`, `less -o ${global} a.md`, 'echo x 1> /etc/hosts']) {
    assert.equal(bash(ko), 2, ko);
  }
  for (const ok of ['grep x a.ts 2>/dev/null', 'ls 2>&1', 'echo erreur >&2', 'sort -u a.ts | uniq -c', `sed -n 1,5p ${join(mem, 'MEMORY.md')}`,
    `uniq -c ${join(mem, 'MEMORY.md')}`, 'npm test 2> erreurs.log', 'echo x 1> /tmp/x']) {
    assert.equal(bash(ok), 0, ok);
  }

  // « .. » après un lien : le système et Claude Code (qui réduit le chemin comme du texte) ne visent pas le même fichier
  symlinkSync(join(mem, 'sous'), join(home, '.claude', 'memory', 'vers'));
  assert.equal(write(repo, `${home}/.claude/memory/vers/../x.md`), 2, '.. après un lien vers la mémoire du projet');
  // lien dur vers la mémoire globale
  writeFileSync(global, '- global\n');
  linkSync(global, join(mem, 'dur.md'));
  assert.equal(write(repo, join(mem, 'dur.md')), 2, 'lien dur');
  // casse (APFS ne la distingue pas) : seuls memory/ et .md écrits tels quels passent
  assert.equal(write(repo, join(projects, enc(repo), 'Memory', 'x.md')), 2);
  assert.equal(write(repo, join(mem, 'x.MD')), 2);
  assert.equal(write(repo, join(mem, 'é.md')), 2);
  // vider par Edit / MultiEdit = supprimer
  writeFileSync(join(mem, 'fait.md'), 'Un fait.\n');
  const edit = (input: Record<string, unknown>, tool = 'Edit') => run(repo, tool, { file_path: join(mem, 'fait.md'), ...input });
  assert.equal(edit({ old_string: 'Un fait.', new_string: '' }), 2, 'Edit qui vide');
  assert.equal(edit({ edits: [{ old_string: 'Un ', new_string: '' }, { old_string: 'fait.', new_string: '' }] }, 'MultiEdit'), 2, 'MultiEdit qui vide');
  assert.equal(edit({ old_string: 'Un', new_string: 'Deux' }), 0);
  // le projects/<x> du dépôt remplacé par un lien vers un autre projet : refusé
  rmSync(join(projects, enc(repo)), { recursive: true });
  symlinkSync(join(projects, enc(autre)), join(projects, enc(repo)));
  assert.equal(write(repo, join(mem, 'x.md')), 2, 'dossier du projet en lien symbolique');
});
