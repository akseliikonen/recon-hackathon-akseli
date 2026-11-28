# ReCon demo script — 3 minutes (Atenos challenge)

**Core message:** *Same company. Same world. Same strategic decision. Different learning needs. Different strategically valuable futures.*
**Tagline:** *Don't simulate more futures. Explore the futures that teach you the most.*

Before the pitch, open the built app (`npm run build`, serve `dist/`, or the Cloudflare Pages URL) and click **New game** so the browser starts clean. The header badge shows `MOCK · IN-BROWSER` when no API is reachable; the flow is identical.

## 0:00–0:30 — The problem
"AI can generate unlimited futures. A leadership team has an hour. ReCon picks the futures that teach *this* team the most."

## 0:30–1:00 — World State 0
1. **Start** → Thansen → Finland → auto retail → **Start briefing**.
2. Point at: the market, competitors, and the data confidence tags. Say: "Leadership records are synthetic demo data and labelled as such."
3. **Make entry decisions** → Greenfield own stores · Regional cluster · At-par value · Stores + e-commerce · Planned → **Commit entry move**.

## 1:00–2:00 — Adaptive strategic learning (profile A)
4. **Explore this decision.** Stakeholder agents react, the Director builds 5–8 candidate futures, and the AI Analyst selects 3.
5. Left column, **Leadership context (profile A)**: "This team has discussed price retaliation and awareness. It assumes Finland can run alongside the Swedish rollout."
6. **Strategic insights**, top card: *ASSUMPTION CHALLENGE — Hidden dependency: the entry competes with existing priorities for the same resources.* Read the leadership-context line and the next question.
7. World card, **Why this matters to your leadership team**, then **WHY? CAUSAL CHAIN**: decision → agent reactions → model-calculated consequences.

## 2:00–2:30 — Same candidate pool, different team (profile B)
8. Click **Leadership profile B** (top right). The selection changes on the **same** candidate pool; B's top insight is competitive escalation and price (it assumed a calm first year).
9. **Compare leadership profiles on the same candidate pool**: generic baseline vs A vs B side by side. "The difference comes from the documented learning needs, not from a hard-coded rule."

## 2:30–3:00 — Keep learning, then decide
10. Click **Already considered** on an insight. It will not be pushed again without new value.
11. **Explore from this world**, then on the decision board click a next-question experiment (e.g. *Limit the initial rollout*). Branches stay intact in the **Strategy tree**; you can go back and try another decision from the same world.
12. **Compare & learning summary** → **Compare selected paths**. Show the **Conditional plan**, the challenged assumptions, the signals to watch and the investigations to do next. **Export Markdown**.

## Fallback (30 s) if the browser fails
Run `npm run learn` in a terminal. It prints the shared candidate pool, the generic baseline, and the selections, explanations and next questions for profiles A and B.

## Likely judge questions
- **Why no Monte Carlo or probabilities?** Synthetic frequencies would look precise without being calibrated. We show qualitative plausibility plus the assumptions behind each future; numbers come only from the deterministic state model.
- **Is the leadership data real?** No. It is a small synthetic fixture with stable source ids, every internal item is labelled, and public facts (e.g. the Swedish store target) are marked as public. In production it would come from the organisation's own records (board minutes, assumption registers).
- **How is this different from a war-game simulator?** The simulator is a means. ReCon also models what leadership already knows (the Leadership Belief State) and chooses the futures with the highest learning value for that team: blind spots, challenged assumptions and decision-changing dependencies.
