"""python3 tools/revision/test_revision.py

Invented text only. Never paste the real manuscript or a real reader's words in here: this repo is public.
"""
import contextlib
import io
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import mentions
from book import BookError, decode, load, number, parse

HERE = Path(__file__).parent
BODY = 'The kettle sang and nobody moved to stop it. ' * 14


def ids(text):
    return [c.id for c in parse(text)[1]]


class Splitting(unittest.TestCase):
    def test_numbers(self):
        for s, n in {'7': 7, 'Seven': 7, 'TWENTY-FOUR': 24, 'twenty four': 24, 'XIV': 14, 'IX': 9, 'first': 1, 'mix': None}.items():
            self.assertEqual(number(s), n, s)

    def test_numbers_restart_in_each_part(self):
        t = f'PART ONE\n\nChapter 1\n\n{BODY}\n\nChapter 2\n\n{BODY}\n\nPART TWO\n\nChapter 1\n\n{BODY}'
        self.assertEqual(ids(t), ['P1-C01', 'P1-C02', 'P2-C01'])

    def test_heading_styles(self):
        for style in ('Chapter {}', '# Chapter {}', '**CHAPTER {}**', 'Chapter {}: Wren', 'Chapter {} Wren', 'Chapter {} \u2014 Wren', '{}', '{}.'):
            t = 'Part I\n' + '\n'.join(f'{style.format(n)}\n{BODY}' for n in (1, 2, 3))
            self.assertEqual(ids(t), ['P1-C01', 'P1-C02', 'P1-C03'], style)
        t = '\n\n'.join(f'Chapter {w}\n\n{BODY}' for w in ('One', 'Two', 'Three'))
        self.assertEqual(ids(t), ['P1-C01', 'P1-C02', 'P1-C03'])

    def test_prose_is_not_a_heading(self):
        t = f'Part One\n\nChapter 1\n\nPart of me wanted to go.\n\nChapter 3 of the manual was missing.\n\nSix.\n\n12\n\nPart two was worse.\n\n{BODY}'
        self.assertEqual(ids(t), ['P1-C01'])

    def test_no_part_headings(self):
        _, chapters, *_, warnings = parse('\n\n'.join(f'Chapter {n}\n\n{BODY}' for n in (1, 2, 1, 2)))
        self.assertEqual([c.id for c in chapters], ['P1-C01', 'P1-C02', 'P2-C01', 'P2-C02'])
        self.assertTrue(any('restarts' in w for w in warnings))

    def test_named_and_unnumbered_chapters(self):
        heads = ['Wren 1', 'Wren 2: Later', 'The Hearing', 'Wren 3', 'Wren: Last Day', 'Otto: Long After']
        t = f'Part One: Otto\n\nChapter 1\n\nRoute 9\n\n{BODY}\n\nPart Two: Wren\n\n' + '\n\n'.join(f'{h}\n\n{BODY}' for h in heads)
        _, chapters, *_ , warnings = parse(t, ['The Hearing', 'Wren: Last Day', 'Otto: Long After'])
        self.assertEqual([c.id for c in chapters], ['P1-C01'] + [f'P2-C0{n}' for n in range(1, 7)])
        self.assertEqual([c.pov for c in chapters], ['Otto', 'Wren', 'Wren', '', 'Wren', 'Wren', 'Otto'])
        self.assertEqual(warnings, [])

    def test_prologue_epilogue(self):
        t = f'Prologue\n\n{BODY}\n\nPart One\n\nChapter 1\n\n{BODY}\n\nEpilogue\n\n{BODY}'
        self.assertEqual(ids(t), ['P0-PRO', 'P1-C01', 'P1-EPI'])

    def test_contents_list_is_skipped(self):
        contents = 'My Book\n\nContents\nPart One\nChapter 1\nChapter 2\nPart Two\nChapter 1\n\n'
        t = contents + f'Part One\n\nChapter 1\n\n{BODY}\n\nChapter 2\n\n{BODY}\n\nPart Two\n\nChapter 1\n\n{BODY}'
        self.assertEqual(ids(t), ['P1-C01', 'P1-C02', 'P2-C01'])

    def test_gaps_and_repeats_are_reported(self):
        w = parse(f'Chapter 1\n\n{BODY}\n\nChapter 3\n\n{BODY}\n\nChapter 3\n\n{BODY}')[-1]
        self.assertTrue(any('Chapter 3 follows Chapter 1' in x for x in w))
        self.assertTrue(any('second P1-C03' in x for x in w))

    def test_point_of_view(self):
        t = '\n\n'.join(f'Chapter {n}\n\n{who}\n\n{BODY}' for n, who in enumerate(['WREN', 'Otto', 'Wren | June', 'Otto', 'Smoke'], 1))
        self.assertEqual([c.pov for c in parse(t)[1]], ['Wren', 'Otto', 'Wren', 'Otto', ''])

    def test_every_word_is_accounted_for(self):
        t = f'My Book\nby Me\n\nPart One\n\nChapter 1: Smoke\n\n{BODY}\n\nPart Two\n\nAn epigraph here.\n\nChapter 1\n\n{BODY}'
        _, chapters, total, outside, heads, _ = parse(t)
        self.assertEqual(total, len(t.split()))
        self.assertEqual(outside, 4)
        self.assertEqual(sum(c.words for c in chapters) + heads + outside, total)

    def test_line_numbers_match_the_file(self):
        lines, chapters, *_ = parse(f'Part One\r\n\r\nChapter 1\r\n\r\nFirst\x0c line.\r\n{BODY}\r\nChapter 2\r\n{BODY}')
        self.assertEqual((chapters[0].start, chapters[0].end, chapters[1].start), (3, 6, 7))
        self.assertEqual(lines[4], 'First\x0c line.')

    def test_encodings(self):
        s = 'It\u2019s \u201cfine\u201d \u2014 caf\u00e9'
        for enc in ('utf-8', 'utf-8-sig', 'utf-16', 'cp1252'):
            self.assertEqual(decode(s.encode(enc)), s, enc)

    def test_no_chapters_is_an_error(self):
        with self.assertRaises(BookError):
            parse('Just a page of prose.')


class InvestigatingAFolder(unittest.TestCase):
    """The commands, run on an invented book in a temporary folder."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        (self.root / 'manuscript').mkdir()
        self.ms = self.root / 'manuscript' / 'draft.txt'
        self.ms.write_text(
            'Part One\n\nChapter 1\n\nI called my sister, Odile, before nine. Odile, Odile Marsh, never slept. Her green eyes were wet. ' + BODY +
            'It was a Tuesday in March. The door stayed shut all night.\n\n'
            'Chapter 2\n\nMy lawyer, Odile, had brown eyes and no patience. Odlie, the file said. ' + BODY +
            'Three weeks later \u201cthe ring\u201d was gone\u2014gone for good.\n', encoding='utf-8')
        self.rep = self.root / 'reports' / 'r'
        self.rep.mkdir(parents=True)

    def run_tool(self, tool, *args):
        env = {**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'}
        return subprocess.run([sys.executable, HERE / tool, *args, '--book', self.root], capture_output=True, text=True, env=env)

    def out(self, command, *terms):
        return self.run_tool('mentions.py', command, *terms).stdout

    def test_one_name_two_people(self):
        out = self.out('names')
        self.assertIn('P1-C01: my sister, Odile', out)
        self.assertIn('P1-C02: My lawyer, Odile', out)
        self.assertIn('near spelling: Odlie (1: P1-C02)', out)
        self.assertIn('with: Odile Marsh (1)', out)
        self.assertNotIn('Kettle', out)

    def test_time_looks_find(self):
        self.assertIn('3 mentions', self.out('time'))  # Tuesday, March, Three weeks
        self.assertIn('2 mentions', self.out('looks'))
        self.assertIn('1 mention.', self.out('find', 'ring'))

    def test_newest_wins_and_read_only(self):
        old = self.root / 'manuscript' / 'old.txt'
        old.write_text(f'Chapter 1\n\n{BODY}', encoding='utf-8')
        os.utime(old, (1, 1))
        before = self.ms.read_bytes()
        out = self.run_tool('chapters.py', 'list', '--report').stdout
        self.assertIn('Chapters in draft.txt', out)
        self.assertIn('Not read: old.txt', out)
        self.assertEqual(self.ms.read_bytes(), before)

    def report(self, report, log=None):
        self.run_tool('chapters.py', 'list', '--report')
        next(self.root.glob('reports/*-continuity/chapters.md')).replace(self.rep / 'chapters.md')
        (self.rep / 'read-log.md').write_text(log or '> P1-C01: The door stayed shut all night.\n> P1-C02: was gone\u2014gone for good.\n', encoding='utf-8')
        (self.rep / 'report.md').write_text(report, encoding='utf-8')
        r = subprocess.run([sys.executable, HERE / 'check_report.py', self.rep], capture_output=True, text=True)  # finds its own book
        return r.returncode, r.stdout + r.stderr

    GOOD = '### E1 Two Odiles\n> P1-C01: I called my sister, Odile\n> P1-C02: My lawyer, Odile, had brown eyes\n'

    def test_good_report_passes(self):
        code, out = self.report(self.GOOD + '### J1 x\n> P1-C02: "the ring" was gone - gone\n')
        self.assertEqual(code, 0, out)
        self.assertIn('2 for Austin to check: E1, J1', out)

    def test_bad_reports_fail(self):
        for report, why in {
            '### J1 x\nNo evidence.\n': 'No quote, no finding',
            '### J1 x\n> P1-C01: words that are not there\n': 'not word for word in P1-C01',
            '### J1 x\n> P1-C01: My lawyer, Odile\n': 'it is in P1-C02',
            '### E1 x\n> P1-C01: I called my sister, Odile\n': 'only one side',
            '### J1 x\n> P9-C01: I called my sister\n': 'there is no P9-C01',
            '### J1 x\n> P1-C01: Odile\n': 'too short',
            self.GOOD + 'Example only: a\nExample only: b\n': 'one at most',
        }.items():
            code, out = self.report(report)
            self.assertEqual(code, 1, why)
            self.assertIn(why, out)

    def test_skipped_and_skimmed_chapters_fail(self):
        code, out = self.report(self.GOOD, log='> P1-C01: I called my sister, Odile\n')
        self.assertEqual(code, 1)
        self.assertIn('P1-C02 is missing', out)
        self.assertIn('P1-C01 needs a quote from its last quarter', out)

    def test_changed_manuscript_fails(self):
        self.report(self.GOOD)
        self.ms.write_text(self.ms.read_text(encoding='utf-8') + ' More.', encoding='utf-8')
        self.assertIn('is not the file this report was started on', self.run_tool('check_report.py', str(self.rep)).stdout)


class Spelling(unittest.TestCase):
    def test_close(self):
        for a, b, same in (('odile', 'odlie', True), ('sara', 'sarah', True), ('anna', 'hanna', True), ('mark', 'lola', False), ('ana', 'ann', False)):
            self.assertEqual(mentions.close(a, b), same, (a, b))


if __name__ == '__main__':
    unittest.main()
