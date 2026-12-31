"""Reads a book folder: finds the newest export and splits it into chapters. Read-only.

Shared by chapters.py, mentions.py and check_report.py. Standard library only.
Nothing in this folder may open a manuscript for writing.
"""
from __future__ import annotations  # keeps it running on the Python 3.9 that ships with Macs

import hashlib
import re
import sys
from dataclasses import dataclass
from pathlib import Path

# Curly quotes print properly on Windows too.
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, 'reconfigure'):
        _s.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_BOOK = ROOT / 'writing' / 'the-life-i-deserve'

ONES = ('one two three four five six seven eight nine ten eleven twelve thirteen fourteen '
        'fifteen sixteen seventeen eighteen nineteen').split()
TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split()
WORDS = {w: i + 1 for i, w in enumerate(ONES)}
for _t, _tens in enumerate(TENS):
    WORDS[_tens] = (_t + 2) * 10
    for _o in range(9):
        WORDS[f'{_tens}-{ONES[_o]}'] = WORDS[f'{_tens} {ONES[_o]}'] = (_t + 2) * 10 + _o + 1
ORDINALS = {w: i + 1 for i, w in enumerate('first second third fourth fifth sixth'.split())}

_NUM = r'\d{1,3}|[ivxlc]+|(?:' + '|'.join(TENS) + r')(?:[- ](?:' + '|'.join(ONES[:9]) + r'))?|' + '|'.join(sorted(ONES, key=len, reverse=True))
# After the number: nothing, or a separator and a short title. "Part of me left" and "Chapter 3 was dull" are prose.
_TITLE = r'(?:\s*[:.\u2013\u2014|-]\s*(?P<title>\S.*)?)?'
PART = re.compile(rf'^(?:part|book)\s+(?P<num>{_NUM}){_TITLE}$', re.I)
PART_ORD = re.compile(rf'^(?:the\s+)?(?P<num>{"|".join(ORDINALS)})\s+part{_TITLE}$', re.I)
CHAPTER = re.compile(rf'^chapter\s+(?P<num>{_NUM}){_TITLE}$', re.I)
SPECIAL = re.compile(rf'^(?P<kind>prologue|epilogue|interlude){_TITLE}$', re.I)
BARE = re.compile(rf'^(?P<num>{_NUM}){_TITLE}$', re.I)
NAMED = re.compile(rf'^(?!Chapter|Part|Book)(?P<name>[A-Z][a-z\u2019\']+)\s+(?P<num>\d{{1,3}}){_TITLE}$')  # "Wren 4", "Wren 11: Later"
SPECIAL_ID = {'prologue': 'PRO', 'epilogue': 'EPI', 'interlude': 'INT'}


class BookError(Exception):
    pass


def number(s):
    s = re.sub(r'\s+', ' ', s.strip().lower())
    if s.isdigit():
        return int(s)
    if s in WORDS:
        return WORDS[s]
    if s in ORDINALS:
        return ORDINALS[s]
    if re.fullmatch(r'(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})', s) and s:
        vals = {'i': 1, 'v': 5, 'x': 10, 'l': 50, 'c': 100}
        return sum(-vals[a] if vals[a] < vals.get(b, 0) else vals[a] for a, b in zip(s, s[1:] + ' '))
    return None


def words(text):
    """Counted the way Word counts: runs of characters between spaces."""
    return len(text.split())


@dataclass
class Chapter:
    id: str
    part: int
    num: int | None
    heading: str
    title: str
    pov: str
    start: int   # line of the heading, counted from 1
    body: int    # first line after the heading
    end: int     # last line, inclusive
    words: int   # the body, without the heading
    text: str


@dataclass
class Book:
    path: Path
    others: list
    sha: str
    lines: list
    chapters: list
    total: int           # every word in the file
    outside: int         # words before the first chapter: title page, contents list
    heading_words: int   # part and chapter headings
    warnings: list

    def get(self, cid):
        for c in self.chapters:
            if c.id == cid.upper():
                return c
        raise BookError(f'No chapter {cid}. This export has {self.chapters[0].id} to {self.chapters[-1].id}.')


def newest(folder):
    """The most recently changed .txt or .md in the folder. Files starting with _ or named README are skipped."""
    files = [f for f in Path(folder).glob('*') if f.is_file() and f.suffix.lower() in ('.txt', '.md')
             and not f.name.startswith(('_', '.')) and f.stem.lower() != 'readme'] if Path(folder).is_dir() else []
    if not files:
        raise BookError(f'No .txt or .md manuscript in {folder}. Export the book as plain text and put it there.')
    files.sort(key=lambda f: (f.stat().st_mtime, f.name), reverse=True)
    return files[0], files[1:]


def decode(raw):
    if raw[:2] in (b'\xff\xfe', b'\xfe\xff'):
        return raw.decode('utf-16')
    try:
        return raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return raw.decode('cp1252', errors='replace')


def clean(line):
    """A heading line without Markdown marks or stray spaces."""
    s = line.replace('\ufeff', '').replace('\xa0', ' ').replace('\x0c', '').strip()
    s = re.sub(r'^#{1,6}\s*', '', s)
    s = re.sub(r'\\([.\-#*_])', r'\1', s)
    return s.strip('*_ \t').strip()


def _match(pattern, t):
    """A heading's number and title, or None."""
    m = pattern.match(t)
    if not m:
        # "Chapter 5 Wren": no separator, but every word capitalised and no full stop.
        head = re.match(rf'^(.*?\b(?:{_NUM}))\s+(\S.*)$', t, re.I)
        rest = head[2] if head else ''
        if not head or not pattern.match(head[1]) or words(rest) > 4 or rest[-1] in '.,;!?' or not all(w[0].isupper() for w in rest.split()):
            return None
        m = pattern.match(head[1])
        return number(m['num']), rest
    title = m['title'] or ''
    return (number(m['num']), title) if number(m['num']) and words(title) <= 10 else None


def _headings(lines, extra=()):
    """Every (line index, kind, number, title). Word exports have no blank lines, so none are required."""
    text = [clean(l) for l in lines]
    named = any(CHAPTER.match(t) for t in text)
    has_parts = any(PART.match(t) or PART_ORD.match(t) for t in text)
    # "Wren 1" counts as a heading only if "Wren 2" is there too, so a line such as "Route 9" does not.
    seen = {(m['name'], int(m['num'])) for m in map(NAMED.match, text) if m}
    listed = {clean(x).casefold() for x in extra if clean(x)}
    found, expect = [], 1
    for i, t in enumerate(text):
        if not t or len(t) > 110:
            continue
        m = _match(PART, t) or _match(PART_ORD, t)
        if m:
            found.append((i, 'part', *m))
            expect = 1
            continue
        if t.casefold() in listed:
            found.append((i, 'unnumbered', None, t))
            continue
        m = NAMED.match(t)
        if m and ((m['name'], int(m['num']) - 1) in seen or (m['name'], int(m['num']) + 1) in seen):
            found.append((i, 'chapter', int(m['num']), f"{m['name']}: {m['title'] or ''}"))
            continue
        m = SPECIAL.match(t)
        if m and words(m['title'] or '') <= 10:
            found.append((i, m['kind'].lower(), None, m['title'] or ''))
            continue
        m = _match(CHAPTER, t)
        if m:
            found.append((i, 'chapter', *m))
            continue
        # A line that is only a number is a heading only if the book never says "Chapter", and only in sequence.
        # A number spelled out with a full stop ("Six.") is far likelier to be prose.
        m = None if named else _match(BARE, t)
        if m and not re.fullmatch(r'[A-Za-z -]+\.', t) and (m[0] == expect or (m[0] == 1 and expect > 3 and not has_parts)):
            found.append((i, 'chapter', *m))
            expect = m[0] + 1
    return found


def _names(title, lines, body, end):
    """Where a narrator's name could be: the heading's title, or the first line under it ("Wren", "WREN | June")."""
    out = []
    for cand in (clean(title), _first(lines, body, end)):
        name = re.split(r'\s*[:,|\u2013\u2014-]\s*', cand)[0].strip('.()[] ')
        if name and words(name) <= 3 and all(w[0].isupper() for w in name.split()) and not re.search(r'[\d*?!"\u201c]', name):
            out.append(name.lower())
    return out


def _first(lines, body, end):
    for l in lines[body - 1:end]:
        if clean(l):
            return clean(l)
    return ''


def parse(text, extra=()):
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    heads, warnings = _headings(lines, extra), []

    def body_words(k):
        stop = heads[k + 1][0] if k + 1 < len(heads) else len(lines)
        return words('\n'.join(lines[heads[k][0] + 1:stop]))

    # A contents list is a run of headings at the front with nothing under them.
    empty = []
    for k, h in enumerate(heads):
        if h[1] == 'part':
            continue
        if body_words(k):
            break
        empty.append(k)
    if len(empty) >= 2:
        warnings.append(f'Lines {heads[0][0] + 1}-{heads[empty[-1]][0] + 1} look like a contents list and were skipped.')
        heads = heads[empty[-1] + 1:]

    if not [h for h in heads if h[1] != 'part']:
        raise BookError('Found no chapter headings. Expected lines such as "Chapter 5", "CHAPTER FIVE" or "5" on their own.')

    has_parts = any(h[1] == 'part' for h in heads)
    first_part = next((h[2] for h in heads if h[1] == 'part'), 1)
    part = 0 if has_parts and first_part <= 1 else 1
    prev, plain, raw, heading_words, interludes, narrator = 0, 0, [], 0, {}, {}
    for k, (i, kind, n, title) in enumerate(heads):
        stop = heads[k + 1][0] if k + 1 < len(heads) else len(lines)
        if kind == 'part':
            if n != part + 1:
                warnings.append(f'Line {i + 1}: Part {n} follows Part {part}.')
            part, prev, plain = n, 0, 0
            narrator[part] = next(iter(_names(title, lines, i + 1, i)), '')
            heading_words += words(lines[i])
            under = words('\n'.join(lines[i + 1:stop]))
            if under:
                warnings.append(f'Line {i + 1}: {under} words sit between the Part {n} heading and its first chapter (an epigraph?). They are counted as headings.')
                heading_words += under
            continue
        if kind == 'chapter':
            if not has_parts and n == 1 and prev > 1:
                part, plain = part + 1, 0
                warnings.append(f'Line {i + 1}: numbering restarts with no Part heading; treated as Part {part}.')
            elif n != prev + 1:
                warnings.append(f'Line {i + 1}: Chapter {n} follows Chapter {prev} in Part {part}. A heading may be missing, repeated or misread.')
            prev = n
            cid = f'P{part}-C{n + plain:02d}'
        elif kind == 'unnumbered':
            # A chapter with a title and no number takes the next place in its part.
            plain += 1
            cid = f'P{part}-C{prev + plain:02d}'
        else:
            cid = f'P{part}-{SPECIAL_ID[kind]}'
            if kind == 'interlude':
                interludes[part] = interludes.get(part, 0) + 1
                cid += str(interludes[part])
        if any(cid == r[0] for r in raw):
            warnings.append(f'Line {i + 1}: a second {cid}. Fix the numbering before trusting anything filed under it.')
            cid += 'b'
        heading_words += words(lines[i])
        raw.append((cid, part, n, clean(lines[i]), title, i + 1, i + 2, stop))

    # A name is the narrator only if it heads more than one chapter or part; a one-off is just a title.
    seen = {}
    for name in narrator.values():
        seen[name] = seen.get(name, 0) + 1
    for r in raw:
        for name in set(_names(r[4], lines, r[6], r[7])):
            seen[name] = seen.get(name, 0) + 1

    chapters = []
    for cid, part, n, heading, title, start, body, end in raw:
        body_text = '\n'.join(lines[body - 1:end])
        count = words(body_text)
        if count < 100:
            warnings.append(f'{cid} has only {count} words. Is the heading real?')
        pov = next((name.title() for name in _names(title, lines, body, end) if seen[name] > 1), '')
        if not pov and n and seen.get(narrator.get(part), 0) > 1:
            pov = narrator[part].title()
        chapters.append(Chapter(cid, part, n, heading, title, pov,
                                start, body, end, count, body_text))
    usual = sorted(c.words for c in chapters)[len(chapters) // 2]
    warnings += [f'{c.id} has {c.words:,} words, far more than usual. A heading without a number may be hiding in it; '
                 'if so, add that heading to headings.txt in the book folder.' for c in chapters if c.words > 3.5 * usual and len(chapters) > 3]
    total = words('\n'.join(lines))
    outside = total - heading_words - sum(c.words for c in chapters)
    if outside > 250:
        warnings.append(f'{outside} words come before the first chapter. Check that no chapter was missed there.')
    return lines, chapters, total, outside, heading_words, warnings


def load(book=DEFAULT_BOOK, file=None):
    if file:
        path, others = Path(file), []
    else:
        path, others = newest(Path(book) / 'manuscript')
    raw = path.read_bytes()
    # Optional: headings that have no number, one to a line, exactly as the book prints them.
    listed = Path(book) / 'headings.txt'
    extra = listed.read_text(encoding='utf-8-sig').splitlines() if listed.exists() else ()
    lines, chapters, total, outside, heading_words, warnings = parse(decode(raw), extra)
    return Book(path, others, hashlib.sha256(raw).hexdigest(), lines, chapters, total, outside, heading_words, warnings)
