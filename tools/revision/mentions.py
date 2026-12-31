#!/usr/bin/env python3
"""Finds the places worth comparing. It counts and quotes; it does not judge. Reads the manuscript, never writes to it.

  mentions.py names              every name: count, chapters, surnames beside it, near spellings, how each chapter describes them
  mentions.py time               dates, weekdays, months, seasons, holidays, "three weeks later"
  mentions.py looks              ages, eyes, hair
  mentions.py find WORD [WORD]   every line holding any of these words or phrases

  --book FOLDER / --file FILE    as in chapters.py
"""
import argparse
import re
import sys
from collections import Counter, defaultdict

from book import DEFAULT_BOOK, BookError, load

MONTHS = 'January February March April May June July August September October November December'
DAYS = 'Monday Tuesday Wednesday Thursday Friday Saturday Sunday'
NUM = r'(?:\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|few|couple of|several|half)'
AGE = rf'(?:\d+|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-\w+)?|{NUM})'
TIME = re.compile(
    rf'\b(?:{MONTHS.replace(" ", "|")}|(?:{DAYS.replace(" ", "|")})s?|Christmas|Thanksgiving|Easter|Halloween|New Year\S*|Valentine\S*|Fourth of July|Labor Day|Memorial Day)\b'
    rf'|\b(?:[Ss]pring|[Ss]ummer|[Aa]utumn|[Ff]all|[Ww]inter)\b'
    rf'|\b(?i:{NUM})(?:-|\s)(?i:minutes?|hours?|days?|nights?|weeks?|weekends?|months?|years?)\b'
    rf'|\b(?i:yesterday|tomorrow|(?:last|next|that|the following|the next|the previous) (?:morning|night|week|weekend|month|year|day))\b'
    rf'|\b(?:19|20)\d\d\b')
LOOKS = re.compile(rf'\b\w+[ ,]+(?:\w+ )?eyes\b|\beyes (?:were|are|was|the colou?r)\b|\b\w+ hair\b|\bhair (?:was|is)\b'
                   rf'|\b{AGE}[- ]years?[- ]old\b|\b(?:turned|turning|was|is|am|I\'m|I\u2019m|at) {AGE}\b(?=[.,;!?]| when| now| and)', re.I)
SENTENCE = re.compile(r'(?<=[.!?\u2026])["\u201d\u2019\')]*\s+')
CAP = re.compile(r"\b[A-Z][a-z]+(?:[A-Z][a-z]+)?\b")
NOT_NAMES = set((MONTHS + ' ' + DAYS + ' I God Mr Mrs Ms Dr Miss Christmas Thanksgiving Easter Halloween English American We He She It They You').split())
TITLE = r'(?:Mr|Mrs|Ms|Dr|Miss|Detective|Officer|Aunt|Uncle|Judge|Nurse|Father|Pastor)\.?'
OWNER = r"(?:my|his|her|our|their|the|an?|\w+['\u2019]s)"


def sentences(line):
    return [s for s in SENTENCE.split(line.strip()) if s]


def trim(s, at=0, width=200):
    if len(s) <= width:
        return s
    a = max(0, at - width // 2)
    return ('[...] ' if a else '') + s[a:a + width].strip() + (' [...]' if a + width < len(s) else '')


def rows(b):
    for c in b.chapters:
        for n in range(c.body, c.end + 1):
            if b.lines[n - 1].strip():
                yield c, n, b.lines[n - 1]


def close(a, b):
    """One letter added, dropped or changed, or two neighbours swapped."""
    if a == b or min(len(a), len(b)) < 4 or abs(len(a) - len(b)) > 1:
        return False
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    x, y = a[i:], b[i:]
    return x[1:] == y or x == y[1:] or x[1:] == y[1:] or (x[:2] == y[:2][::-1] and x[2:] == y[2:])


def names(b):
    mid, every, lower = Counter(), defaultdict(list), Counter()
    for c, n, line in rows(b):
        lower.update(re.findall(r'\b[a-z]+\b', line))
        for s in sentences(line):
            first = re.search(r'\w', s)
            for m in CAP.finditer(s):
                every[m[0]].append((c, n, s))
                opens = first and m.start() == first.start() or re.search(r'["\u201c\u2018]\s*$', s[:m.start()])
                if not opens:
                    mid[m[0]] += 1
    found = [w for w in every if w not in NOT_NAMES and mid[w] and lower[w.lower()] <= len(every[w])]
    # A capital only ever seen at the start of a sentence is a name if the book never uses the word in lower case.
    found += [w for w in every if w not in NOT_NAMES and not mid[w] and not lower[w.lower()] and len(every[w]) >= 2]
    found.sort(key=lambda w: (-len(every[w]), w))

    print('Counts are exact. Descriptions are only what sits right beside the name, so read the chapter before deciding.\n')
    for w in found:
        hits = every[w]
        chapters = list(dict.fromkeys(c.id for c, _, _ in hits))
        beside = Counter()
        said = defaultdict(list)
        for c, _, s in {id(s): (c, n, s) for c, n, s in hits}.values():  # each sentence once, however often it says the name
            for m in re.finditer(rf'(?:\b({TITLE}|[A-Z][a-z]+) )?\b{w}\b(?: ([A-Z][a-z]+))?', s):
                if m[2] and m[2] in every:
                    beside[f'{w} {m[2]}'] += 1
                if m[1] and (m[1] in found or re.fullmatch(TITLE, m[1])):
                    beside[f'{m[1]} {w}'] += 1
            for m in re.finditer(rf"\b{OWNER} (?:[\w'\u2019-]+ ){{1,4}}?{w}\b|\b{OWNER} (?:[\w'\u2019-]+ ?){{1,4}}, {w}\b"
                                 rf"|\b{w}(?: [A-Z][a-z]+)?, (?:{OWNER}|who|from) [^.,;!?\u201d\"]{{3,60}}|\b{w}(?: [A-Z][a-z]+)? (?:was|is) {OWNER} [^.,;!?\u201d\"]{{3,60}}|\b{w} from [^.,;!?\u201d\"]{{3,40}}", s, re.I):
                if w in m[0] and m[0] not in said[c.id]:
                    said[c.id].append(m[0])
        # Checked against every capitalised word, so a misspelling used once still shows.
        near = [f'{o} ({len(every[o])}: {", ".join(dict.fromkeys(c.id for c, _, _ in every[o]))})' for o in every
                if close(w.lower(), o.lower()) and (o in found or not lower[o.lower()])]
        print(f'{w}: {len(hits)} in {len(chapters)} chapter{"s" * (len(chapters) != 1)}: {", ".join(chapters)}')
        if beside:
            print('   with: ' + ', '.join(f'{k} ({v})' for k, v in beside.most_common(8)))
        if near:
            print('   near spelling: ' + ', '.join(near))
        for cid, quotes in said.items():
            print(f'   {cid}: ' + ' | '.join(quotes[:4]))


def search(b, pattern):
    count, last = 0, None
    for c, n, line in rows(b):
        for s in sentences(line):
            m = pattern.search(s)
            if not m:
                continue
            if c.id != last:
                print(f'\n{c.id}' + (f' ({c.pov})' if c.pov else ''))
                last = c.id
            print(f'  {n}: {trim(s, m.start())}')
            count += len(pattern.findall(s))
    print(f'\n{count} mention{"s" * (count != 1)}.')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('command', choices=['names', 'time', 'looks', 'find'])
    ap.add_argument('terms', nargs='*')
    ap.add_argument('--book', default=DEFAULT_BOOK)
    ap.add_argument('--file')
    a = ap.parse_args()
    b = load(a.book, a.file)
    if a.command == 'names':
        names(b)
    elif a.command == 'find':
        if not a.terms:
            raise BookError('Find what? For example: mentions.py find ring "front door"')
        any_of = '|'.join(re.escape(t).replace("'", "['\u2019]").replace(r'\ ', r'\s+') for t in a.terms)
        search(b, re.compile(rf'\b(?:{any_of})(?:e?s|[\'\u2019]s)?\b', re.I))
    else:
        search(b, TIME if a.command == 'time' else LOOKS)


if __name__ == '__main__':
    try:
        main()
    except BookError as e:
        sys.exit(str(e))
