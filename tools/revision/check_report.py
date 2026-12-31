#!/usr/bin/env python3
"""Checks a continuity report before Austin sees it. Reads the manuscript, never writes to it.

  check_report.py REPORT_FOLDER   (for example writing/the-life-i-deserve/reports/2027-01-02-continuity)

It fails if: a quote is not word for word in the chapter it names; a finding has no quote; an error does not
quote both sides; a finding offers more than one example fix; a chapter is missing from read-log.md, or its
log entry does not quote the chapter's last quarter; or the manuscript changed while the report was made.

A quote is a line of its own:   > P1-C05: the exact words, unbroken
"""
import argparse
import random
import re
import sys
from pathlib import Path

from book import DEFAULT_BOOK, BookError, load

QUOTE = re.compile(r'^\s*>\s*(P\d+-(?:C\d+|PRO|EPI|INT\d+)b?|story-facts)\s*:\s*(.+?)\s*$', re.I)
LOOSE = re.compile(r'^\s*>\s*\S')
FINDING = re.compile(r'^###\s+([EFJQ]\d+)\b')
SWAPS = str.maketrans({'\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"', '\u2013': '-', '\u2014': '-', '\xa0': ' '})


def flat(s):
    """The words alone: curly or straight quotes, dash style, italics marks and spacing do not matter."""
    s = s.translate(SWAPS).replace('\u2026', '...')
    s = re.sub(r'[*_\\]', '', s)
    return re.sub(r'\s+', ' ', re.sub(r'\s*-+\s*', '-', s)).strip()


def unwrap(q):
    q = flat(q)
    return [q, q[1:-1]] if len(q) > 2 and q[0] == q[-1] == '"' else [q]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('folder')
    ap.add_argument('--book', help='only needed if the report folder is not in BOOK/reports/')
    ap.add_argument('--file')
    a = ap.parse_args()
    folder = Path(a.folder).resolve()
    if not folder.is_dir():
        raise BookError(f'No folder {folder}')
    a.book = a.book or (folder.parent.parent if folder.parent.name == 'reports' else DEFAULT_BOOK)
    b = load(a.book, a.file)
    source = {c.id: flat(c.text) for c in b.chapters}
    facts = Path(a.book) / 'story-facts.md'
    if facts.exists():
        source['STORY-FACTS'] = flat(facts.read_text(encoding='utf-8-sig'))

    problems, quotes, findings, log = [], 0, {}, {}
    for f in sorted(folder.glob('*.md')):
        if f.name == 'chapters.md':
            continue
        current = None
        for n, line in enumerate(f.read_text(encoding='utf-8').split('\n'), 1):
            where = f'{f.name}:{n}'
            if f.name == 'report.md' and line.startswith('#'):
                m = FINDING.match(line)
                current = m[1] if m else None
                if m and current in findings:
                    problems.append(f'{where}: {current} is used twice')
                if m:
                    findings.setdefault(current, {'quotes': [], 'examples': 0, 'where': where})
            if current and re.search(r'\bexample only\b', line, re.I):
                findings[current]['examples'] += 1
            m = QUOTE.match(line)
            if not m:
                if LOOSE.match(line):
                    problems.append(f'{where}: not in the form "> P1-C05: words"')
                continue
            quotes += 1
            cid, tries = m[1].upper(), unwrap(m[2])
            hit = next((t for t in tries if t in source.get(cid, '')), None)
            if cid not in source:
                problems.append(f'{where}: there is no {cid}')
            elif len(tries[-1].split()) < 3:
                problems.append(f'{where}: too short to prove anything; quote at least three words')
            elif hit is None:
                other = [k for k, v in source.items() if any(t in v for t in tries)]
                problems.append(f'{where}: not word for word in {cid}' + (f'; it is in {", ".join(other)}' if other else '') + f': {m[2][:90]}')
            elif current:
                findings[current]['quotes'].append((cid, hit))
            if f.name == 'read-log.md' and hit:
                log.setdefault(cid, []).append(source[cid].rfind(hit) / max(1, len(source[cid])))

    for k, v in findings.items():
        book_side = {q for q in v['quotes'] if q[0] != 'STORY-FACTS'}
        if not book_side:
            problems.append(f'{v["where"]}: {k} has no good quote from the manuscript. No quote, no finding.')
        elif k[0] == 'E' and len(book_side) < 2:
            problems.append(f'{v["where"]}: {k} is filed as an error but quotes only one side of the contradiction')
        elif k[0] == 'F' and len(v['quotes']) == len(book_side):
            problems.append(f'{v["where"]}: {k} disagrees with story-facts.md but does not quote it')
        if v['examples'] > 1:
            problems.append(f'{v["where"]}: {k} offers {v["examples"]} example fixes; one at most')
    for c in b.chapters:
        if c.id not in log:
            problems.append(f'read-log.md: {c.id} is missing')
        elif max(log[c.id]) < 0.75:
            problems.append(f'read-log.md: {c.id} needs a quote from its last quarter, to show it was read to the end')
    index = folder / 'chapters.md'
    if not index.exists():
        problems.append('chapters.md is missing; run chapters.py list --report first')
    elif b.sha not in index.read_text(encoding='utf-8'):
        problems.append(f'{b.path.name} is not the file this report was started on. If nobody exported a new draft, find out what changed it.')
    if not (folder / 'report.md').exists():
        problems.append('report.md is missing')

    kinds = {'E': 'errors', 'F': 'story-facts mismatches', 'J': 'judgment calls', 'Q': 'questions'}
    print(f'{len(b.chapters)} chapters, {quotes} quotes checked, ' + ', '.join(f'{sum(k[0] == x for k in findings)} {name}' for x, name in kinds.items()))
    if problems:
        print(f'\n{len(problems)} to fix:')
        print('\n'.join(f'  {p}' for p in problems))
        sys.exit(1)
    print('Every quote is word for word, every chapter is covered, and the manuscript is unchanged.')
    # Picked by chance, tied to this draft, so nobody can choose the flattering ones.
    pool = [k for k in findings if k[0] != 'Q']
    pick = random.Random(b.sha).sample(pool, min(10, len(pool)))
    print(f'{len(pick)} for Austin to check: ' + ', '.join(sorted(pick, key=lambda k: (k[0], int(k[1:])))))


if __name__ == '__main__':
    try:
        main()
    except BookError as e:
        sys.exit(str(e))
