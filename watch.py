#!/usr/bin/env python3
"""Check upstream Mihon/Keiyoushi repos for commits touching tracked Mekuri extensions.

Usage:
  ./watch.py                 # list new upstream commits for all tracked extensions
  ./watch.py diff <id>       # print commit patches since synced sha for <id>
  ./watch.py mark <id> <sha> # record <sha> as synced in upstream.json
"""
import json, os, sys, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
UPSTREAM = ROOT / "upstream.json"


def gh(path: str, accept: str = "application/vnd.github+json"):
    req = urllib.request.Request(f"https://api.github.com/{path}")
    req.add_header("Accept", accept)
    req.add_header("User-Agent", "mekuri-ext-watch")
    tok = os.environ.get("GITHUB_TOKEN")
    if tok:
        req.add_header("Authorization", f"Bearer {tok}")
    with urllib.request.urlopen(req, timeout=20) as r:
        body = r.read().decode("utf-8", errors="replace")
        return body if "diff" in accept else json.loads(body)


def new_commits(entry: dict) -> list[dict]:
    repo = entry["repo"]
    synced = entry.get("synced", "")
    since = entry.get("since", "")
    seen = {}
    for p in entry["paths"]:
        params = {"path": p, "per_page": 10}
        if since:
            params["since"] = since
        q = urllib.parse.urlencode(params)
        for c in gh(f"repos/{repo}/commits?{q}"):
            sha = c["sha"]
            if synced and sha.startswith(synced):
                break
            if since and c["commit"]["committer"]["date"] <= since:
                break
            seen[sha] = c
    return sorted(seen.values(), key=lambda c: c["commit"]["committer"]["date"], reverse=True)


def cmd_check(data: dict):
    any_new = False
    for ext_id, entry in sorted(data.items()):
        commits = new_commits(entry)
        if not commits:
            print(f"OK   {ext_id:12s} (synced {entry.get('synced', '-')})")
            continue
        any_new = True
        print(f"NEW  {ext_id:12s} ({len(commits)} commit(s) since {entry.get('synced', '-')})")
        for c in commits[:5]:
            msg = c["commit"]["message"].splitlines()[0]
            date = c["commit"]["committer"]["date"][:10]
            print(f"     {c['sha'][:7]} {date} {msg}")
    if any_new:
        print("\nRun `./watch.py diff <id>` to inspect upstream patches.")


def cmd_diff(data: dict, ext_id: str):
    if ext_id not in data:
        sys.exit(f"Unknown extension id: {ext_id}")
    entry = data[ext_id]
    commits = new_commits(entry)
    if not commits:
        print(f"{ext_id}: up to date ({entry.get('synced', '-')})")
        return
    repo = entry["repo"]
    for c in reversed(commits):
        sha = c["sha"]
        print(f"=== {sha[:7]} {c['commit']['committer']['date'][:10]} {c['commit']['message'].splitlines()[0]} ===")
        print(gh(f"repos/{repo}/commits/{sha}", accept="application/vnd.github.diff"))


def cmd_mark(data: dict, ext_id: str, sha: str):
    if ext_id not in data:
        sys.exit(f"Unknown extension id: {ext_id}")
    info = gh(f"repos/{data[ext_id]['repo']}/commits/{sha}")
    data[ext_id]["synced"] = info["sha"][:7]
    data[ext_id]["since"] = info["commit"]["committer"]["date"]
    UPSTREAM.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"Marked {ext_id} synced at {info['sha'][:7]} ({data[ext_id]['since'][:10]})")


def main():
    data = json.loads(UPSTREAM.read_text(encoding="utf-8"))
    args = sys.argv[1:]
    if not args:
        cmd_check(data)
    elif args[0] == "diff" and len(args) == 2:
        cmd_diff(data, args[1])
    elif args[0] == "mark" and len(args) == 3:
        cmd_mark(data, args[1], args[2])
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
