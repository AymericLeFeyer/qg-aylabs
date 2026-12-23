#!/usr/bin/env python3
"""Garde-fou du Développeur (hook PreToolUse de Claude Code, session autonome lancée par le moteur).

Le Développeur travaille seul dans UN dépôt (`QG_DEV_REPO`, posé par le moteur) : il modifie, vérifie, commite.
Bloque tout le reste, quoi qu'il arrive : pousser ou mettre en ligne (le Déployeur s'en charge), réécrire l'historique,
changer de branche, toucher au homelab (docker, Dockhand, ssh), commandes système, suppressions récursives hors du
dépôt, écrire hors du dépôt (sauf un souvenir dans la mémoire du projet, voir memory_ok), lire ou écrire des secrets. Code 2 = refusé, la raison part à Claude.
Il juge la commande, pas le texte qu'elle transporte : un message de commit ou un heredoc (sauf vers un interpréteur) ne
compte pas, et une commande de pure lecture (grep, cat, git log…) peut chercher n'importe quel mot et lire un autre dépôt
de ~/Git. Les secrets restent interdits même en lecture.
"""
import json
import os
import re
import shlex
import sys

REPO = os.path.realpath(os.environ.get("QG_DEV_REPO") or os.getcwd())
HOME = os.path.expanduser("~")

# un fichier de secrets : .env, .env.local… (pas .env.example), clés, trousseau
SECRET = r"(^|[\s/'\"=<])\.env(\.(?!example\b|sample\b|template\b)[\w.-]+)?(?=$|[\s'\";|&)>])|\.pem\b|id_(rsa|ed25519)|/\.ssh\b|\bsecurity\s+(find|dump)-|\bprintenv\b|^\s*env\s*$|\.credentials\b|\bkeychain\b"
RULES = [
    (r"\bgit\s+push\b", "pousser : c'est le Déployeur qui met en ligne après toi"),
    (r"(^|[;&|(]\s*)ship(\s|$)|/bin/ship\b", "mettre en ligne : c'est le Déployeur qui lance ship après toi"),
    (r"\bgit\s+(reset\s+--hard|clean\s+-\w*f|branch\s+-[dDmM]|checkout\s+(-[bB]|--\s|\.)|switch|restore\s+(\.|-)|rebase|filter-branch|filter-repo|commit\s+[^|;&]*--amend|stash\s+(drop|clear)|tag\s+-d|update-ref|reflog\s+expire|gc\s+--prune)\b", "réécriture Git ou travail perdu"),
    (r"\bgit\s+checkout\s+(?!-)\S+\s*($|[;&|])", "changer de branche : reste sur la tienne (main, ou la branche qg/… de ta copie)"),
    (r"\bgit\s+(config\s+(--global|--system)|remote\s+(add|set-url|remove|rm))\b", "réglages Git globaux ou dépôt distant"),
    (r"\b(docker|podman|nerdctl|kubectl)\b", "docker : le Développeur ne touche pas au homelab"),
    (r"\bdockhand\b", "Dockhand : le Développeur ne touche pas aux stacks"),
    (r"\b(ssh|scp|sftp|rsync)\b", "connexion à une autre machine"),
    (r"(192\.168\.68\.\d+|lefeyer\.fr)[^|;&]*(-X\s*(POST|PUT|DELETE|PATCH)|--request|--data|-d\s)|(-X\s*(POST|PUT|DELETE|PATCH)|--request)[^|;&]*(192\.168\.68\.\d+|lefeyer\.fr)", "écrire sur un service du homelab"),
    (r"\b(sudo|doas|shutdown|reboot|halt|diskutil|mkfs|launchctl|pkill|killall|crontab|defaults\s+write|csrutil|chflags)\b|\bdd\s+if=", "commande système"),
    # relancer les jobs en échec d'un run (gh run rerun <id> --failed [-R owner/dépôt]) n'est pas destructif : permis
    # (22/12, panne passagère de l'API GitHub) ; --failed obligatoire (un run réussi, une release, n'est jamais rejoué) ;
    # toute autre forme de rerun, et le reste de gh en écriture, non
    (r"\bgh\s+(repo\s+(delete|archive|edit|rename)|release\s+(delete|create)|secret|variable|workflow\s+(run|disable)|run\s+cancel|api\b)"
     r"|\bgh\s+run\s+rerun\b(?!(?=[^;&|\n]*\s\d+\b)(?=[^;&|\n]*\s--failed\b)(\s+(\d+|--failed|(-R|--repo)(\s+|=)[\w.-]+/[\w.-]+))+\s*($|[;&|\n]))", "action sur GitHub"),
    (r"\bnpm\s+(publish|unpublish|deprecate)\b|\b(pnpm|yarn)\s+publish\b", "publier un paquet"),
    # en position de commande ou avec ses options : pas la classe Tailwind « truncate » ni f.truncate() d'un script
    (r"(^|[;&|(]\s*|\n\s*|\bxargs\s+)(truncate|shred)(\s|$)|\btruncate\s+(-s|--size|-r|--reference)|\bshred\s+-|>\s*/dev/(sd|disk)", "effacement de données"),
    (r"(^|[\s;&|])(chmod|chown)\s+-R\b", "droits changés en masse"),
    (r"(/\.claude\b|~/\.claude\b|Library/LaunchAgents|/Library/Application Support)", "réglages de Claude ou du Mac"),
]


def inside(p: str, cwd: str) -> bool:
    """Le chemin reste-t-il dans le dépôt (et n'est pas le dépôt lui-même ni son .git) ?"""
    if not p or p.startswith("$") or "`" in p or p.startswith("~"):
        return False
    full = os.path.realpath(os.path.join(cwd, p))
    if full == REPO or not full.startswith(REPO + os.sep):
        return False
    rel = os.path.relpath(full, REPO)
    return rel.split(os.sep)[0] != ".git"


# ─── mémoire du projet (23/12) : le Tech lead y ajoute ou met à jour un souvenir, rien d'autre sous ~/.claude ───
# Claude Code range la mémoire d'un dossier dans ~/.claude/projects/<chemin encodé>/memory/ (tout caractère autre qu'une
# lettre ou un chiffre devient « - » : ~/Git/.qg-copies/x-<id> → -Users-…-Git--qg-copies-x-<id>). Une copie du Tech lead
# (~/Git/.qg-copies/<dépôt>-<demande>, moteur/copies.ts) a droit à sa mémoire et à celle du dépôt d'origine.
# Seulement Write / Edit / MultiEdit d'un <nom>.md posé directement dans memory/ (MEMORY.md compris) ; pas de sous-dossier,
# pas de lien symbolique, pas de fichier vidé ; Bash n'y écrit ni n'y supprime rien (règle « réglages de Claude »).
UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
MEMORY_FILE = re.compile(r"\w[\w.-]*\.md", re.ASCII)


def encoded(path: str) -> str:
    return re.sub(r"[^A-Za-z0-9]", "-", path)


def origin_of_copy() -> str | None:
    """Le dépôt d'origine d'une copie <racine>/.qg-copies/<dépôt>-<demande> : <racine>/<dépôt>, s'il existe."""
    parent = os.path.dirname(REPO)
    if os.path.basename(parent) != ".qg-copies":
        return None
    name, base = os.path.basename(REPO), os.path.dirname(parent)
    m = re.fullmatch(rf"(.+)-{UUID}", name)
    if m:
        cand = m.group(1)
    else:
        # demande au nom inattendu : le dépôt que git désigne, s'il colle au nom de la copie
        import subprocess
        try:
            common = subprocess.run(["git", "-C", REPO, "rev-parse", "--path-format=absolute", "--git-common-dir"],
                                    capture_output=True, text=True, timeout=10).stdout.strip()
        except Exception:
            return None
        origin = os.path.dirname(os.path.realpath(common)) if common.endswith(os.sep + ".git") else ""
        cand = os.path.basename(origin)
        if not origin or os.path.dirname(origin) != base or not name.startswith(cand + "-"):
            return None
    if not cand or cand.startswith(".") or os.sep in cand:
        return None
    origin = os.path.join(base, cand)
    return os.path.realpath(origin) if os.path.isdir(origin) else None


def memory_dirs() -> list[str]:
    projects = os.path.realpath(os.path.join(HOME, ".claude", "projects"))
    out = []
    for d in filter(None, [REPO, origin_of_copy()]):
        mem = os.path.join(projects, encoded(d), "memory")
        # memory/ lui-même ne doit pas être un lien vers ailleurs
        if os.path.realpath(mem) == mem:
            out.append(mem)
    return out


def memory_ok(p: str, cwd: str) -> bool:
    """Un souvenir de la mémoire du projet travaillé : <memory>/<nom>.md, ni lien symbolique ni lien dur."""
    # « .. » refusé : Claude Code réduit le chemin comme du texte, le système suit les liens, ce ne serait pas le même
    if not p or p.startswith("$") or "`" in p or p.startswith("~") or ".." in p.split("/"):
        return False
    full = os.path.join(cwd, p)
    name = os.path.basename(full)
    if not MEMORY_FILE.fullmatch(name) or os.path.islink(full):
        return False
    if os.path.isfile(full) and os.stat(full).st_nlink > 1:
        return False
    folder = os.path.realpath(os.path.dirname(full))
    return folder in memory_dirs() and os.path.realpath(full) == os.path.join(folder, name)


def emptied(tool: str, data: dict, cwd: str) -> bool:
    """Le souvenir sortirait-il vide de ce Write / Edit / MultiEdit ? (le vider = le supprimer)"""
    if tool == "Write":
        return "content" in data and not str(data["content"]).strip()
    try:
        with open(os.path.join(cwd, str(data.get("file_path"))), encoding="utf-8") as f:
            text = f.read()
    except (OSError, UnicodeError):
        return False  # pas de fichier à vider
    for e in data.get("edits") or [data]:
        old, new = str(e.get("old_string") or ""), str(e.get("new_string") or "")
        if old:
            text = text.replace(old, new) if e.get("replace_all") else text.replace(old, new, 1)
    return not text.strip()


GIT = os.path.realpath(os.path.join(HOME, "Git"))
# un interpréteur peut exécuter un texte : alors le texte compte comme une commande
INTERPRETER = r"\b(bash|sh|zsh|fish|eval|exec|source|python3?|node|deno|bun|perl|ruby|php|osascript|xargs|parallel|watch)\b|(^|[;&|]\s*)\.\s"
# lecture seule : ces commandes ne changent rien, les mots qu'elles cherchent ou lisent ne sont pas des actions
READONLY = {"cat", "head", "tail", "less", "grep", "egrep", "rg", "ls", "tree", "wc", "file", "stat", "du", "pwd", "echo",
            "printf", "sort", "uniq", "cut", "tr", "diff", "jq", "basename", "dirname", "realpath", "which", "true", "test"}
READONLY_GIT = {"log", "show", "diff", "status", "grep", "blame", "ls-files", "rev-parse", "branch", "remote", "describe", "shortlog"}


# heredoc : <<EOF … EOF, <<'EOF', <<-EOF
HEREDOC = r"<<-?\s*(['\"]?)(\w+)\1([^\n]*)\n.*?\n\s*\2\s*(?=\n|$)"


def shell_of(command: str) -> str:
    """Le shell seul, sans le corps des heredocs : c'est là que se jugent cd, rm -r et redirections (un « > » ou
    « <QG_URL>/api/team » dans un script Python envoyé par heredoc n'est pas une redirection du shell)."""
    return re.sub(HEREDOC, r"<<\2\3", command, flags=re.DOTALL)


def code_of(command: str) -> str:
    """La commande sans le texte qu'elle transporte : corps des heredocs et message de commit (-m). Un interpréteur
    se cherche dans la commande elle-même : un « ```sh » ou un « bash » dans une doc envoyée à cat n'en est pas un."""
    out = shell_of(command)
    # git commit -m "…" / --message '…' (plusieurs -m possibles)
    out = re.sub(r"(\s(?:-m|--message)(?:\s+|=))(\"(?:[^\"\\]|\\.)*\"|'[^']*')", r"\1''", out)
    if re.search(INTERPRETER, out):
        return command
    return out


def segments(code: str) -> list[list[str]]:
    """Les commandes simples (séparées par ; && || | et sauts de ligne), en mots."""
    try:
        lex = shlex.shlex(code, posix=True, punctuation_chars=";&|")
        lex.whitespace_split = True
        lex.commenters = ""
        tokens = list(lex)
    except ValueError:
        return [code.split()]
    out, cur = [], []
    for t in tokens:
        if t and set(t) <= set(";&|"):
            if cur:
                out.append(cur)
            cur = []
        else:
            cur.append(t)
    if cur:
        out.append(cur)
    return out


def read_only(code: str) -> bool:
    """Rien que de la lecture (et des cd) : pas de substitution de commande, pas de redirection vers un fichier."""
    # toute redirection vers un fichier, même précédée d'un descripteur (1>, 2>>, &>) ; pas 2>&1, >&-, >/dev/null
    if re.search(r"\$\(|`|<\(|>\(|>(?!>|\s*/dev/(null|stdout|stderr)\b|&[\d-])", code) or re.search(INTERPRETER, code):
        return False
    for words in segments(code.replace("\n", ";")):
        prog = words[0]
        if prog == "cd":
            continue
        if prog == "git" and len(words) > 1 and words[1] in READONLY_GIT and not any(w.startswith(("-d", "-D", "-m", "-M", "--delete", "--move", "--set-", "--unset", "--output", "--ext-diff", "--textconv")) or w in ("add", "remove", "rm", "rename", "set-url") for w in words[2:]):
            continue
        # sed : ni -i (même groupé, « -ni »), ni la commande ou le drapeau w, qui écrivent un fichier
        if prog == "sed" and not any(re.match(r"-[A-Za-z]*i|--in-place", w) or re.search(r"(^|[;{}\n$\d]|/[gpiIm\d]*)\s*[wW]\s+\S", w) for w in words[1:]):
            continue
        if prog == "find" and not any(w in ("-exec", "-execdir", "-ok", "-okdir", "-delete", "-fprint", "-fprintf", "-fls") for w in words[1:]):
            continue
        # sort -o (même groupé, « -uo ») / tree -o / less -o / uniq entrée sortie écrivent un fichier, rg --pre lance un programme
        if prog in READONLY and not (prog in ("sort", "tree", "less") and any(re.match(r"-[A-Za-z]*[oO]|--output|--log-file", w) for w in words[1:])) \
                and not (prog == "uniq" and len([w for w in words[1:] if (w == "-" or not w.startswith("-")) and not w.isdigit() and ">" not in w]) > 1) \
                and not (prog == "rg" and any(w.startswith("--pre") for w in words[1:])):
            continue
        return False
    return True


# ─── arrêter un processus : seulement ceux que la session a lancés ───
# kill <pid>, kill $(lsof -ti tcp:PORT), lsof -ti tcp:PORT | xargs kill, pkill -f <motif>, killall <nom> : permis si TOUS
# les processus visés sont à la session (descendants du processus claude qui la porte, ou orphelins nés pendant la
# session dans le dépôt, comme un « npm run dev & ») ; refusé sinon. Le cas du 19/12 : un serveur de test sur le port
# 3391 que le Tech lead ne pouvait plus arrêter, laissé à Aymeric.
# le mot n'importe où (préfixes exec, env, nohup, /bin/…, if/then, sh -c…), quotes et \ retirés (« ki''ll », « \kill »)
KILL = r"(?<![\w.-])(kill|pkill|killall)(?![\w.-])"
# arrêter depuis un script : refusé, il faut passer par kill <pid>
SCRIPT_KILL = r"\b(os\.kill|os\.killpg|process\.kill|signal\.pthread_kill)\s*\("


def bare(code: str) -> str:
    """Le texte sans quotes ni barres obliques inverses : « 'kill' », « ki''ll » et « \\kill » redeviennent kill."""
    return re.sub(r"[\\'\"]", "", code)
SIGNAL = re.compile(r"^-(\d+|[A-Z][A-Z0-9]*|SIG\w+)$")


def ps_table() -> dict[int, tuple[int, int, str]]:
    """pid → (ppid, âge en secondes, commande)."""
    import subprocess
    out = subprocess.run(["ps", "-axo", "pid=,ppid=,etime=,command="], capture_output=True, text=True, timeout=10,
                         env={**os.environ, "LC_ALL": "C"}).stdout
    table = {}
    for line in out.splitlines():
        parts = line.split(None, 3)
        if len(parts) < 3 or not parts[0].isdigit():
            continue
        d, _, hms = parts[2].rpartition("-")
        secs = 0
        for x in hms.split(":"):
            secs = secs * 60 + int(x or 0)
        table[int(parts[0])] = (int(parts[1]), secs + int(d or 0) * 86400, parts[3] if len(parts) > 3 else "")
    return table


def session_root(table: dict[int, tuple[int, int, str]]) -> int | None:
    """Le processus claude qui porte la session (le hook en descend) ; QG_GUARD_ROOT_PID pour les tests."""
    forced = os.environ.get("QG_GUARD_ROOT_PID", "")
    if forced.isdigit():
        return int(forced)
    pid = os.getppid()
    for _ in range(12):
        if pid not in table or pid <= 1:
            return None
        # le chemin de l'app peut contenir des espaces (« Application Support/Claude/…/MacOS/claude --… »)
        if re.match(r"^(\S*/)?claude(\s|$)|^/.*?/claude(\s|$)", table[pid][2]) or "@anthropic-ai/claude-code" in table[pid][2]:
            return pid
        pid = table[pid][0]
    return None


def cwd_of(pid: int) -> str:
    import shutil
    import subprocess
    lsof = shutil.which("lsof") or "/usr/sbin/lsof"
    out = subprocess.run([lsof, "-a", "-p", str(pid), "-d", "cwd", "-Fn"], capture_output=True, text=True, timeout=10).stdout
    return next((l[1:] for l in out.splitlines() if l.startswith("n")), "")


def producer_pids(cmd: str) -> list[int] | None:
    """Les pid donnés par `lsof -t …` ou `pgrep …` (lancés ici, sans shell) ; None si ce n'est pas l'un des deux."""
    import shutil
    import subprocess
    cmd = cmd.strip()
    if re.search(r"[`$;&|<>]", cmd):
        return None
    try:
        words = shlex.split(cmd)
    except ValueError:
        return None
    if not words or os.path.basename(words[0]) not in ("lsof", "pgrep"):
        return None
    if os.path.basename(words[0]) == "lsof":
        words[0] = shutil.which("lsof") or "/usr/sbin/lsof"
    try:
        out = subprocess.run(words, capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return None
    lines = [l.strip() for l in out.splitlines() if l.strip()]
    if any(not l.isdigit() for l in lines):
        return None
    return [int(l) for l in lines]


def kill_targets(code: str) -> list[int] | str:
    """Tous les pid que la commande veut arrêter, ou la raison de refuser (on ne sait pas lesquels)."""
    import subprocess
    targets: list[int] = []
    for st in re.split(r"\s*(?:;|&&|\|\||\n|(?<![>&|])&(?![&>]))\s*", code):
        if not re.search(KILL, bare(st)):
            continue
        if "`" in st:
            return "arrêter un processus désigné par `…` : donne son pid, son port ou son motif"
        xargs = re.search(r"\|\s*xargs\s+(?:-\S+\s+)*kill\b", st)
        if xargs:
            pids = producer_pids(st[:xargs.start()])
            if pids is None:
                return "arrêter des processus : seulement `lsof -ti tcp:PORT | xargs kill` ou `pgrep … | xargs kill`"
            targets += pids
            continue
        # kill $(lsof -ti tcp:3391) / kill $(pgrep -f …)
        for inner in re.findall(r"\$\(([^()]*)\)", st):
            pids = producer_pids(inner)
            if pids is None:
                return "arrêter des processus : seulement kill $(lsof -ti tcp:PORT) ou kill $(pgrep …)"
            targets += pids
        st = re.sub(r"\$\(([^()]*)\)", " ", st)
        try:
            words = shlex.split(st)
        except ValueError:
            return "commande kill illisible"
        # les préfixes (exec, env, nohup, timeout 1, then…) tombent ; le kill qui suit est jugé comme les autres
        while words and os.path.basename(words[0]) not in ("kill", "pkill", "killall"):
            words.pop(0)
        if not words:
            return "arrêter un processus : la commande kill doit venir en tête"
        prog, args = os.path.basename(words[0]), words[1:]
        if prog == "kill":
            skip, signal, n0 = False, False, len(targets)
            for a in args:
                if skip:
                    skip = False
                    continue
                if a in ("-s", "-n") and not signal:
                    skip, signal = True, True
                elif a == "-l" or a.startswith("%"):
                    continue
                elif SIGNAL.match(a) and not signal and len(targets) == n0:
                    # un seul signal, en tête ; ensuite un « -123 » serait un groupe de processus (« kill -9 -1 » : tout)
                    signal = True
                elif a.isdigit() and int(a) > 1:
                    targets.append(int(a))
                else:
                    return f"arrêter le processus « {a} » : donne un pid"
        else:
            opts = [a for a in args if not SIGNAL.match(a)]
            if prog == "killall":
                if any(a.startswith("-") for a in opts):
                    return "killall avec options : utilise kill <pid> ou pkill -f <motif>"
                queries = [["pgrep", "-x", n] for n in opts]
            else:
                queries = [["pgrep", *opts]]
            for q in queries:
                r = subprocess.run(q, capture_output=True, text=True, timeout=10)
                if r.returncode > 1:
                    return f"{prog} : motif refusé par pgrep ({r.stderr.strip()[:80]})"
                targets += [int(x) for x in r.stdout.split() if x.isdigit()]
    return targets


def kill_problem(code: str, cwd: str) -> str | None:
    """None si chaque processus visé est à la session ; sinon la raison."""
    targets = kill_targets(code)
    if isinstance(targets, str):
        return targets
    if not targets:
        return None
    table = ps_table()
    root = session_root(table)
    if root is None or root not in table:
        return "arrêter un processus : session introuvable, on ne sait pas lequel est à toi"
    mine, todo = set(), [root]
    while todo:
        p = todo.pop()
        for pid, (ppid, _, _) in table.items():
            if ppid == p and pid not in mine:
                mine.add(pid)
                todo.append(pid)
    ancestors, p = set(), root
    while p in table and p > 1:
        ancestors.add(p)
        p = table[p][0]
    age = table[root][1]
    for pid in set(targets):
        if pid in ancestors or pid == os.getpid():
            return f"arrêter le processus {pid} : c'est ta propre session"
        if pid in mine or pid not in table:
            continue
        # orphelin né pendant la session (« npm run dev & » dont le shell est fini), qui tourne dans le dépôt, et
        # ses enfants : « (npm start &) » d'un testeur laisse npm orphelin et le serveur node en dessous
        p, ok = pid, False
        while p in table and p > 1 and table[p][1] <= age:
            if p in mine:
                ok = True
                break
            if table[p][0] == 1:
                where = os.path.realpath(cwd_of(p) or "/")
                ok = where == REPO or where.startswith(REPO + os.sep)
                break
            p = table[p][0]
        if ok:
            continue
        return f"arrêter le processus {pid} ({table[pid][2][:60]}) : il n'a pas été lancé par ta session"
    return None


def bash_problem(command: str, cwd: str) -> str | None:
    code = code_of(command)
    if re.search(SECRET, code, re.IGNORECASE | re.MULTILINE):
        return "secrets (.env, clés) : le Développeur n'y touche pas"
    # arrêter un processus : permis pour ceux de la session (pkill et killall ne sont plus alors des « commandes système »)
    if re.search(SCRIPT_KILL, code):
        return "arrêter un processus depuis un script : utilise kill <pid>, pkill -f ou lsof -ti tcp:PORT | xargs kill"
    if not read_only(code) and re.search(KILL, bare(code)):
        try:
            why = kill_problem(code, cwd)
        except Exception as e:  # dans le doute, on refuse (une erreur du hook laisserait passer la commande)
            why = f"arrêter un processus : vérification impossible ({type(e).__name__})"
        if why:
            return why
        code = re.sub(r"\b(pkill|killall)\b", "kill", code)
    looking = read_only(code)
    if not looking:
        for pattern, why in RULES:
            if re.search(pattern, code, re.IGNORECASE):
                return why
    shell = shell_of(code)
    try:
        words = shlex.split(shell, posix=True)
    except ValueError:
        words = shell.split()
    for i, w in enumerate(words):
        # cd : rester dans le dépôt ; pour lire seulement, un autre dépôt de ~/Git aussi
        if w == "cd" and i + 1 < len(words):
            target = words[i + 1]
            full = os.path.realpath(os.path.join(cwd, os.path.expanduser(target)))
            if full == REPO or full.startswith(REPO + os.sep) or full in ("/tmp", "/private/tmp"):
                continue
            if looking and full.startswith(GIT + os.sep):
                continue
            return f"sortir du dépôt (cd {target}) : reste dans {REPO}" + (" (lire un autre dépôt de ~/Git est permis, sans rien y changer)" if full.startswith(GIT + os.sep) else "")
        # rm -r : seulement des chemins relatifs, dans le dépôt
        if w == "rm":
            args = []
            for x in words[i + 1:]:
                if x in (";", "&&", "||", "|", "&"):
                    break
                args.append(x)
            flags = "".join(a for a in args if a.startswith("-"))
            if re.search(r"[rR]|recursive", flags):
                paths = [a for a in args if not a.startswith("-")]
                if not paths or any(not inside(p, cwd) or any(c in p for c in "*?") for p in paths):
                    return "suppression récursive hors du dépôt (ou avec un joker)"
    # redirection vers un fichier hors du dépôt
    for m in re.finditer(r">>?\s*([^\s;&|<>]+)", shell):
        target = m.group(1)
        if target.startswith("/dev/null") or target.startswith("&"):
            continue
        full = os.path.realpath(os.path.join(cwd, os.path.expanduser(target)))
        if not (full.startswith(REPO + os.sep) or full.startswith("/tmp/") or full.startswith("/private/tmp/") or full.startswith("/private/var/folders/")):
            return f"écrire hors du dépôt ({target})"
    return None


def main() -> int:
    try:
        event = json.load(sys.stdin)
    except Exception:
        return 0
    tool = event.get("tool_name", "")
    data = event.get("tool_input") or {}
    cwd = event.get("cwd") or os.getcwd()
    why = None
    if tool == "Bash":
        why = bash_problem(str(data.get("command", "")), cwd)
    elif tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        p = str(data.get("file_path") or data.get("notebook_path") or "")
        if not inside(p, cwd):
            if tool == "NotebookEdit" or not memory_ok(p, cwd) or emptied(tool, data, cwd):
                why = (f"écrire hors du dépôt ({p}) ; seule la mémoire du projet est permise : un <nom>.md (ou MEMORY.md) "
                       f"directement dans ~/.claude/projects/<dépôt encodé>/memory/, ajout ou mise à jour")
        elif re.search(r"(^|/)\.env(\.(?!example$|sample$|template$)[\w.-]+)?$|\.pem$|/\.github/workflows/", p):
            why = "fichier sensible (.env, clé, pipeline GitHub)"
    elif tool in ("Read", "Grep", "Glob"):
        p = str(data.get("file_path") or data.get("path") or "")
        if re.search(r"(^|/)\.env(\.(?!example$|sample$|template$)[\w.-]+)?$|\.pem$|/\.ssh/|id_(rsa|ed25519)", p):
            why = "secrets (.env, clés) : le Développeur n'y touche pas"
    if why:
        print(f"Refusé par le garde-fou du Développeur ({why}). Ne cherche pas à le contourner : arrête-toi et "
              f"explique dans ton compte rendu ce qu'Aymeric devrait faire lui-même.", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
