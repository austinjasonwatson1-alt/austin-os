---
name: batch
description: Show the next batch of literary agents to query, recheck each one, take out the closed ones and suggest replacements. Use for "/batch", "who's next to query?", or "is batch 2 ready?".
---

# /batch

1. In `austin-querying`, pull first. Then run `npm run -s query -- batch` from `austin-os`.
2. **If it says HOLD**, stop there: tell Austin who is still being waited for and until when. Only go on if he says to.
3. **Rechecks.** A recheck lasts seven days, so if his letter or pages aren't ready, say so and ask before spending time on them. Otherwise, for each agent under "Needs a live recheck", follow the `packet` skill's steps.
4. **Take out the STOPs**: `npm run -s query -- batch remove <id,id> --why "closed 5 Jan"`. Say who and why. They stay on the list, and can come back once a recheck says they're open.
5. **Fill the gaps** to about eight. Give Austin the suggestions, and add the ones he agrees to with `npm run -s query -- batch add <id,id>`. Recheck them too. Some will turn out closed, so repeat until the batch is about eight or nobody is left.
6. Commit `austin-querying`.
7. Report: ready, not ready and what each still needs, and who was taken out. If nothing has been sent yet, go through the "Before the first real send" list with Austin and get a yes to each.

Never write or suggest wording for a letter or personal line. Never send, submit or sign up for anything.
