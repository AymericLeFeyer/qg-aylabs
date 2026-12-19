#!/usr/bin/env python3
"""Garde-fou du Développeur (hook PreToolUse de Claude Code, session autonome lancée par le moteur).

Le Développeur travaille seul dans UN dépôt (`QG_DEV_REPO`, posé par le moteur) : il modifie, vérifie, commite.
Bloque tout le reste, quoi qu'il arrive : pousser ou mettre en ligne (le Déployeur s'en charge), réécrire l'historique,
changer de branche, toucher au homelab (docker, Dockhand, ssh), commandes système, suppressions récursives hors du
dépôt, écrire hors du dépôt, lire ou écrire des secrets. Code 2 = refusé, la raison part à Claude.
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
    (r"\bgh\s+(repo\s+(delete|archive|edit|rename)|release\s+(delete|create)|secret|variable|workflow\s+(run|disable)|run\s+(rerun|cancel)|api\b)", "action sur GitHub"),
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
    if re.search(r"\$\(|`|<\(|>\(|(?<![0-9&])>(?!\s*/dev/null|&)", code) or re.search(INTERPRETER, code):
        return False
    for words in segments(code.replace("\n", ";")):
        prog = words[0]
        if prog == "cd":
            continue
        if prog == "git" and len(words) > 1 and words[1] in READONLY_GIT and not any(w.startswith(("-d", "-D", "-m", "-M", "--delete", "--move", "--set-", "--unset", "--output", "--ext-diff", "--textconv")) or w in ("add", "remove", "rm", "rename", "set-url") for w in words[2:]):
            continue
        if prog == "sed" and not any(w.startswith("-i") or w == "--in-place" for w in words[1:]):
            continue
        if prog == "find" and not any(w in ("-exec", "-execdir", "-ok", "-okdir", "-delete", "-fprint", "-fprintf", "-fls") for w in words[1:]):
            continue
        # sort -o / tree -o écrivent un fichier, rg --pre lance un programme
        if prog in READONLY and not (prog in ("sort", "tree") and any(w.startswith(("-o", "--output")) for w in words[1:])) \
                and not (prog == "rg" and any(w.startswith("--pre") for w in words[1:])):
            continue
        return False
    return True


def bash_problem(command: str, cwd: str) -> str | None:
    code = code_of(command)
    if re.search(SECRET, code, re.IGNORECASE | re.MULTILINE):
        return "secrets (.env, clés) : le Développeur n'y touche pas"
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
    for m in re.finditer(r"(?<![0-9&])>>?\s*([^\s;&|]+)", shell):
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
            why = f"écrire hors du dépôt ({p})"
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
