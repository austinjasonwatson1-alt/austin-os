---
name: continuity
description: Read a whole manuscript in order, build a record of its timeline, people, objects, knowledge and plants, and report where the book contradicts itself. Use when Austin asks for a continuity check or runs /continuity.
argument-hint: "[book folder, if not writing/the-life-i-deserve]"
---

# Continuity

Read every chapter of the newest export, in order, and find where the book contradicts itself.

`BOOK` below is `$ARGUMENTS`, or `writing/the-life-i-deserve` if that is empty. For any other book, add `--book BOOK` to `chapters.py` and `mentions.py`.

This repo is public and `writing/` is git-ignored. Never commit anything from it, never use `git add -f`, and never put plot, names or quotes in a commit message, in `tools/` or in this file. Because the folder is ignored, Grep may skip it silently: use the scripts below, or Read with a full path.

## Rules

1. Never change the manuscript, by any tool or shell command. Everything you write goes in the report folder.
2. Never write prose meant for the book. Name the problem. At most one short example fix per finding, on a line that starts `Example only:`.
3. No quote, no finding. Quote word for word and give the chapter.
4. If the manuscript and `story-facts.md` disagree, the manuscript wins. Report it. Change neither.
5. An **error** is the book contradicting itself. A **judgment call** is something a reader might not like or might question. Keep them apart. Two different people with one name, and nobody on the page noticing, is filed as an error. Someone knowing a thing before they could is an error if the book rules out their having learned it, and a question if they might have.
6. Deliberate ambiguity is not an error. Narrators may lie, misremember or leave things out. Before calling two versions a contradiction, ask whether the difference is the point. If you are unsure, it is a question for Austin, not an error.

A clean result is a good result. Do not pad the report, and do not raise a judgment call to an error to make the list look stronger.

## 1. Set up

Read, in this order, whichever exist: `BOOK/revision-notes.md` (private rules and the objects to watch in this book), `BOOK/story-facts.md`, `BOOK/fix-list.md`, `BOOK/status.md`, `writing/editorial-standards.md`. Say which are missing and carry on. If there is no manuscript, stop and say so.

They tell you what to watch for. They are not evidence: a finding rests on the manuscript alone.

    python3 tools/revision/chapters.py list --report

This makes `BOOK/reports/<today>-continuity/` (the report folder) and saves `chapters.md` in it. Read "Check these". Chapter headings with no number ("The Long Night") go in `BOOK/headings.txt`, one to a line, exactly as the book prints them; make the list again after adding any. If chapters still look missed, doubled or misread, sort that out with Austin before reading on. If today's folder already holds a `read-log.md` and the same fingerprint, a run was interrupted: read the records and go on from the first chapter not in the log.

## 2. Read every chapter, in order

    python3 tools/revision/chapters.py show P1-C01

Read all of it yourself, one chapter per call, start to finish. Do not hand chapters to subagents: contradictions live between chapters, and a summary loses them. If output is cut off, Read the export at the line numbers in `chapters.md`.

**After each chapter, before opening the next, add to the records on disk.** The conversation may be summarised partway through; the files are your memory. Look back at them often.

Keep entries short. Quote for anything that could be contradicted later: a date, an age, a colour, who has the thing, who knows. A plain mention that changes nothing needs only its chapter.

Evidence is always a line of its own, one unbroken quote from one chapter, exact words, three words or more, no "..." to join pieces:

    > P1-C05: the exact words

- `read-log.md`: a heading for the chapter, its point of view, one plain sentence on what happens, and one quote from its last page. If `chapters.md` shows `?` for the point of view, settle it here.
- `timeline.md`: every date, weekday, season, holiday and elapsed time. Add as you read, and put it in story order at the start of step 3. Note both when the scene happens and when it is told. Work out what the text implies ("three weeks after the party") and say it is worked out.
- `people.md`: one entry per **person**, not per name. Names and spellings used, age, eye colour, hair, job, family, home, with a quote for each fact. When a name turns up, ask whether this is the same person as before. If a job, a relation or a history does not fit, start a second entry.
- `objects.md`: every object that is handed over, hidden, lost, broken, taken or noticed twice, and all those in `revision-notes.md`. For each: where it is and who last held it, chapter by chapter.
- `knowledge.md`: for each secret or fact that matters, who knows it, from which chapter and how. Note anyone who acts on something before they could know it.
- `plants.md`: what is set up, where it pays off, and what never does. Also payoffs with no setup.

Where two narrators tell the same event differently, record both versions side by side with a quote for each. Do not decide yet.

## 3. Cross-check by count

Reading misses things that counting catches. Run each and compare with your records:

    python3 tools/revision/mentions.py names
    python3 tools/revision/mentions.py time
    python3 tools/revision/mentions.py looks
    python3 tools/revision/mentions.py find WORD "OTHER WORDS"

- `names`: for **every** name, ask whether each chapter means the same person. Check every near spelling.
- `time`: it does not catch "that night" or "in the morning", so your own record leads. Recount the calendar with Python rather than in your head, including weekdays, ages, and anything with a fixed length such as a school year, a lease or a prescription.
- `find`: trace each watched object and each open plant through every mention. A plant "never pays off" only after you have searched for it, and for other words for it.

Every suspicion goes back to the chapter. Read the scene around both lines before you write it down.

## 4. Try to knock each one down

For each candidate ask: Could both be true? Did time pass between them? Is a narrator lying, guessing, or being misled? Is it a flashback? Does a later chapter explain it? Is it the twist at work? Drop what falls over. Move what you cannot settle to Questions.

## 5. Write `report.md`

    # Continuity: <export file>, <date>
    What was read (chapters, words), counts by section, and the three that matter most.

    ## Errors
    ### E1 <short name of the problem>
    **Chapters:** P1-C05, P2-C03
    > P1-C05: exact words
    > P2-C03: exact words
    **Problem:** what cannot both be true, in one or two sentences.
    **Touches:** other chapters that would need to change.
    Example only: optional, one, short.

    ## Manuscript against story-facts.md     (F1, F2; quote the facts file as "> story-facts: words")
    ## Judgment calls                         (J1, J2)
    ## Questions for Austin                   (Q1, Q2: "Is this difference on purpose?", with **Question:** in place of **Problem:**)
    ## Checked and fine                       (near misses worth knowing about, one line each)

If a section is empty, keep its heading and say so, or say why it was not checked. Errors first, worst first: what breaks the plot, then what a careful reader would catch, then small slips. An error quotes both sides. If two people share a name, say who each one is and list every chapter each appears in.

## 6. Prove it

    python3 tools/revision/check_report.py BOOK/reports/<today>-continuity

Fix what it lists and run it again until it passes. Fix a failed quote by going back to the chapter, never by loosening the claim to fit. If the evidence is not there, delete the finding. The script also confirms the manuscript has not changed.

Then tell Austin, briefly: the counts, the three that matter most, where the report is, and the finding numbers the script picked (ten, or all if there are fewer) for him to mark real or not real. The bar is eight of ten. Ask him to answer the questions too: they are not in the ten, and one of them may matter most. In a cloud session the folder disappears when the session ends, so send him the files. Stop there: do not start fixing, and do not touch `fix-list.md`.
