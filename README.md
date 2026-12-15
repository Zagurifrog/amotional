# Amotional · The Feelings Factory

Emotions as AI agents, in a Grok-style multi-agent chat. Amy (the amygdala) leads: she reads your sentence, decides which emotions are relevant, and briefs each one. Every emotion works its own single mission in its own live tab and answers with a confidence level. Kore (the cortex) weighs them and gives one clear answer: go, no-go, or go with conditions. Optimo and Pessimo are a separate fast path.

Live: https://amotional.me · powered by [Tal Zaguri](https://www.linkedin.com/in/tal-zaguri/)

## Two modes
- **Demo** (default): plays the scripted scenarios in `app/scenarios.js`. No network calls, no key.
- **Live**: paste your own Claude API key and the council runs for real on `claude-sonnet-5-5`. Each agent's system prompt is its own `agents/<id>.md` file.

## How the key is kept safe
This is a static site with no server, so the key never reaches one.
- It lives only in a JavaScript variable for that browser tab. Nothing is written to localStorage, sessionStorage, cookies or the URL. Reload or "Forget key" removes it.
- It is sent only in the `x-api-key` header, only to `api.anthropic.com`.
- `index.html` sets a Content-Security-Policy: only this site's own scripts run, and the page can connect only to itself, `api.anthropic.com` and the feedback form.
- Model output is always rendered as text, never as HTML.
- Use a separate key with a spend limit, and delete it when you're done.

## What's inside
- `index.html`, `app/`: the chat interface. Static, no build step.
- `app/live.js`: live mode (routing, streaming, error handling). `app/live.test.js` tests it.
- `app/scenarios.js`: the scripted scenarios. Edit them or add your own.
- `app/cast.js`: the cast, with colors, roles and each agent's mission.
- `agents/*.md`: one definition file per agent. Copy them as sub-agents into your own project, e.g. `.claude/agents/`.
- `backup-v2/`: the previous version of the chat.

## Run locally
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000.

## Tests
```bash
node --test app/live.test.js
```

## Disclaimer

For demo purposes only. Amotional is a demo project, not a product, and nothing it says is professional, medical, financial or legal advice.
