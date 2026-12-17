#!/usr/bin/env python3
"""Garde-fou du Développeur (hook PreToolUse de Claude Code, session autonome lancée par le moteur).

Le Développeur travaille seul dans UN dépôt (`QG_DEV_REPO`, posé par le moteur) : il modifie, vérifie, commite.
Bloque tout le reste, quoi qu'il arrive : pousser ou mettre en ligne (le Déployeur s'en charge), réécrire l'historique,
changer de branche, toucher au homelab (docker, Dockhand, ssh), commandes système, suppressions récursives hors du
dépôt, écrire hors du dépôt, lire ou écrire des secrets. Code 2 = refusé, la raison part à Claude.
"""
import json
import os
import re
import shlex
import sys

REPO = os.path.realpath(os.environ.get("QG_DEV_REPO") or os.getcwd())
HOME = os.path.expanduser("~")

# un fichier de secrets : .env, .env.local… (pas .env.example), clés, trousseau
SECRET = r"(^|[\s/'\"=<])\.env(\.(?!example\b|sample\b|template\b)[\w.-]+)?(?=$|[\s'\";|&)>])|\.pem\b|id_(rsa|ed25519)|/\.ssh\b|\bsecurity\s+(find|dump)-|\bprintenv\b|^\s*env\s*$"
RULES = [
    (r"\bgit\s+push\b", "pousser : c'est le Déployeur qui met en ligne après toi"),
    (r"(^|[;&|(]\s*)ship(\s|$)|/bin/ship\b", "mettre en ligne : c'est le Déployeur qui lance ship après toi"),
    (r"\bgit\s+(reset\s+--hard|clean\s+-\w*f|branch\s+-[dDmM]|checkout\s+(-[bB]|--\s|\.)|switch|restore\s+(\.|-)|rebase|filter-branch|filter-repo|commit\s+[^|;&]*--amend|stash\s+(drop|clear)|tag\s+-d|update-ref|reflog\s+expire|gc\s+--prune)\b", "réécriture Git ou travail perdu"),
    (r"\bgit\s+checkout\s+(?!-)\S+\s*($|[;&|])", "changer de branche : reste sur main"),
    (r"\bgit\s+(config\s+(--global|--system)|remote\s+(add|set-url|remove|rm))\b", "réglages Git globaux ou dépôt distant"),
    (r"\b(docker|podman|nerdctl|kubectl)\b", "docker : le Développeur ne touche pas au homelab"),
    (r"\bdockhand\b", "Dockhand : le Développeur ne touche pas aux stacks"),
    (r"\b(ssh|scp|sftp|rsync)\b", "connexion à une autre machine"),
    (r"(192\.168\.68\.\d+|lefeyer\.fr)[^|;&]*(-X\s*(POST|PUT|DELETE|PATCH)|--request|--data|-d\s)|(-X\s*(POST|PUT|DELETE|PATCH)|--request)[^|;&]*(192\.168\.68\.\d+|lefeyer\.fr)", "écrire sur un service du homelab"),
    (r"\b(sudo|doas|shutdown|reboot|halt|diskutil|mkfs|launchctl|pkill|killall|crontab|defaults\s+write|csrutil|chflags)\b|\bdd\s+if=", "commande système"),
    (r"\bgh\s+(repo\s+(delete|archive|edit|rename)|release\s+(delete|create)|secret|variable|workflow\s+(run|disable)|run\s+(rerun|cancel)|api\b)", "action sur GitHub"),
    (r"\bnpm\s+(publish|unpublish|deprecate)\b|\b(pnpm|yarn)\s+publish\b", "publier un paquet"),
    (r"\b(truncate|shred)\b|>\s*/dev/(sd|disk)", "effacement de données"),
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


def bash_problem(command: str, cwd: str) -> str | None:
    if re.search(SECRET, command, re.IGNORECASE | re.MULTILINE):
        return "secrets (.env, clés) : le Développeur n'y touche pas"
    for pattern, why in RULES:
        if re.search(pattern, command, re.IGNORECASE):
            return why
    try:
        words = shlex.split(command, posix=True)
    except ValueError:
        words = command.split()
    for i, w in enumerate(words):
        # cd : rester dans le dépôt
        if w == "cd" and i + 1 < len(words):
            target = words[i + 1]
            full = os.path.realpath(os.path.join(cwd, os.path.expanduser(target)))
            if full != REPO and not full.startswith(REPO + os.sep) and full not in ("/tmp", "/private/tmp"):
                return f"sortir du dépôt (cd {target}) : reste dans {REPO}"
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
    for m in re.finditer(r"(?<![0-9&])>>?\s*([^\s;&|]+)", command):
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
