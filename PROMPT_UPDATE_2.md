# **PROMPT_UPDATE_2.md — ReCon: Adaptive Strategic Learning Engine**

## **0. Read this first — major product direction update**

This document represents the team's latest decisions following extensive discussion about the product, its architecture, its differentiation, the Atenos challenge, and the practical limitations of the hackathon.

Read AGENTS.md, PROMPT.md, PROMPT_UPDATE.md, PROGRESS.md, DECISIONS.md and the relevant existing implementation before making changes.

Precedence:

AGENTS.md > PROMPT_UPDATE_2.md > PROMPT_UPDATE.md > PROMPT.md

Where this document changes earlier product requirements, this document takes precedence. Repository coordination, file ownership, testing and security rules remain mandatory.

**Do not restart the project.**

A considerable amount of implementation already exists. Inspect it, preserve working functionality, reuse existing components and make focused changes. Coordinate with other coding agents before modifying shared files.

The remaining hackathon time and available computational resources are limited. Prioritize a convincing, reliable, end-to-end demonstration over architectural completeness, simulation scale or elaborate game mechanics.

-----

# **1. Updated product vision**

Our original approach focused on building an interactive, agent-based strategic war game.

Following further research and discussion, we recognize that strategic war games, multi-agent simulations, scenario generation and branching decision trees already exist in various commercial products and academic methods.

Building another simulation engine is therefore not our primary intended innovation.

The more important unresolved problem is:

**If AI can generate a practically unlimited number of possible futures, how can it maximize what a leadership team learns within a limited amount of time?**

ReCon should evolve from a Strategy Simulator into an **Adaptive Strategic Learning Engine**.

The simulation engine remains essential, but it is a means to an end.

Our objective is not to produce the largest number of simulations, the most sophisticated game mechanics, or the most accurate numerical forecasts.

Our objective is to produce the most strategically useful new understanding for the specific leadership team using the product.

The guiding principle is:

**Optimize for the value of strategic learning, not the volume of simulated futures.**

ReCon should answer:

  - What could happen that leadership has not adequately considered?
  - Which existing assumptions may be incomplete or incorrect?
  - Which plausible developments would materially change the decision?
  - Which hidden interactions or dependencies deserve attention?
  - What should leadership investigate next?

ReCon should help leadership become better prepared to make decisions, rather than attempting to make all decisions on its behalf.

-----

# **2. Alignment with Atenos and the OTA leadership philosophy**

The Atenos challenge asks leadership teams to explore strategic actions and their consequences over multiple rounds.

Its objective is to expose weaknesses, interactions and opportunities that would otherwise remain invisible, rather than predict the future.

Risto Siilasmaa's publicly described Observe–Think–Act leadership framework provides relevant conceptual foundations.

Public reference:

<https://www.ota-book.com/toolkit>

Relevant concepts include:

  - Reality Lattice
  - Decision Ledger
  - Assumption Register
  - Adversarial Engine
  - Scenario Mapping
  - Strategy Coherence Engine
  - Calibration Tracker
  - Double-loop learning

These concepts suggest a broader leadership environment in which organizational knowledge, decisions, assumptions and learning accumulate continuously.

We are not claiming that Atenos has already implemented these tools or that we have access to its internal systems.

Instead, design ReCon as a component that could operate within such an organizational intelligence environment.

For the hackathon, assume that the necessary organizational knowledge infrastructure already exists.

Our contribution is the intelligent use of that information for strategic exploration.

-----

# **3. Major technical simplification — remove unnecessary simulation complexity**

This section overrides the previous requirements for Monte Carlo sampling, beam search, large trajectory counts, probability calibration, path probabilities and distribution-based scenario selection in the active demo pipeline.

## **3.1 Do not require Monte Carlo simulation**

The MVP does not need:

  - 300 sampled trajectories per decision.
  - Monte Carlo simulations.
  - Beam search.
  - Large combinatorial reaction trees.
  - Probability calibration algorithms.
  - Statistical distributions derived from synthetic trajectory counts.
  - Multiplication of path probabilities.
  - Extensive numerical optimization.
  - Hundreds of independent LLM calls.

These mechanisms can remain in the codebase if already implemented and harmless, but they must not be required for the main demo flow.

Do not spend additional hackathon time developing them.

## **3.2 Lightweight scenario generation**

Instead, use a lightweight qualitative and semi-quantitative simulation process.

For a selected strategic decision:

1.  Identify relevant stakeholders.
2.  Ask the activated stakeholder agents to propose plausible reactions.
3.  Where useful, generate alternative reaction options.
4.  Allow a limited number of subsequent reactions and counter-reactions.
5.  Have the Game Director construct approximately 5–10 meaningfully different candidate event trajectories.
6.  Validate and apply their consequences using the existing state model where possible.
7.  Pass the resulting candidate futures to the AI Analyst.
8.  Select approximately three strategically valuable futures for the user.

The number of candidate trajectories is configurable. Reduce it if necessary for latency, context limits or reliability.

Generating five coherent candidates is better than generating ten superficial or inconsistent candidates.

The number of displayed worlds should remain small by default.

## **3.3 Preserve the meaningful part of simulation**

Simplifying the simulation must not turn it into a generic LLM storytelling exercise.

Preserve:

  - Independent stakeholder reasoning.
  - Actor-specific incentives and constraints.
  - Information asymmetry.
  - Interactions between actors.
  - Second-order consequences.
  - Financial and operational consistency.
  - Causal event sequences.
  - Persistent world states.
  - Multi-round exploration.

The LLM proposes plausible developments. Existing deterministic code validates and applies consequences.

Reuse existing financial and operational calculations wherever practical.

Do not invent precise probabilities or financial results without sufficient supporting assumptions.

## **3.4 Honest treatment of uncertainty**

Use qualitative plausibility assessments:

  - High plausibility.
  - Medium plausibility.
  - Low plausibility, but strategically relevant.

Explain what makes a development credible and which assumptions it depends on.

These are qualitative assessments, not calibrated forecasts.

Do not display synthetic frequencies, numerical scenario probabilities, percentile distributions or compounded path probabilities when they are not supported by the actual method.

If existing schemas require such fields, maintain compatibility temporarily while removing misleading numerical interpretations from the active pipeline and UI.

-----

# **4. Updated conceptual architecture**

The product should have two clearly separated intelligence layers.

## **Layer 1 — World Simulation**

Responsible for answering:

*"What could plausibly happen in the world following this strategic decision?"*

Components:

  - World State.
  - Stakeholder agents.
  - Game Director.
  - Existing simulation rules and state model.
  - Candidate future generation.

## **Layer 2 — Strategic Learning**

Responsible for answering:

*"Which of these possibilities should this particular leadership team explore, and why?"*

Components:

  - Organizational knowledge.
  - Leadership Belief State.
  - Knowledge Gap Analysis.
  - Adaptive scenario selection.
  - Strategic insight generation.
  - Next research question generation.
  - Learning feedback.

The first layer models possible developments in the business environment.

The second layer models leadership's current understanding and learning needs.

These responsibilities must remain distinct.

Conceptual flow:

Organizational Knowledge  
→ World State + Leadership Belief State  
→ AI Analyst identifies strategically important uncertainties  
→ Game Director coordinates stakeholder agents  
→ Lightweight simulation generates candidate futures  
→ AI Analyst evaluates candidate futures  
→ Three strategically valuable worlds are presented  
→ Leadership explores, learns and makes decisions  
→ Leadership Belief State is updated  
→ Repeat.

-----

# **5. Stakeholder agents and adaptive actor resolution**

Retain the independent stakeholder agent approach.

Do not replace all stakeholders with one generic agent that invents every reaction.

However, not every real-world individual or organization requires a separate agent.

Use three levels of modelling resolution.

## **5.1 Individual agents**

Use independent agents for strategically important actors that possess:

  - Significant influence over the strategic outcome.
  - Independent decision-making authority.
  - Distinct incentives and constraints.
  - The ability to create meaningful second-order consequences.

Examples in the Thansen case:

  - Motonet.
  - Biltema.
  - Other strategically relevant competitors.
  - A critical supplier or distribution partner.
  - An important internal decision-maker or department.

Each individual agent should have its own goals, capabilities, constraints, relevant information, commitments and action history.

All agents may use the same underlying language model.

Separate agents mean separate reasoning contexts, not separately trained models.

## **5.2 Aggregated agents**

Use group-level agents when individual actors have sufficiently similar interests and separate modelling would add little strategic value.

Examples:

  - Small workshops.
  - Smaller suppliers.
  - Customer segments.
  - Groups of landlords.
  - Employee groups.

## **5.3 Mathematical or simplified behavioural models**

Use existing deterministic models or simple parameter-based assumptions when aggregate behaviour is more relevant than individual strategic decisions.

Examples:

  - Consumer demand.
  - Price sensitivity.
  - Inflation.
  - Seasonal effects.
  - Awareness and market penetration.

Do not simulate thousands of individual consumers.

However, a major B2B customer may deserve an independent agent if its decision materially affects the company.

## **5.4 Actor Selection Engine**

Conceptually, actor selection should depend on:

  - The company.
  - The industry.
  - The strategic question.
  - The specific strategic decision.
  - The current world state.
  - The potential impact and relevance of each actor.

The system should determine which actors need independent reasoning and which can be aggregated or represented by mathematical models.

An LLM can propose this selection using the existing Industry Pack and actor registry.

For the MVP, reuse existing actor definitions and implement lightweight relevance-based activation rather than building a complex universal actor-generation system.

## **5.5 Dynamic activation**

An actor does not need to be activated every round.

Activate actors when the strategic move or a subsequent event materially affects them.

If an important new interaction emerges, allow a limited additional reaction from the affected actor.

Long-term, modelling resolution could adapt dynamically. For example, an initially aggregated supplier group could be separated into an independent critical supplier agent if a dependency becomes strategically important.

This is an architectural direction, not a mandatory hackathon feature.

**The objective is not maximum actor resolution. The objective is sufficient resolution to reveal strategically valuable interactions.**

-----

# **6. Game Director — impartial world orchestration**

The Game Director is responsible for coordinating the world simulation.

Retain the existing Director agent and deterministic orchestration code wherever possible.

The Director should:

  - Identify relevant and affected actors.
  - Coordinate actor activation.
  - Organize reactions into a limited number of waves.
  - Ensure actors respond only to information available to them.
  - Detect contradictory or causally inconsistent developments.
  - Construct diverse, plausible event trajectories from agent reactions.
  - Coordinate with the state model to update the world.
  - Explain the causal sequence within each candidate future.

The Director must not simply combine incompatible reaction options.

For example, a competitor reaction that depends on another competitor cutting prices must not appear in a trajectory where that price cut never occurred.

When necessary, generate conditional reactions or reactivate an important actor after a material state change.

The Director may reason about causal relationships within an individual future.

However, it is not primarily responsible for evaluating what the leadership team should learn across all candidate futures.

That responsibility belongs to the AI Analyst.

**The Director is responsible for world coherence. The AI Analyst is responsible for strategic learning.**

-----

# **7. Assume existing organizational intelligence**

A major product decision is that ReCon operates with access to a rich organizational knowledge base.

Assume the company has used a broader organizational intelligence or leadership platform for a sufficient period of time.

The information available could include:

  - Historical leadership and board meeting minutes.
  - Strategic plans.
  - Previous strategic decisions and their rationales.
  - Management discussions.
  - Previously identified risks.
  - Assumption registers.
  - Business objectives and strategic priorities.
  - Financial and operational information.
  - Organizational structures.
  - Internal culture and working practices.
  - Departmental objectives.
  - Individual and departmental incentive structures.
  - Resource allocation commitments.
  - Historical disagreements within leadership.
  - Previously explored strategic alternatives.
  - Previous simulation findings.

For the hackathon, do not build the infrastructure required to collect this information.

Do not prioritize:

  - Enterprise integrations.
  - Meeting transcription systems.
  - Document ingestion pipelines.
  - Vector databases.
  - Complex onboarding questionnaires.
  - Large-scale retrieval infrastructure.

Instead, create a small but rich, structured organizational knowledge fixture for the demo company.

Use existing company data and research as grounding.

Add fictional internal information only where necessary.

All fictional internal Thansen information must be explicitly labelled as synthetic demonstration data.

Do not imply that we possess actual confidential Thansen information.

The fixture should contain enough detail for the AI Analyst to infer leadership's current assumptions, priorities, concerns, disagreements and potential blind spots.

A small JSON dataset with stable source identifiers is sufficient.

Preserve source provenance:

  - Verified public fact.
  - User-provided information.
  - Synthetic demonstration data.
  - Inferred interpretation.
  - Simulation assumption.

-----

# **8. Introduce Leadership Belief State**

The World State describes the company's current or simulated operating environment.

Introduce a separate representation:

**Leadership Belief State**

It describes our evidence-based understanding of what leadership currently believes, expects, considers important and has already discussed.

It must not be confused with objective reality.

Suggested lightweight structure:

type LeadershipBeliefState = {

  profileId: string;

  strategicObjectives: string[];

  assumptions: LeadershipAssumption[];

  expectedReactions: ExpectedReaction[];

  knownRisks: string[];

  knownOpportunities: string[];

  openQuestions: string[];

  priorDecisions: LeadershipDecision[];

  disagreements: string[];

  exploredInsights: ExploredInsight[];

};

Suggested assumption structure:

type LeadershipAssumption = {

  id: string;

  statement: string;

  sourceIds: string[];

  status: "explicit" | "inferred" | "unknown";

  confidence: "high" | "medium" | "low" | "unknown";

  strategicRelevance: string;

  owner?: string;

};

These schemas are illustrative. Adapt them to the existing implementation rather than introducing unnecessary duplicate types.

The model should capture:

  - What leadership explicitly expects.
  - What leadership appears to assume.
  - What leadership has already discussed.
  - Which risks have already been acknowledged.
  - Which consequences leadership may underestimate.
  - Which questions remain unresolved.
  - Which strategic assumptions may conflict.

## **Important epistemic rule**

Absence of information is not proof of ignorance.

If the meeting notes do not mention a risk, we cannot conclude that nobody knows about it.

Distinguish between:

  - Explicitly known.
  - Discussed but unresolved.
  - Inferred belief.
  - Potentially overlooked.
  - Unknown.

Do not claim to read people's minds.

Avoid inventing confidence levels, motives or psychological characteristics.

The AI Analyst should use phrases such as:

*"This dependency does not appear to have been addressed in the available leadership records."*

Rather than:

*"Management is unaware of this dependency."*

-----

# **9. The AI Analyst — primary product innovation**

The AI Analyst is the most important new product component.

It operates above the world simulation layer.

It has access to:

  - The primary strategic question.
  - The current World State.
  - The leadership team's strategic decision.
  - Relevant organizational knowledge.
  - Leadership Belief State.
  - Historical decisions and previously explored insights.
  - Candidate future worlds.
  - The causal chains and assumptions underlying those futures.

It should act as a strategic learning facilitator, not a generic summarization chatbot.

Its objective is to maximize the strategic value of the user's limited exploration time.

The existing Strategy Analyst, Pattern Discovery and Scenario Selection components may be combined conceptually into this layer.

Reuse their implementation rather than introducing unnecessary parallel systems.

The AI Analyst should operate both before and after simulation.

-----

# **10. AI Analyst before simulation — proactive exploration**

Before the Director generates candidate futures, the AI Analyst should examine the current decision and Leadership Belief State.

Its goal is to identify the uncertainties, assumptions and interactions that deserve particular exploration.

Examples:

  - Leadership assumes competitors will react slowly.
  - Leadership believes internal resources are sufficient.
  - Leadership has considered direct competition but not indirect supplier effects.
  - Leadership assumes the Finnish expansion will not interfere with the Swedish growth strategy.
  - Leadership has acknowledged a risk but has not examined its second-order consequences.

The Analyst should produce a lightweight exploration brief.

Example:

type ExplorationBrief = {

  priorityQuestions: string[];

  assumptionsToStressTest: string[];

  potentialBlindSpots: string[];

  evidenceRefs: string[];

  suggestedActors: string[];

  openExplorationRequired: boolean;

};

The Game Director receives this brief as guidance on what is worth exploring.

## **Avoid confirmation bias**

The AI Analyst must not dictate predetermined simulation outcomes.

Stakeholder agents must remain responsible for their own plausible reactions.

The Analyst's exploration brief should suggest questions, uncertainties and mechanisms to investigate, not conclusions that agents must produce.

Always preserve some exploratory capacity for unexpected developments outside the Analyst's initial hypotheses.

For example:

  - Several candidates investigate known strategic uncertainties.
  - At least one candidate explores a credible unexpected interaction or dependency without being restricted to a predefined blind spot.

The simulation must remain capable of disproving or failing to support the Analyst's hypothesis.

-----

# **11. AI Analyst after simulation — identify strategic knowledge gaps**

After candidate futures are generated, analyze them collectively.

Identify:

  - Shared mechanisms across different candidate futures.
  - Unexpected stakeholder interactions.
  - Second- and third-order consequences.
  - Hidden resource dependencies.
  - Strategic contradictions.
  - Fragile assumptions.
  - Conditions under which the current strategy fails.
  - Conditions under which the strategy becomes more attractive.
  - Emerging opportunities.
  - Actionable tipping points and signals.

Then compare these findings against Leadership Belief State.

Classify each finding, where appropriate, as:

1.  **Already understood** — leadership has explicitly considered it.
2.  **Underexplored** — leadership knows the issue but has not examined important consequences.
3.  **Potential blind spot** — the issue is not adequately addressed in available records.
4.  **Assumption challenge** — a plausible development contradicts an existing leadership assumption.
5.  **New strategic opportunity** — a meaningful alternative that has not been adequately explored.
6.  **Uncertain** — insufficient information to determine whether the finding is new.

The system should not automatically suppress all known risks.

A known risk can still be highly valuable if the simulation reveals a previously unexplored severity, causal mechanism, threshold, mitigation or interaction.

The distinction between identifying a risk and understanding its consequences is important.

-----

# **12. Strategic Information Value — scenario selection**

Replace scenario selection based primarily on generic plausibility, impact and statistical frequency with leadership-specific strategic information value.

Evaluate candidate findings and futures using the following dimensions.

## **A. Plausibility**

Is the development credible given the available evidence, stakeholder incentives and world constraints?

Implausible developments must not receive high priority merely because they are surprising.

## **B. Strategic impact**

How significantly could this development affect the company's objectives, resources or strategic position?

## **C. Knowledge gap**

Does the candidate reveal something that leadership has not adequately considered?

Does it contradict an existing assumption or reveal an unexplored consequence?

## **D. Decision relevance**

Could understanding this development change a strategic decision, its timing, its scale, its conditions or its safeguards?

This criterion is central.

## **E. Actionability**

Can leadership use the insight to investigate an uncertainty, modify its plan, prepare a contingency or monitor a signal?

## **F. Diversity and marginal learning value**

Does this candidate add understanding beyond the other selected candidates?

Avoid presenting three different narratives that all reveal the same underlying mechanism.

## **G. Evidence quality**

How strongly is the insight grounded in the company data, stakeholder characteristics, world state and explicit assumptions?

Uncertain but important issues may still be presented as research questions rather than established conclusions.

## **Selection method**

For the MVP, use structured LLM reasoning and simple code-based selection rules.

Do not develop a complex mathematical optimization algorithm.

Ordinal assessments such as high, medium and low are sufficient.

Numeric internal scores are allowed if useful, but must not be presented as scientifically validated measures of information value.

Select approximately three candidate futures that collectively provide the most useful understanding for this specific leadership team.

The selected set should normally include:

  - A useful reference or baseline world.
  - An important risk or assumption-challenging world.
  - A discovery world revealing a meaningful new interaction or opportunity.

These categories are flexible. Do not force an optimistic scenario when two distinct risks are more strategically valuable.

The Analyst may override the default mix when justified.

For each selected future, explain why it was selected specifically for this leadership team.

-----

# **13. Strategic Insight output**

Do not limit the AI Analyst's output to selecting three world states.

Each important finding should become a structured Strategic Insight.

Suggested structure:

type StrategicInsight = {

  id: string;

  title: string;

  description: string;

  classification: string;

  causalChain: string[];

  relatedWorldIds: string[];

  challengedAssumptionIds: string[];

  leadershipEvidenceRefs: string[];

  simulationEvidenceRefs: string[];

  strategicImpact: "high" | "medium" | "low";

  plausibility: "high" | "medium" | "low";

  decisionRelevance: string;

  uncertainty: string;

  suggestedResearchQuestion: string;

  potentialResponses: string[];

  signalsToWatch: string[];

};

The user should understand:

  - What was discovered?
  - Why might it matter?
  - Which causal chain produces it?
  - Why is it relevant to this leadership team?
  - What evidence supports it?
  - Which assumptions are involved?
  - What is still uncertain?
  - What should leadership investigate or do next?

The insight must distinguish between observed facts and hypothetical simulated developments.

-----

# **14. Main demonstration example — hidden resource dependency**

Use the existing Thansen Finland market-entry case.

Illustrative synthetic leadership knowledge:

  - Leadership expects Motonet to respond through pricing.
  - Leadership has already discussed low initial brand awareness.
  - Leadership recognizes the challenges of entering a new market.
  - Leadership believes the Finnish launch can be executed alongside the Swedish expansion.
  - The available leadership records have not adequately examined what happens if both markets simultaneously require additional management attention, capital or logistics capacity.

Candidate trajectory:

Finland entry  
→ Strong competitive reaction  
→ Lower-than-expected initial performance  
→ Additional marketing and management resources required  
→ Capital and operational resources diverted from Sweden  
→ Swedish expansion delayed  
→ A domestic or international strategic commitment becomes harder to fulfill.

Strategic insight:

*"The most important vulnerability may not be Finland's competitive environment itself, but the interaction between Finland's resource requirements and the existing Swedish growth strategy."*

The AI Analyst should explain why this future is more informative than simply repeating the already anticipated risk of a price war.

Suggested next strategic question:

*"At what level of capital commitment, management capacity or launch underperformance would the Finnish expansion begin to compromise the Swedish growth strategy?"*

Potential next strategic experiments:

  - Limit the initial Finnish rollout.
  - Ring-fence resources allocated to Sweden.
  - Use an online-first entry.
  - Create stage-gates for additional Finnish investment.
  - Compare different rollout speeds.

This example is illustrative. Do not hard-code the insight as the universal result of the simulation.

If available evidence or simulated developments do not support the dependency, the Analyst should not manufacture it.

-----

# **15. Adaptive learning throughout the session**

Leadership Belief State must evolve during strategic exploration.

When leadership examines a future, responds to an insight, or makes a new strategic decision, the system gains additional evidence about leadership's current understanding.

For the MVP, implement lightweight learning state updates.

Possible user feedback:

  - Already considered.
  - New insight.
  - Challenges our assumption.
  - Needs further investigation.

When the user provides feedback:

  - Record the insight and response.
  - Update the relevant learning history.
  - Adjust future scenario selection.
  - Avoid repeatedly presenting the same insight without additional strategic value.
  - Preserve unresolved questions.
  - Distinguish between examining a finding and accepting it as true.

Do not infer that leadership agrees with or understands a finding merely because a card was opened.

Store organizational learning separately from simulated world state.

World states belong to specific hypothetical branches.

Leadership's session-level learning can carry across branch exploration, while retaining references to the hypothetical circumstances under which an insight was discovered.

Returning to an earlier world must not erase knowledge gained during the exploration session.

However, a simulated event must never become a real-world fact simply because leadership explored it.

-----

# **16. The Analyst should identify the next useful question**

The system should not merely wait for leadership to choose another action.

After analyzing a world, the AI Analyst should identify a strategically useful next question.

For example:

*"The critical uncertainty is no longer whether competitors will react, but whether the company can withstand their reaction without compromising its existing growth commitments."*

Then suggest several meaningful experiments or strategic decisions that investigate this uncertainty.

Examples:

  - Test different capital limits.
  - Test different expansion speeds.
  - Test an alternative channel strategy.
  - Test whether a partnership reduces resource requirements.
  - Continue without intervention.

The Analyst should explain why these experiments are valuable to compare.

Leadership must retain control over which decision to explore.

Do not present the Analyst's recommendations as objectively optimal real-world decisions.

-----

# **17. Preserve recursive exploration and decision comparison**

Retain the existing interactive strategic tree.

From every World State, leadership should be able to:

  - Inspect the current situation.
  - Review the causal history.
  - Explore suggested strategic decisions.
  - Enter a custom strategic decision.
  - Continue without intervention.
  - Generate additional futures.
  - Return to an earlier world.
  - Try a different strategic decision from that same world.
  - Compare the resulting branches.

Distinguish between:

**Decision branches:** actions selected by leadership.

**Outcome branches:** plausible consequences generated by the simulation.

A single World State must support multiple independent strategic decisions.

Example:

World State 1A — Price War

  - Decision A: Increase marketing.
  - Decision B: Reduce prices.
  - Decision C: Differentiate the product offering.

Each decision produces its own alternative futures.

Previous branches must remain intact.

Generate new branches on demand.

When comparing alternative decisions from the same starting world, preserve comparable external assumptions where practical.

Do not claim that these comparisons establish real-world causal effects.

-----

# **18. Preserve detailed natural-language decisions**

The user must not be limited to simplistic predetermined actions.

Support detailed strategic decisions such as:

*"Delay the opening of three Finnish stores by six months, redirect the released capital to digital marketing and e-commerce, and protect the budget allocated to Swedish expansion."*

Use the existing Strategy Analyst and Move schema to translate these decisions into structured actions.

Preserve important details including:

  - Timing.
  - Resources.
  - Budget.
  - Dependencies.
  - Conditions.
  - Geographic scope.
  - Intended objectives.
  - Operational constraints.

Show the interpreted decision to the user when necessary.

If essential parameters are missing, propose explicit editable assumptions.

Do not silently discard meaningful parts of a custom decision merely because they do not fit an existing lever.

Where deterministic modelling is unavailable, represent the consequence qualitatively and label the limitation.

A conversational decision refinement interface would be valuable, but is optional for the MVP.

-----

# **19. Updated user experience priorities**

The UI should communicate that ReCon is a strategic learning product, not merely a business game.

Do not redesign the entire application if a working UI already exists.

Add or adapt a small number of high-value elements.

## **19.1 Leadership context**

Show a compact representation of:

  - Current strategic assumptions.
  - Known risks.
  - Unresolved questions.
  - Relevant historical decisions.

These are derived from the existing organizational knowledge fixture.

Avoid forcing the user to manually enter extensive information.

## **19.2 Strategic Insights panel**

Make this one of the most prominent elements in the product.

It should display:

  - Potential blind spots.
  - Challenged assumptions.
  - Unexpected dependencies.
  - New opportunities.
  - Why each insight matters.
  - Evidence and uncertainty.
  - Suggested next questions.

## **19.3 Future world cards**

Each displayed future should include:

  - A descriptive title.
  - A short explanation of what happened.
  - Important stakeholder reactions.
  - Relevant business consequences.
  - Key assumptions.
  - Qualitative plausibility.
  - A clear explanation of why this future is worth exploring.

Include a section such as:

**Why this matters to your leadership team**

This section should connect the scenario to existing leadership knowledge.

## **19.4 World inspection**

Allow the user to inspect the causal chain that produced a future.

Distinguish between:

  - Facts.
  - Agent-proposed reactions.
  - Model-calculated consequences.
  - Assumptions.
  - Analyst interpretations.

## **19.5 Next strategic question**

After presenting an important insight, offer a useful next research question and suggested strategic experiments.

## **19.6 Remove misleading numerical UI**

Remove or hide:

  - Path probability.
  - Synthetic simulation percentages.
  - Unsupported confidence percentages.
  - Monte Carlo charts not generated by the actual active simulation method.

Do not replace them with other arbitrary precise numbers.

Use qualitative assessments and meaningful explanations.

-----

# **20. Core demonstration — prove adaptive strategic learning**

The most important demo objective is to demonstrate that ReCon adapts strategic exploration to the specific leadership team's understanding.

Create two synthetic leadership profiles for the same company.

## **Leadership Profile A**

Leadership understands:

  - Competitive pressure.
  - Potential price retaliation.
  - Initial brand-awareness challenges.

Leadership has underexplored:

  - Internal resource conflicts.
  - Simultaneous international expansion.
  - Management capacity.
  - Cross-market operational dependencies.

## **Leadership Profile B**

Leadership understands:

  - Internal resource constraints.
  - Financing risks.
  - Operational dependencies between markets.

Leadership has underexplored:

  - Competitor retaliation.
  - Customer switching behaviour.
  - Pricing pressure.
  - Potential competitive escalation.

Run the demonstration with:

  - The same company.
  - The same market.
  - The same starting World State.
  - The same strategic decision.

For the controlled comparison, use the same set of candidate futures for both profiles.

Only the Leadership Belief State should differ.

The AI Analyst should select or prioritize different futures and explain the difference.

Illustrative result:

Profile A receives futures emphasizing cross-market resource conflicts and hidden organizational dependencies.

Profile B receives futures emphasizing competitive escalation and customer responses.

The selection must result from the profiles and candidate evidence, not hard-coded rules such as if profile A then show scenario X.

This controlled comparison isolates the contribution of the Strategic Learning layer.

A separate demonstration may show the Analyst proactively steering new simulations towards different uncertainties.

The core demo message:

**Same company. Same world. Same strategic decision. Different learning needs. Different strategically valuable futures.**

-----

# **21. Demonstrate more than personalization**

The system should not merely produce different narratives for different users.

It must explain why the selected futures are strategically more valuable for each leadership profile.

Compare the adaptive selection against a simple generic baseline selection.

The baseline could prioritize:

  - Plausibility.
  - Business impact.
  - General scenario diversity.

The adaptive selection additionally considers:

  - Existing leadership knowledge.
  - Unchallenged assumptions.
  - Unresolved strategic questions.
  - Decision-changing potential.
  - Marginal learning value.

Where practical, show the comparison in the demo.

A small reproducible fixture and structured explanations are sufficient.

Do not claim that this proves superior real-world decision-making without actual user testing.

The intended demonstration establishes that the mechanism can adapt scenario selection to different documented learning needs.

-----

# **22. Final strategic output**

The final output should support decision readiness.

Rather than presenting a single supposedly optimal strategic path, summarize:

  - The most important strategic insights.
  - Assumptions challenged during the session.
  - Previously overlooked risks and opportunities.
  - Strategic alternatives explored.
  - Critical uncertainties that remain unresolved.
  - Conditions under which different strategies succeed or fail.
  - Preventive actions.
  - Contingency plans.
  - Decision points.
  - Observable real-world signals.
  - Suggested next investigations.

Where supported, generate a conditional strategic plan:

*"Proceed with strategy A while conditions X and Y hold. If signal Z emerges, reconsider the rollout and switch to strategy B."*

The system should help leadership understand what it needs to know before making a sufficiently informed decision.

It should not claim to guarantee a correct decision.

-----

# **23. Performance and reliability requirements**

The product must work on the team's available hardware and API budget.

Prioritize:

  - A small number of LLM calls.
  - Reuse of existing agent outputs.
  - Parallel execution where logically appropriate.
  - A limited number of reaction waves.
  - Concise structured LLM responses.
  - Compact company and leadership context.
  - Existing schema validation.
  - Caching candidate futures for repeated profile comparisons.
  - Generating new branches only on demand.

As a practical starting budget, target approximately 8–12 LLM calls per strategic decision, including analysis, while adapting to the existing architecture and available resources.

Do not treat this as a rigid requirement if fewer calls work better.

Possible simplified pipeline:

1.  AI Analyst generates the exploration brief.
2.  Relevant stakeholder agents generate reactions in parallel.
3.  Director coordinates reactions and creates candidate trajectories.
4.  Existing state model validates and applies consequences.
5.  AI Analyst generates insights, selects futures and proposes next questions in one structured call.

Combine calls where doing so does not destroy independent stakeholder reasoning or simulation coherence.

Do not repeatedly regenerate all world data for every interaction.

Maintain the existing mock mode and browser fallback.

Create a reproducible prepared demo fixture or replay mode if live inference is unreliable.

Clearly label mock, replay and live modes.

The offline demo should demonstrate the same conceptual product flow without requiring API access.

-----

# **24. Implementation priorities — remaining hackathon time**

Prioritize in the following order, within the repository's existing coordination and build requirements.

## **Priority 1 — functioning end-to-end product**

  - Complete the essential round pipeline and API wiring.
  - Ensure the user can make a strategic decision.
  - Generate plausible candidate futures.
  - Preserve world-state consistency.
  - Ensure the frontend can display the results.
  - Keep the existing mock mode working.

## **Priority 2 — core differentiation**

  - Add the organizational knowledge fixture.
  - Add Leadership Belief State.
  - Implement the AI Analyst's structured input and output.
  - Implement leadership-specific knowledge gap analysis.
  - Implement adaptive scenario selection.
  - Explain why each selected future matters to the specific leadership team.
  - Implement the two-profile controlled demonstration.

## **Priority 3 — adaptive exploration**

  - Add pre-simulation exploration briefs.
  - Add suggested next strategic questions.
  - Add lightweight learning feedback.
  - Preserve branching and alternative decision comparison.

## **Priority 4 — presentation**

  - Make strategic insights prominent.
  - Improve clarity and usability.
  - Prepare a reliable demo sequence.
  - Improve visual design without unnecessary rewriting.
  - Prepare a final strategic learning summary.

## **Deprioritize**

  - Large-scale simulation.
  - Monte Carlo calculations.
  - Advanced probability models.
  - Comprehensive industry coverage.
  - Complex agent-generation frameworks.
  - Enterprise data integrations.
  - Sophisticated psychological modelling.
  - Extensive new game mechanics.
  - Nonessential animations.
  - Full UI redesigns.

If implementation time becomes limited, preserve a working demonstration of the primary innovation rather than pursuing feature completeness.

-----

# **25. Acceptance criteria**

The MVP is successful if it demonstrates the following:

1.  A user can inspect a company's initial world state.
2.  Existing company and market data inform the simulation.
3.  Relevant stakeholder agents produce plausible independent reactions.
4.  The Director constructs coherent candidate futures.
5.  The simulation operates without requiring Monte Carlo sampling.
6.  The AI Analyst receives documented leadership knowledge.
7.  The Analyst identifies a meaningful potential knowledge gap or assumption challenge.
8.  Approximately three valuable futures are selected with leadership-specific explanations.
9.  Two leadership profiles can receive different scenario selections from the same candidate pool.
10. The user can understand the causal reasoning behind a selected future.
11. The user can explore another decision from the same starting world.
12. Previous branches remain intact.
13. The Analyst suggests a useful next strategic question.
14. Feedback can influence subsequent exploration, even through a lightweight implementation.
15. Facts, synthetic data, assumptions and simulated developments are clearly distinguished.
16. The product works in a reliable mock or replay mode.
17. The core workflow is demonstrable within a short presentation.

Add focused tests where practical:

  - Identical candidates with different leadership profiles produce appropriately different priorities in a designed fixture.
  - Known insights are not repeatedly prioritized without additional value.
  - Missing documentation does not automatically imply ignorance.
  - Implausible developments are not selected merely for novelty.
  - A generated branch cannot mutate another branch.
  - Unsupported numerical probabilities are not displayed.
  - The simplified round pipeline does not depend on Monte Carlo sampling.

Run existing build and test commands before declaring completion.

Document any missing functionality, assumptions and shortcuts in PROGRESS.md and DECISIONS.md.

-----

# **26. Final product positioning**

Our intended differentiation is not simply agent-based simulation.

It is the integration of world simulation with an evolving understanding of leadership's strategic learning needs.

Traditional strategic simulators primarily ask:

*"What could happen?"*

ReCon additionally asks:

*"What could happen that you have not adequately considered, and that could change what you do?"*

The simulation engine generates plausible possibilities.

The AI Analyst turns those possibilities into targeted strategic learning.

Do not make unsupported claims of market uniqueness.

Our hackathon contribution is a practical demonstration of this integrated learning mechanism.

The central message:

**ReCon models not only the world, but also leadership's understanding of it.**

**Don't simulate more futures. Explore the futures that teach you the most.**

Begin by inspecting the current implementation and identifying the smallest reliable set of changes needed to demonstrate this product direction. Preserve working code, respect repository coordination, and prioritize the adaptive strategic learning mechanism throughout the remaining development process.

  