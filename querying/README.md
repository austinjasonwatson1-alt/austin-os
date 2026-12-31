# Querying

The one home for query data. Everything here except this file stays out of git, because the repo is public.

- `agents.json`: every agent, with source links (`src`) and the date last checked (`checked`). Field names are the Agent Query Desk's own.
- `reports/requirements.md`: what the research hasn't found yet, batch by batch.
- `reports/spot-check.md`: five random agents to compare with the desk by eye.

Rules: one agent per agency at a time. Austin writes every letter, synopsis, bio and personal line. Nothing here sends or submits anything.

```bash
npm run query:import -- path/to/desk.html
```

```bash
npm run query:check -- path/to/desk.html
```

The import runs once. It refuses to replace an existing `agents.json`, since later rechecks are kept there.
