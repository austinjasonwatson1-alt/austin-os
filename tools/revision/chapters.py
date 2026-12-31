#!/usr/bin/env python3
"""Splits the newest export into chapters. Reads the manuscript, never writes to it.

  chapters.py list            every chapter: part, number, point of view, words, lines, and a check of the totals
  chapters.py list --report   the same, saved in reports/<today>-continuity/chapters.md
  chapters.py show P1-C05     one chapter, with the export's line numbers
  chapters.py hash            the export's fingerprint, to prove it has not changed

  --book FOLDER   another book folder (it holds manuscript/ and reports/)
  --file FILE     one particular export instead of the newest
"""
import argparse
import sys
from datetime import date
from pathlib import Path

from book import DEFAULT_BOOK, BookError, load

# What the second draft measured, to compare against. A newer draft should be longer.
SECOND_DRAFT = {'parts': [24, 17, 14], 'words': 68572}


def table(b):
    parts = {}
    for c in b.chapters:
        parts.setdefault(c.part, []).append(c)
    inside = sum(c.words for c in b.chapters)
    out = [f'# Chapters in {b.path.name}', '',
           f'Fingerprint (SHA-256): `{b.sha}`', '',
           '| Chapter | Heading | Point of view | Words | Lines |', '|---|---|---|---:|---|']
    out += [f'| {c.id} | {c.heading} | {c.pov or "?"} | {c.words:,} | {c.start}-{c.end} |' for c in b.chapters]
    out += ['', '## Totals', '', '| Part | Chapters | Words |', '|---|---:|---:|']
    out += [f'| {p} | {len(cs)} | {sum(c.words for c in cs):,} |' for p, cs in parts.items()]
    out += [f'| **All** | **{len(b.chapters)}** | **{inside:,}** |', '',
            f'The whole file has {b.total:,} words: {inside:,} in chapters + {b.heading_words:,} in headings + '
            f'{b.outside:,} before the first chapter.']
    return out, parts


def against_second_draft(b, parts):
    old = SECOND_DRAFT
    now = [sum(1 for c in cs if '-C' in c.id) for p, cs in parts.items() if p]
    diff = b.total - old['words']
    out = ['', '## Against the second draft', '',
           f'- Chapters: {", ".join(map(str, now))} now; {", ".join(map(str, old["parts"]))} then.',
           f'- Words: {b.total:,} now; {old["words"]:,} then ({diff:+,}).']
    if diff < 0:
        out.append('- **Shorter than the second draft.** Is this the newest export, and is it complete?')
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('command', choices=['list', 'show', 'hash'])
    ap.add_argument('chapter', nargs='?')
    ap.add_argument('--book', default=DEFAULT_BOOK)
    ap.add_argument('--file')
    ap.add_argument('--report', action='store_true')
    a = ap.parse_args()
    b = load(a.book, a.file)

    if a.command == 'hash':
        print(b.sha)
        return
    if a.command == 'show':
        if not a.chapter:
            raise BookError('Which chapter? For example: chapters.py show P1-C05')
        c = b.get(a.chapter)
        print(f'{c.id} | {c.heading} | point of view: {c.pov or "?"} | {c.words:,} words')
        for n in range(c.body, c.end + 1):
            if b.lines[n - 1].strip():
                print(f'{n}\t{b.lines[n - 1]}')
        return

    out, parts = table(b)
    if Path(a.book).resolve() == DEFAULT_BOOK:
        out += against_second_draft(b, parts)
    out += ['', '## Check these', ''] + ([f'- {w}' for w in b.warnings] or ['- Nothing odd in the numbering.'])
    if b.others:
        out.append(f'- Read {b.path.name} because it changed last. Not read: {", ".join(f.name for f in b.others)}.')
    print('\n'.join(out))
    if a.report:
        folder = Path(a.book) / 'reports' / f'{date.today()}-continuity'
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'chapters.md').write_text('\n'.join(out) + '\n', encoding='utf-8')
        print(f'\nSaved {folder / "chapters.md"}')


if __name__ == '__main__':
    try:
        main()
    except BookError as e:
        sys.exit(str(e))
