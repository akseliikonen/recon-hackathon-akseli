# PROMPT_UPDATE.md — additions and overrides to PROMPT.md (read after PROMPT.md)

**Precedence:** `AGENTS.md` > this file > `PROMPT.md`. Where this file conflicts with `PROMPT.md`, **this file wins**. Everything in `PROMPT.md` that isn't changed here still applies (stack, milestones, agents, data layer, design system, saving rules).

**Central product philosophy (show it in the UI and README):** *"Don't predict the future. Explore it before committing to it."*
The product is not a forecasting tool. It is an interactive strategy game in which leadership navigates a branching tree of alternative **world states**. What matters is the quality, diversity, explainability and strategic usefulness of the simulated futures, not predictive accuracy.

---

## U1. World State 0 + the strategic question (extends PROMPT §2 Phase 0)
- Every game starts with **World State 0** = the company's current reality (company DB + country DB + industry pack).
- At the start the user enters (or accepts the default) **primary strategic question**, e.g. *"How should Thansen expand into the Finnish market?"*. Store it in `meta.strategicQuestion`; every agent prompt receives it.
- World State 0 must be **inspectable before any decision** (the Briefing screen is its inspector): company situation, objectives, resources, constraints; market and competitive environment; stakeholders with **incentives, capabilities, interests**; financial and operational conditions; relevant history and evidence; existing risks, opportunities, uncertainties and assumptions.
- **Provenance on every fact** (add a field `provenance` next to `confidence`): `fact` (established, sourced) | `user_provided` (company DB / user input) | `inferred` (concluded by an agent) | `assumption` (simulation assumption). Show it in the UI with a small mono tag, e.g. `FACT`, `USER`, `INFERRED`, `ASSUMED`.

## U2. Three ways to decide (extends PROMPT §2 Phase 2 decision board)
1. **AI-generated options**: several *meaningfully different* actions based on the current world state (keep the posture diversity rule).
2. **User-defined decision**: any action in natural language, never limited to predefined choices → translated into a structured `Move`.
3. **No intervention**: keep the current strategy and see how the world develops.
- **Underspecified decisions:** if a user's decision lacks critical details, **list the assumptions needed** (shown to the user, editable) instead of silently inventing them. The Analyst's parse output gets a field `requiredAssumptions: Assumption[]`.
- The leadership team controls only its own actions, never the responses of external stakeholders.

## U3. Stakeholder agents: incentives and information asymmetry (extends PROMPT §6)
- **Common agent interface** for every stakeholder (external and internal):
  `{ observes: (world) => VisibleState, wants: Objective[] /* derived from data, e.g. incentives, budgets */, canDo: ActionMenu, triggers: TriggerRule[] /* what makes it react */ }`. Adding a new actor type should mean adding data, not code.
- **Behaviour comes from incentives and constraints, not from personality prompts.** E.g. a sales director's behaviour follows from the bonus structure; a regulated utility can't absorb a price rise, so it delays, asks for price protection or re-tenders.
- **Information asymmetry (required):** stakeholders **do not see the whole world state**. Implement `world/visibility.ts`: each actor type has a visibility filter (public market info, its own relationship with the company, public moves; NOT the company's internal cash, plans, other parties' private terms). Agents may react only to what they can observe. The Director checks this ("no reaction to confidential info the actor doesn't have").
- Reactions **cross group boundaries** (external → internal → external chains, e.g. customer asks for price protection → refused → customer re-tenders and doesn't renew its service contract → competitor offers a faster delivery → contagion to other customers → service revenue falls → hiring freeze → service worsens). The wave pipeline must allow this.
- Optional framing in the UI (labels only): **Blue cell** = leadership (the player), **Red cell** = competitors, **Green cell** = customers, partners, regulators, **White cell** = the impartial adjudicator (= the Director + state model).

## U4. Many candidate trajectories → pattern discovery → scenario selection (OVERRIDES PROMPT §7 steps 7–10 and §10)
Replace "the Director writes exactly 5 outcomes" with this pipeline:

1. **Reaction options (LLM, the expensive step, done once per decision):** in waves 1–3, each activated actor returns **2–3 alternative reactions**, each with a *rough* likelihood estimate, a rationale, and evidence/assumptions (e.g. customer: "asks for price protection 60% / accepts 40%"). Store these as a **reaction tree** for this decision.
2. **Trajectory sampling (cheap, no LLM):** sample **N candidate trajectories** (default N = 300 in mock and live; configurable) through the reaction tree + the surprise list with a seeded RNG. Use **beam search** to keep the tree tractable: at each level keep only the branches with the largest likelihood × impact (default width 5, depth 3–4). Every trajectory is applied with the deterministic **state model**, producing a resulting world state and KPIs. Respect time delays, capacity and cash (U7).
3. **Pattern discovery (1 LLM call + deterministic stats):** analyse the trajectories **collectively**. Find recurring stakeholder reactions, common causal chains, repeated vulnerabilities, shared traits of good outcomes, critical dependencies and assumptions, **tipping points/thresholds**, unexpected internal↔external interactions, and the factors that explain why trajectories diverge. Output `Mechanism[]`:
   `Mechanism { id, title, chain: string[] /* e.g. ["single distributor", "weak bargaining power", "price concessions", "falling margin", "no capital for expansion"] */, frequency /* share of sampled trajectories */, affectedKpis, thresholds?, evidence }`. Mechanisms are surfaced as **strategic insights** in the UI, not buried in narratives.
4. **Scenario selection (deterministic scoring + 1 LLM call for the narratives):** score candidate clusters on **Plausibility, Impact, Novelty, Diversity, Actionability** (0–1 each, documented weights) and pick **3 future world states by default** (configurable 3–5). The default mix is:
   - **Baseline World**: a relatively ordinary, plausible development
   - **Critical Risk World**: a credible adverse outcome with potentially severe consequences, even if less frequent (this replaces the "worst plausible" button; keep the button as a shortcut to it)
   - **Discovery World**: an unexpected opportunity, interaction or dependency
   The categories are flexible: if two different risks teach more than an optimistic world, show both. Avoid redundant outcomes and implausible extremes.
5. A **"Generate more futures"** button re-samples/re-selects from the same reaction tree (cheap), or regenerates reaction options (costly).

**Probabilities: honesty rule (OVERRIDES "probabilities sum to 100%" in PROMPT §2/§4.4/§10):**
- **Never present simulation frequencies as calibrated real-world probabilities.** Display them as **"Share of simulated trajectories"** (e.g. `SIM SHARE 38%`) plus a qualitative **plausibility** label (`high / medium / low`), with a tooltip: *"Frequency within generated simulations, not a calibrated forecast."*
- Rename `pathProbability` → `pathPlausibility` (product of the sim shares along the path) and label it in the UI as `PATH PLAUSIBILITY (UNCALIBRATED)`. Keep the calibrator (base-rate blending) but call its output "estimated likelihood (uncalibrated)".
- **Don't fabricate numerical precision.** Round, show ranges when the evidence is weak (e.g. "€1.2–1.8M"), and mark assumption-driven numbers.
- Distributions instead of single numbers where useful: e.g. "In 38% of simulated trajectories, Finnish revenue in Q4 is below €3M"; "the worst 5% of trajectories look like this".

## U5. Future world states are rich, inspectable objects (extends PROMPT §4.1 / §4.5)
Each selected future = a new tree node whose `WorldState` additionally contains:
- `id`, `parentId`, the **strategic decision** that started the trajectory, the **simulated time horizon**
- updated company/market/financial/operational conditions; updated stakeholder **positions, incentives and relationships**
- `causalTimeline: CausalStep[]` (ordered: who did what, why, what changed; links to events/evidence)
- `diffFromParent` (key KPI and state differences, computed, not written by the LLM)
- `mechanisms: Mechanism[]` (the recurring mechanisms related to this world)
- newly emerging risks and opportunities (the Opportunity Engine output)
- critical assumptions and uncertainties
- `signals: Tripwire[]` (real-world signals leadership could monitor)
- `nextActions: Move[]` (potential next strategic actions)
- evidence and assumptions supporting the developments
The UI must let the user see **both what the world looks like and why the simulation got there** (a "Why?" panel with the causal timeline).

## U6. Recursive branching, navigation and counterfactuals (extends PROMPT §2 / §4.5)
- Two kinds of branches, visually distinct in the tree: **Decision branches** (the leadership's actions, accent colour) and **Outcome branches** (the environment's responses, neutral colour).
- Loop: `World State → Decision → many trajectories → pattern discovery → scenario selection → alternative world states → new decision`. Generated **on demand**, never the whole tree up front; no fixed depth limit.
- From any node the user can: inspect its conditions and causal history; get AI recommendations; define a new action; continue without intervention; generate more futures; go back and try a different decision; **compare branches**.
- Existing nodes and branches are **immutable**: new branches never change them. Every new simulation **inherits the parent node's** conditions, history, assumptions and accumulated consequences (it never restarts from the original company profile).
- **Counterfactual analysis:** when the user tries a different decision at the same node, **reuse the same external assumptions and random streams** (common random numbers: same seed for surprises/macro, same reaction-option tree where the actors are unaffected), so that differences in results come from the decision, not from luck. In Compare, show "what this decision changed" relative to the alternative.

## U7. World consistency (extends PROMPT §4.2 / §9; implement as `world/consistency.ts` validators, tested)
The LLM proposes; the simulation logic validates. Reject or adjust (and log why) any proposal that violates:
- capital can't be spent twice; cash and committed capex decrease accordingly
- production/capacity can't be exceeded without a corresponding operational change
- actions that take time can't produce immediate results without justification (lead times from the industry pack: e.g. a store opens ≥ 1 quarter after the decision)
- stakeholders can't react to information they don't have (U3 visibility)
- earlier contractual commitments and decisions stay in force in later rounds
- financial consequences must follow from the stated assumptions and formulas
Add tests for each rule.

## U8. Strategic output = a conditional strategy (extends PROMPT §2 Phase 3 / report)
The memo must not just recommend one "optimal" strategy. It must state:
- the conditions under which each strategy succeeds or fails
- the critical assumptions that must hold (an **assumption register**: owner, value, which simulations broke it)
- overlooked risks and opportunities; early-warning signals; preventive actions and contingency plans
- decision points where leadership should reconsider; alternatives if circumstances change
- and end with a **conditional strategy statement** in this form: *"Proceed with strategy A. If signal X emerges, switch to strategy B. If threshold Y is breached, reconsider or suspend the investment."*
Robustness beats expected value: in Compare, rank alternatives by how well they hold up in their Critical Risk worlds, not only by the average.

## U9. Learning mode (stretch, after M6)
Optional toggle **"Predict first"**: before revealing the simulated reactions, the leadership team guesses how 3–4 key stakeholders will react; afterwards the tool shows the guess vs. the simulation and keeps a small score. Purpose: the company trains itself to anticipate reactions better.

## U10. MVP demonstration order (use as the acceptance checklist for M5–M6)
1. Create and inspect World State 0. 2. Submit a user-defined decision. 3. Generate multiple candidate trajectories. 4. Identify recurring causal patterns (mechanisms). 5. Select three strategically informative future worlds. 6. Inspect the selected worlds and their causal histories. 7. AI-suggested and free follow-up decisions. 8. Recursive new branches. 9. Navigate back to earlier world states. 10. Compare alternative strategic paths.
One company (Thansen) and one strategic question in the demo, but the architecture stays company- and industry-agnostic. Use an existing LLM for reasoning; no training or fine-tuning.

## U11. Changes to milestones and tests
- **M1:** add `provenance`, `visibility.ts`, `consistency.ts` + tests.
- **M3:** implement U4 (reaction options → beam/Monte Carlo sampling → mechanisms → scenario selection with 3 worlds) instead of "5 outcomes"; `npm run sim` prints the 3 selected worlds per round with their type (Baseline / Critical Risk / Discovery), sim share, plausibility and the top mechanisms. Tests: N trajectories are sampled deterministically with a seed; selection returns 3 diverse worlds incl. one Critical Risk; counterfactual runs with the same seed differ only through the decision; frequencies are never labelled "probability" in API outputs (field names `simShare`, `plausibility`).
- **API:** `POST /api/round/run` returns `{ worlds[3..5], mechanisms, trajectoryStats, agentTrace, warnings }`; add `POST /api/round/more` (generate more futures from the same reaction tree).
- **UI (M5–M6):** the outcome cards become **world cards** (Baseline / Critical Risk / Discovery tags), each with a "Why?" causal timeline; a **Mechanisms panel** (recurring causal chains as small chain diagrams); a distribution strip (share of trajectories by KPI band); decision vs outcome branches styled differently in the tree minimap; header readout `PATH PLAUSIBILITY (UNCALIBRATED)`.
- LLM budget per decision stays ≤ ~15 calls: actors' reaction options (≤ 10) + pattern discovery (1) + scenario narratives (1) + analyst suggestions (1). The sampling of trajectories is pure code.
