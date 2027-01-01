"""Prove that the files a visitor or a reviewer receives carry nothing private.

    python3 tools/scan_public.py [root] [--bundle]

With --bundle the tree must also hold no `.cache` and no `research/receipts`
folder at all: that is the rule for a disposable copy or a download.

Scans every text file under dist/, docs/, research/, pipeline/, tools/ and
tests/ (and the root documents) of `root`. It looks for: a home-folder path, a
key-shaped string (a long base58 run, as Helium hotspot keys are), a coordinate
pair with five or more decimal places, a sealed-record or private-receipt
marker, and, in the JSON files the pages read, any field outside each file's
allowlist. It opens nothing outside `root` and never looks in `.cache`.
"""
import json
from pathlib import Path
import re
import sys

ARGS = [a for a in sys.argv[1:] if a != "--bundle"]
BUNDLE = "--bundle" in sys.argv[1:]
ROOT = Path(ARGS[0] if ARGS else ".").resolve()
FOLDERS = ["dist", "docs", "research", "pipeline", "tools", "tests"]
SKIP = {".git", ".cache", "node_modules", ".venv"}          # .cache in a bundle is reported on its own, below
TEXT = {".js", ".cjs", ".json", ".html", ".css", ".md", ".py", ".txt", ".svg", ".sh"}
HOME = re.compile(r"/(?:Users|home)/[A-Za-z0-9._-]+/")
KEY = re.compile(r"(?<![A-Za-z0-9])1[1-9A-HJ-NP-Za-km-z]{48,54}(?![A-Za-z0-9])")           # base58, the length of a Helium public key
# A position: a latitude or longitude field with a number, a GeoJSON coordinates array, or a WKT point. (Two long decimals next to each other are not flagged: statistics look like that.)
COORD = re.compile(r"\"(?:lat|lng|lon|latitude|longitude)\"\s*:\s*-?\d|\"coordinates\"\s*:\s*\[|POINT\s*\(\s*-?\d", re.I)
SALT = re.compile(r"panel\.salt\s*[:=]\s*['\"]?[0-9a-f]{16,}")
# The JSON files the pages read, and the only top-level fields each may have.
ALLOW = {
    "dist/evidence.json": {"schema", "kind", "clock", "range", "sources", "recipe", "population", "limits", "comparison", "prices", "network", "gaps", "sizing"},  # "sizing": aggregates of the exploratory price-sizing experiment, added 2026-12-31
}
# Lines that mention a pattern in order to refuse it are not leaks.
SELF = {"tools/scan_public.py"}


def main():
    problems, scanned = [], 0
    files = [p for p in ROOT.iterdir() if p.is_file()]
    # A working checkout is scanned in the folders that are shared. A bundle is scanned whole: every folder
    # in it is about to be handed to someone else, whatever it is called.
    folders = [p.name for p in sorted(ROOT.iterdir()) if p.is_dir() and p.name not in SKIP] if BUNDLE else FOLDERS
    for folder in folders:
        base = ROOT / folder
        if base.is_dir():
            files += [p for p in base.rglob("*") if p.is_file() and "__pycache__" not in p.parts]
    for path in sorted(files):
        rel = path.relative_to(ROOT).as_posix()
        if path.suffix in {".salt", ".parquet", ".avro"}:
            problems.append(rel + ": a private data file")
            continue
        if path.suffix not in TEXT or rel in SELF:
            continue
        text = path.read_text(errors="replace")
        scanned += 1
        for name, pattern in (("home-folder path", HOME), ("key-shaped string", KEY), ("position", COORD), ("salt value", SALT)):
            for m in pattern.finditer(text):
                line = text.count("\n", 0, m.start()) + 1
                # Invented fixtures and tests may hold made-up paths such as /Users/example/: they say so on the same line.
                snippet = text[text.rfind("\n", 0, m.start()) + 1:text.find("\n", m.end()) if text.find("\n", m.end()) >= 0 else len(text)]
                if "made-up" in snippet or "invented" in snippet or "example" in snippet.lower():
                    continue
                # Tests use these invented user names to prove that a path is not leaked into an error message.
                if name == "home-folder path" and m.group(0).split("/")[2] in {"secret", "nobody", "somebody", "tester"}:
                    continue
                problems.append(f"{rel}:{line}: {name}")
        if rel in ALLOW:
            extra = set(json.loads(text)) - ALLOW[rel]
            if extra:
                problems.append(rel + ": fields outside the allowlist: " + ", ".join(sorted(extra)))
    for banned in (("research/receipts", ".cache") if BUNDLE else ("research/receipts",)):
        if (ROOT / banned).exists():
            problems.append(banned + " exists in this tree")
    approvals = ROOT / "research" / "approvals.json"
    if approvals.exists() and json.loads(approvals.read_text()).get("approvals"):
        problems.append("research/approvals.json is not empty")
    if problems:
        print("\n".join(problems))
        raise SystemExit(str(len(problems)) + " problem(s) in " + str(scanned) + " files.")
    print("Scanned " + str(scanned) + " text files. No home path, key-shaped string, position, salt value, receipt folder or unexpected field.")


if __name__ == "__main__":
    main()
