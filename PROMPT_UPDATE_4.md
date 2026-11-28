# PROMPT_UPDATE_4.md — Extreme simplicity (team direction, 29.11. night)

Precedence: AGENTS.md > PROMPT_UPDATE_4.md > PROMPT_UPDATE_3.md > PROMPT_UPDATE_2.md > PROMPT_UPDATE.md > PROMPT.md.

## Goal
Make ReCon radically simpler. The only thing the user must see: **which options exist, and which possible futures each option opens up.**

## The whole experience
1. One strategic question and a Start button.
2. **Choose a decision**: a few big, simple choices (one line each). Optionally write your own.
3. **Possible futures**: after the decision, show the few scenarios the world could move into (a short title + one sentence each).
4. Pick a future → it becomes the current situation → choose the next decision → see its futures, and so on.
5. A simple path shows where you are; you can go back to any earlier point and choose differently.

## Rules
- **No numbers** in the main view (no KPIs, euros, percentages, scores).
- **Remove unnecessary text everywhere.** One short title and at most one sentence per element. No explanations of the machinery.
- **Remove unnecessary features from the app** (detail panels, insight reports, feedback rows, provenance tags, technical labels). Keep only what supports: options → futures → next options.
- **Simple choices**: plain-language decisions, no forms or parameters.
- Keep the engine as it is (agents, Director, Analyst, belief state, branching); just do not expose it.
- Keep a minimal honesty line: futures are hypothetical, leadership data is synthetic.
- Later (not now): a decision tree or "floating clouds" visualisation. For now, a plain path is enough.
