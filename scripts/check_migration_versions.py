#!/usr/bin/env python3
"""Fail CI when SQLx migration filenames contain invalid or duplicate versions."""

from collections import defaultdict
from pathlib import Path
import re
import sys

MIGRATIONS_DIR = Path(__file__).resolve().parents[1] / "database" / "migrations"
PATTERN = re.compile(r"^(\d+)_([a-z0-9_]+)\.sql$")

versions: dict[int, list[str]] = defaultdict(list)
invalid: list[str] = []

for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
    match = PATTERN.fullmatch(path.name)
    if match is None:
        invalid.append(path.name)
        continue
    versions[int(match.group(1))].append(path.name)

if invalid:
    print("Invalid SQLx migration filename(s):")
    for name in invalid:
        print(f"  - {name}")
    sys.exit(1)

duplicates = {version: names for version, names in versions.items() if len(names) > 1}
if duplicates:
    print("Duplicate SQLx migration version(s):")
    for version, names in sorted(duplicates.items()):
        print(f"  {version}: {', '.join(names)}")
    sys.exit(1)

if not versions:
    print(f"No SQLx migrations found in {MIGRATIONS_DIR}")
    sys.exit(1)

print(f"Validated {sum(map(len, versions.values()))} SQLx migrations; versions are unique.")
