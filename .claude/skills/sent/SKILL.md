---
name: sent
description: Log a query Austin has sent to a literary agent, from plain language. Use for "/sent", "I sent it to the first three", or "queried her yesterday with ten pages".
argument-hint: <what was sent, in your own words>
---

# /sent

Austin sends; this only writes it down. One command per agent, from `austin-os`, after pulling `austin-querying`:

`npm run -s query -- sent <agent> --date YYYY-MM-DD --method <email|QueryManager|…> --letter v1 --pages <v1|none> [--note "…"]`

- **Date:** always pass it. This machine's clock is UTC, so in the evening it can already say tomorrow. Use Austin's own date; if it isn't clear, ask.
- **Method:** from the agent's packet, unless he says otherwise.
- **Letter:** the version he used. The newest file is the default.
- **Pages:** `none` if no sample pages went. It's a result compared later, so if he didn't say and the packet leaves it optional, ask.
- If a name fits two agents, ask which.

Pass on every "Note:" line. Then commit `austin-querying` and tell him the reply-by date.

If he got something wrong, correct it: `npm run -s query -- fix <agent> date_sent=2027-01-04`. Never edit `log.csv` by hand.
