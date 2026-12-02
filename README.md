# Amotional · The Feelings Factory

Emotions as AI agents. Amy (the amygdala) is the orchestrator: she reads your sentence, decides which emotions are relevant, and briefs each one. Every emotion answers with a confidence level, and Kore gives one clear decision. Optimo and Pessimo are a separate fast path.

Live: https://amotional.me

## What's inside
- `index.html`, `app/`: the chat interface. Static, no build step, no server.
- `app/scenarios.js`: the scripted scenarios. Edit them or add your own.
- `app/cast.js`: the cast, with colors and roles.
- `agents/*.md`: one definition file per agent, named after it. They can be copied as sub-agents into your own project, e.g. `.claude/agents/`.

## Run locally
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000.

This version is scripted and offline. There are no live AI calls.
