---
name: reply
description: Log what a literary agent said back, from plain language, such as "she asked for the full" or "he passed". Also for a nudge Austin sent, or closing a query by silence. Use for "/reply".
argument-hint: <what they said, in your own words>
---

# /reply

From `austin-os`, after pulling `austin-querying`:

`npm run -s query -- reply <agent> <what> --date YYYY-MM-DD [--note "…"]`

| He says | what |
|---|---|
| asked for pages, a partial, the first 50 | `partial` |
| asked for the full, the whole book | `full` |
| offered, wants a call about representation | `offer` |
| passed, declined, form rejection | `pass` |
| never answered, and their rule is that means no | `closed` |
| he withdrew it | `withdrawn` |
| he sent a follow-up | `nudge` |

- **Date:** when the reply came, in Austin's own time zone. This machine's clock is UTC. If it isn't clear, ask.
- If it isn't clear which one it is (a "call" may or may not be an offer), ask. Don't guess.
- Put anything useful they said in the note, short and in their words. If they gave feedback, quote it; don't interpret it.
- An offer: congratulate him, say to get professional advice, and stop there. No advice on contracts or terms.

Pass on every "Note:" line, commit `austin-querying`, and confirm in one line. Correct mistakes with `npm run -s query -- fix <agent> status=pass`, never by editing `log.csv`.
