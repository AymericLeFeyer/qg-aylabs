#!/usr/bin/env python3
"""Garde-fou des interventions du Sysadmin (après le GO d'Aymeric sur une tâche Homelab).

Le SSH est permis, mais seulement en root vers les trois nœuds Proxmox (beelink .100, optiplex .101, minix .102).
Sur le Mac lui-même : rien de destructif (pas de sudo, pas de suppression récursive, pas de git push, pas de fichiers
sensibles). Code 2 = refusé, la raison part à Claude.
"""
import json
import re
import sys

NODES = r"root@(192\.168\.68\.10[0-2]|beelink|optiplex|minix)\b"
MAC_RULES = [
    (r"\brm\s+(-\w*\s+)*-\w*[rR]", "suppression récursive sur le Mac"),
    (r"(^|[;&|]\s*)(sudo|doas|shutdown|reboot|halt|diskutil|mkfs)\b", "commande système sur le Mac"),
    (r"\bgit\s+push\b", "git push"),
    (r"\blaunchctl\b", "launchd du Mac"),
    (r"\bdocker\b", "docker sur le Mac"),
]


def check(command: str) -> str | None:
    if re.search(r"\b(scp|sftp|rsync)\b", command):
        return "copie de fichiers entre machines"
    for m in re.finditer(r"\bssh\b([^|;&]*)", command):
        if not re.search(NODES, m.group(1)):
            return "SSH permis seulement en root vers beelink, optiplex et minix"
    # ce qui part en SSH vers un nœud est permis (c'est l'intervention validée) ; le reste tourne sur le Mac
    local = re.sub(r"\bssh\b[^'\"]*(['\"])(?:(?!\1).)*\1", " ", command)
    for pattern, why in MAC_RULES:
        if re.search(pattern, local, re.IGNORECASE):
            return why
    return None


def main() -> int:
    try:
        event = json.load(sys.stdin)
    except Exception:
        return 0
    tool = event.get("tool_name", "")
    data = event.get("tool_input") or {}
    if tool == "Bash":
        why = check(str(data.get("command", "")))
        if why:
            print(f"Refusé par le garde-fou de l'intervention ({why}). Arrête-toi et explique-le dans ton compte rendu.", file=sys.stderr)
            return 2
    if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        print("Refusé : une intervention ne modifie aucun fichier du Mac.", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
