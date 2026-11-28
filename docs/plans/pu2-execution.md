# Execution plan for PROMPT_UPDATE_2 (team priority: §7–15 and §20–21)

`PROMPT_UPDATE_2.md` (repo root, verbatim from the team doc) is binding. This file is only the working plan.

## Already in place (keep)
- `src/engine/orchestrator/`: reaction tree from stakeholder agents in waves, Director activation and screening, `simulateTrajectory` (deterministic state model), `chooseWorld` (immutable branches), `suggestMoves`, `parseMove`, `npm run sim`.
- The sampler is kept only as the candidate generator. Active pipeline = **5–8 distinct candidate futures** (§3.2), no synthetic percentages in the UI (§3.4, §19.6). The `simShare` fields stay in the schema for compatibility.

## Build order
1. **§7 Org knowledge fixture.** `data/org/<companyId>.json`: sources with stable ids and a provenance label (`public_fact | user_provided | synthetic | inferred | assumption`), all internal items marked as synthetic demonstration data. Contains two leadership profiles (§20 A and B).
2. **§8 Leadership Belief State.** Zod schema in `src/engine/learning/schemas.ts` (assumptions with status and confidence, expected reactions, known risks, open questions, prior decisions, disagreements, explored insights). Epistemic rule: absence ≠ ignorance (`coverage: explicit | discussed_unresolved | inferred | not_addressed | unknown`).
3. **§10 Exploration brief (before simulation).** Deterministic analyst: priority questions, assumptions to stress-test, potential blind spots, evidence refs, suggested actors, `openExplorationRequired: true`. It passes only *actor priority hints* to the Director, never outcomes.
4. **§11 Candidate analysis (after simulation).** Every candidate gets generic theme tags from its reactions, effect paths and KPI deltas (`competitive_price`, `customer_demand`, `resource_strain`, `capital`, `supplier_dependency`, `regulatory`, `opportunity`). Findings are classified against the belief state into 6 classes (already understood / underexplored / blind spot / assumption challenge / new opportunity / uncertain).
5. **§12 Strategic information value.** Ordinal A–G scoring (plausibility, impact, knowledge gap, decision relevance, actionability, marginal diversity, evidence quality) plus a greedy pick of about 3 worlds. A *generic baseline* selection (plausibility + impact + diversity only) for §21.
6. **§13 StrategicInsight objects** (title, classification, causal chain, related worlds, challenged assumptions, leadership and simulation evidence refs, impact, plausibility, decision relevance, uncertainty, research question, responses, signals) plus "Why this matters to your leadership team" per world.
7. **§14** Hidden resource dependency: emerges from the resource-strain theme plus the fixture's assumption "Finland alongside Sweden". Not hard-coded: it appears only if a candidate carries the theme.
8. **§15 Session learning.** `LearningSession` (separate from the world state): feedback `already_considered | new_insight | challenges_assumption | needs_investigation`, which updates the belief state's `exploredInsights` and lowers repeat value. It survives going back to earlier nodes.
9. **§16** Next question plus 3–5 experiments (moves) from the insight.
10. **§20–21 Controlled demo.** `npm run learn`: the same node, move and candidate pool, profiles A and B plus the baseline, showing the selections and their explanations side by side. Tests: different priorities, no repetition, absence ≠ ignorance, no implausible novelty, no numeric probabilities.
11. API: `round/run` takes `profileId` and returns `learning` {brief, insights, selection, baseline, nextQuestion}; new `POST /api/learning/feedback` and `GET`-equivalent `POST /api/learning/profiles`; wire the 501s.
12. UI (small): War room = decision, insights panel (prominent), 3 world cards with "why this matters", profile switch A/B, feedback buttons, back to node. Hide numeric percentages.

Engine stays generic (no company names in `src/engine`). Mock mode = deterministic; live LLM optional later.
