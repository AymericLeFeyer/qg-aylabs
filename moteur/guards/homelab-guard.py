#!/usr/bin/env python3
"""Garde-fou des sessions du Mécano (hook PreToolUse de Claude Code).

Bloque, quoi qu'on ait accepté, toute commande qui peut casser le homelab, le Mac ou un dépôt :
arrêter ou supprimer (conteneurs, stacks, volumes, images), toucher aux stacks vitales, se connecter en SSH,
effacer des fichiers en masse, réécrire l'historique Git, pousser sans `ship`. Code 2 = refusé, la raison
part à Claude, qui doit alors demander à Aymeric de le faire lui-même.
"""
import json
import re
import sys

VITALES = r"(dockhand|pangolin|gerbil|newt|traefik|qg-aylabs)"
RULES = [
    (r"\b(docker|podman|nerdctl)\b[^|;&]*\b(rm|rmi|prune|kill|stop|down|restart|volume|network|system|compose)\b", "docker direct : passe par Dockhand (dockhand deploy/restart)"),
    (r"\bdockhand\s+(down|stop)\b", "arrêter une stack"),
    (r"\bdockhand\s+(deploy|restart|start)\s+[\"']?" + VITALES + r"\b", "stack vitale (accès, proxy, Dockhand, QG) : à faire par Aymeric"),
    (r"\bdockhand\s+api\s+(DELETE|PATCH)\b", "suppression via l'API Dockhand"),
    (r"\bdockhand\s+api\s+\w+\s+\S*/(stop|down|prune|remove|kill|delete|volumes|images|networks)\b", "action destructive via l'API Dockhand"),
    (r"(192\.168\.68\.\d+|lefeyer\.fr|dockhand)[^|;&]*(-X\s*(DELETE|PATCH)|--request\s+(DELETE|PATCH)|/(stop|down|prune|remove|kill|delete)\b)", "appel HTTP destructif vers le homelab"),
    (r"(-X\s*(DELETE|PATCH)|--request\s+(DELETE|PATCH))[^|;&]*(192\.168\.68\.\d+|lefeyer\.fr|dockhand)", "appel HTTP destructif vers le homelab"),
    (r"\b(ssh|scp|sftp|rsync)\b", "connexion directe à une machine"),
    (r"\brm\s+(-\w*\s+)*-\w*[rR]", "suppression récursive"),
    (r"\b(sudo|doas|shutdown|reboot|halt|diskutil|mkfs|dd\s+if=|launchctl\s+(bootout|unload|remove|disable))\b", "commande système"),
    (r"\bgit\s+push\b", "git push nu : utilise ~/.claude/bin/ship"),
    (r"\bship\b[^|;&]*" + VITALES + r"\b", "redéployer une stack vitale : à faire par Aymeric"),
    (r"\b(python3?|node|deno|bun|ruby|perl|osascript)\b.*(192\.168\.68\.\d+|lefeyer\.fr|dockhand|docker\.sock)", "script qui parle au homelab : passe par dockhand"),
    (r"\bgit\s+(reset\s+--hard|clean\s+-\w*f|branch\s+-D|checkout\s+--\s|restore\s+\.|rebase|filter-branch|filter-repo)\b", "réécriture ou perte de travail Git"),
    (r"\bgh\s+(repo\s+(delete|archive|edit)|release\s+delete|secret|api\s+[^|;&]*-X\s*(DELETE|PATCH|PUT))", "action destructive sur GitHub"),
    (r"\b(truncate|shred)\b|>\s*/dev/sd", "effacement de données"),
    (r"(^|[\s;&|])(chmod|chown)\s+-R\b", "droits changés en masse"),
]


def main() -> int:
    try:
        event = json.load(sys.stdin)
    except Exception:
        return 0
    tool = event.get("tool_name", "")
    data = event.get("tool_input") or {}
    if tool == "Bash":
        command = str(data.get("command", ""))
        for pattern, why in RULES:
            if re.search(pattern, command, re.IGNORECASE):
                print(f"Refusé par le garde-fou du Mécano ({why}). Ne cherche pas à le contourner : "
                      f"explique à Aymeric ce qu'il faudrait faire et laisse-le le faire lui-même.", file=sys.stderr)
                return 2
    if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        path = str(data.get("file_path", ""))
        if re.search(r"(/\.claude/|/\.ssh/|/Library/LaunchAgents/|/\.env$|/\.git/)", path):
            print("Refusé par le garde-fou du Mécano : fichier sensible (réglages Claude, SSH, launchd, .env, .git).", file=sys.stderr)
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
