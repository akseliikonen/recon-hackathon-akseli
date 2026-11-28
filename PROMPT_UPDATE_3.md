# **PROMPT_UPDATE_3.md — Radical Product Simplification**

## **1. Context and objective**

The first functional ReCon prototype has now been built, and the team has reviewed its user experience.

The implementation contains many valuable features. However, the current product is significantly more complex, information-heavy and technically oriented than our intended vision.

The amount of information makes it difficult even for the founding team to understand the overall product experience, evaluate the strategic learning mechanism and identify the most important improvements.

We therefore want to take a deliberate step back.

**The objective of this iteration is radical simplification, not feature expansion.**

Create a minimal, intuitive and coherent version of ReCon that allows the team to understand, test and refine the core product concept.

This iteration is not about producing the final polished commercial product.

It is about making the central idea visible and understandable.

Read the existing implementation, AGENTS.md, PROMPT.md, PROMPT_UPDATE.md, PROMPT_UPDATE_2.md and PROGRESS.md before proceeding.

This document overrides earlier conflicting user experience and presentation requirements. Existing repository coordination and security rules remain in force.

-----

## **2. Preserve the existing technical foundation**

Do not rebuild the application from scratch.

Preserve existing working functionality, including:

  - Company and market data.
  - Organizational knowledge.
  - Leadership Belief State.
  - Independent stakeholder agents.
  - Game Director.
  - Lightweight simulation engine.
  - World State management.
  - Strategic Learning layer.
  - Adaptive scenario selection.
  - Leadership profile comparison.
  - User feedback.
  - Recursive branching.
  - Custom strategic decisions.
  - Existing tests.

The current deterministic mock implementation is intentional.

We currently want to avoid unnecessary API calls and credit consumption. Do not prioritize implementing live LLM functionality in this iteration.

Retain the existing browser-based mock mode.

The primary changes should concern the user interface, information hierarchy, navigation and presentation of simulation results.

Where possible, hide unnecessary complexity rather than permanently deleting working capabilities.

Preserve a recoverable version of the current implementation through Git.

-----

## **3. Product vision**

ReCon is not primarily a financial dashboard, market research platform or business war game.

It is an **Adaptive Strategic Learning Engine**.

Its purpose is to help leadership teams discover:

  - What they have not adequately considered.
  - Which assumptions may be fragile.
  - Which interactions could materially affect their strategy.
  - Which future developments are worth exploring.
  - What they should investigate next.

The core product philosophy is:

**Don't simulate more futures. Explore the futures that teach you the most.**

The user experience should feel like exploring an interactive strategic map with an intelligent guide.

It should not feel like reading a long consulting report or operating a technical simulation console.

-----

## **4. The entire product in one simple loop**

The core experience should be understandable without instructions:

1.  Define the strategic question.
2.  Understand the current situation.
3.  Make a strategic decision.
4.  Explore approximately three alternative futures.
5.  Understand what can be learned from those futures.
6.  Select a future or return to an earlier world.
7.  Make another strategic decision.
8.  Continue exploring or compare alternatives.

Conceptually:

World State → Decision → Alternative World States → New Decision

The AI Analyst accompanies the user throughout this process.

Every visible feature should support this loop.

If an element does not support the core loop, hide it in an advanced or expandable view.

-----

## **5. Reduce the application to three primary views**

The default simplified experience should consist primarily of:

1.  **Strategic Setup**
2.  **World State**
3.  **Strategic Exploration**

These are conceptual views. Reuse existing screens and components where practical.

Decision-making, scenario results and subsequent exploration should feel like parts of one continuous experience rather than separate disconnected application modules.

Detailed reporting and comparison can remain accessible when required.

Avoid introducing unnecessary navigation layers.

-----

## **6. Strategic Setup — simplify radically**

The current setup screen exposes too many technical configuration details.

The user should primarily see:

  - The selected company.
  - The available organizational knowledge.
  - The target market, where relevant.
  - The main strategic question.
  - One clear button to begin exploration.

Example:

**Thansen**

Organizational knowledge available:

  - Leadership meeting records.
  - Decision history.
  - Strategic assumptions.
  - Company and market intelligence.

**Strategic question**

How should Thansen expand into the Finnish market?

**Begin strategic exploration**

The interface should immediately communicate that ReCon already has accumulated knowledge of the organization.

We are assuming the organization has an existing organizational intelligence infrastructure.

Do not make users manually reconstruct information that the system already possesses.

### **Hide by default**

  - Random seed.
  - Data pack versions.
  - Detailed data confidence statistics.
  - Technical industry pack selection.
  - JSON schemas.
  - Disabled upload functionality.
  - Technical model configuration.

Keep relevant data provenance available through an expandable details section.

The default demo should open with Thansen and the compatible Finland auto-retail industry pack selected.

Prevent incompatible company and industry combinations or clearly warn the user about them.

-----

## **7. World State — concise but inspectable**

The current briefing screen resembles a comprehensive market research report.

This is unnecessary as the default presentation.

Every World State should instead provide a concise strategic overview.

Display three main elements:

### **External environment**

A short description of the most relevant market conditions, competitors, customer behaviour and uncertainties.

### **Internal environment**

A short description of the company's position, resources, constraints and strategic commitments.

### **Leadership understanding**

A concise representation of:

  - Existing assumptions.
  - Previously considered risks.
  - Relevant historical decisions.
  - Important unresolved questions.

Leadership context is a central product feature, not supplementary technical information.

Detailed company records, competitor tables, financial information, stakeholder capabilities, market statistics and regulatory information should remain accessible through expandable sections.

Do not force the user to read them.

**A World State should be explorable, not mandatory reading.**

Apply this principle to both the initial World State and every subsequent simulated World State.

For subsequent worlds, emphasize what has changed compared with the parent world.

Distinguish the hypothetical state of the company from the leadership team's actual documented knowledge.

-----

## **8. Strategic decisions — retain depth, simplify interaction**

The existing entry decision categories are useful.

Do not remove the ability to make detailed strategic decisions.

For the initial market-entry decision, retain relevant choices such as:

  - Entry mode.
  - Footprint and locations.
  - Pricing and positioning.
  - Sales channels.
  - Budget and rollout pace.

However, make the process easier to understand.

Provide, where practical, three ways to define the initial decision:

1.  Describe the intended strategy in natural language.
2.  Construct the strategy through structured choices.
3.  Use a prepared strategic plan from the organizational knowledge fixture.

The third option is particularly appropriate for the demo because ReCon is intended to operate with existing organizational knowledge.

If implementing all three options would require substantial additional development, prioritize a prepared strategic plan and the existing structured decision flow.

Technical parameters and model details should be expandable rather than permanently visible.

For subsequent decisions, prioritize:

  - A small number of meaningful suggested actions.
  - A natural-language custom decision field.
  - The option to continue without intervention.

Avoid displaying multiple overlapping sets of suggested actions.

The AI Analyst's suggested experiments and the generic suggested moves should be presented together coherently.

The user should be able to understand what a suggested decision actually means and modify it if necessary.

**Simplify the process of making complex decisions, not the decisions themselves.**

-----

## **9. Eliminate unnecessary intermediate screens**

The current application sometimes asks the user to commit a decision and then separately asks them to explore that same decision.

Reduce unnecessary clicks.

After the user has reviewed and confirmed a strategic decision, begin the simulation directly.

Do not display a largely empty intermediate screen containing only an additional confirmation button.

During simulation, provide a simple progress indication:

  - Stakeholders are responding.
  - Alternative futures are being constructed.
  - The Analyst is identifying strategically useful outcomes.

Avoid exposing technical implementation details.

The user should understand what is happening without needing to understand the underlying software architecture.

-----

## **10. The interactive strategy tree — the main product interface**

This is the most important user experience change.

The strategy tree should become the central navigation and exploration interface.

It should not be a small secondary list in a sidebar.

The user should visually understand:

  - Where they started.
  - Which decisions they have made.
  - What alternative futures resulted.
  - Which World State they are currently inspecting.
  - Which other branches remain available.
  - Where they can explore a different decision.

Clearly distinguish two node types:

### **World State nodes**

Represent the current or hypothetical business environment at a specific point in time.

### **Decision nodes**

Represent strategic actions chosen by leadership.

A simple structure:

World State 0  
→ Decision A  
→ Future A1, Future A2, Future A3

From Future A1:

→ Decision B  
→ Future B1, Future B2, Future B3

Also from Future A1:

→ Decision C  
→ Future C1, Future C2, Future C3

All previously generated branches remain accessible.

The user should be able to return to any earlier World State and try another decision without overwriting previous exploration.

Keep this tree visually simple.

Do not attempt to build an excessively sophisticated graph editor during the hackathon.

Reuse existing tree data and navigation logic.

A clean, clickable tree with readable labels is sufficient.

If not all outcome worlds are materialized as full tree nodes yet, represent them as available outcome branches and materialize them when selected.

Do not break the existing branching model.

-----

## **11. Alternative futures — make them immediately visible**

The current application displays a lengthy Strategic Insights report before showing the alternative futures.

This reverses the intended experience.

The approximately three selected future worlds should be immediately visible after a simulation completes.

Present them as part of the strategy tree or directly alongside it.

Each future should initially display only:

  - A meaningful title.
  - A one- or two-sentence summary.
  - The most important strategic consequence.
  - Why the future is worth exploring.
  - A qualitative plausibility label.

For example:

**Price war**

Competitors respond aggressively to the Finnish entry, putting pressure on margins.

**Swedish slowdown**

The Finnish expansion requires additional resources, potentially compromising the existing Swedish growth strategy.

**Controlled market entry**

The pilot develops without significant competitive escalation, allowing gradual expansion.

These examples are illustrative. Do not hard-code them as simulation results.

Titles should be generated from the actual candidate world's dominant consequences.

For mock mode, simple deterministic naming rules based on existing reactions and themes are sufficient.

Avoid current titles that merely concatenate stakeholder names and actions.

A world title should describe the strategic situation, not list everything that happened.

Detailed stakeholder actions, causal history, financial consequences and assumptions should be accessible when the user inspects a world.

-----

## **12. AI Analyst — the intelligent exploration guide**

The current Strategic Insights section is too long and disconnected from the actual exploration experience.

Integrate the Analyst directly into the strategy tree and selected World States.

The Analyst should guide the user through the strategic possibilities.

Its role is to answer:

  - Why should this leadership team explore this future?
  - What does it reveal?
  - Which existing assumption does it challenge?
  - What could leadership learn from it?
  - What should leadership investigate next?

Display one primary strategic insight prominently at a time.

Additional insights should be available through an expandable section.

An effective primary insight might look like:

**Your biggest risk may not be in Finland.**

Your leadership team has already considered competitor retaliation. However, the available leadership records suggest that the interaction between Finnish and Swedish expansion has not been adequately examined.

**Recommended next question**

How can we enter Finland without compromising the Swedish growth strategy?

This example represents the intended presentation style, not a mandatory output.

Use actual simulation results and leadership context.

Do not present every classification, scoring dimension, evidence reference and research question simultaneously.

Keep the main insight understandable within a few seconds.

Detailed reasoning and supporting organizational evidence should remain inspectable.

-----

## **13. Improve the diversity of displayed futures**

During our review, several selected future worlds challenged essentially the same leadership assumption.

This reduces the strategic learning value of the selected set.

The purpose of displaying approximately three alternative worlds is not to present three different narratives that teach the same lesson.

Where the candidate pool supports it, prioritize worlds that collectively reveal different strategically meaningful mechanisms.

For example:

  - A reference development.
  - A competitive vulnerability.
  - An organizational dependency.

Do not force these exact categories if the generated worlds do not support them.

Make small improvements to the existing deterministic selection logic if required.

Consider the marginal learning value of each additional selected world.

If two worlds reveal almost identical knowledge gaps, prefer a credible alternative that adds a different strategic insight.

Do not replace a genuinely important risk merely to manufacture diversity.

Preserve honest uncertainty and plausibility assessments.

This is a targeted refinement of the existing selection mechanism, not a request to build a new optimization algorithm.

-----

## **14. Inspecting a future World State**

When the user selects a future, the interface should clearly transition from exploring possible outcomes to inspecting a particular hypothetical situation.

Show:

### **What happened?**

A concise strategic summary.

### **How did we get here?**

A short causal chain, preferably visualized as a sequence of connected events.

### **What changed?**

The most relevant financial, operational and strategic consequences compared with the previous World State.

### **What should we learn?**

The Analyst's explanation of why this development matters to the particular leadership team.

### **What would you do now?**

A small number of meaningful strategic actions and the ability to describe a custom decision.

Example:

Competitive retaliation  
→ Additional marketing requirements  
→ Increased pressure on shared resources  
→ Potential delay to existing expansion commitments

Use actual generated events and validated consequences.

Do not imply unsupported causal relationships.

Keep detailed financial tables and complete event logs available on demand.

Where available, include longer-term model projections to complement immediate quarterly results.

Clearly distinguish a projected future consequence from a consequence that has already occurred within the selected hypothetical world.

-----

## **15. Subsequent decision-making**

The current decision board contains multiple suggested moves, multiple research experiments, detailed leadership information and financial data simultaneously.

Reduce this complexity.

When the user is inspecting a World State, the primary decision interface should contain:

1.  The most important strategic question identified by the Analyst.
2.  Approximately three meaningful strategic actions.
3.  A custom decision input.
4.  An option to continue without intervention.

Each suggested action should have a short explanation of its purpose.

For example:

**Limit the Finnish rollout**

Reduce immediate resource commitments and test whether the existing Swedish expansion can be protected.

The user should understand why exploring a decision may be valuable, rather than simply receiving a list of generic business actions.

Do not confuse suggested strategic experiments with real-world recommendations.

The leadership team remains in control.

-----

## **16. Leadership profile comparison**

Retain the existing controlled comparison between leadership profiles A and B.

It is one of the most important demonstrations of our intended differentiation.

However, simplify its presentation.

The profile switch should be clearly visible without dominating the ordinary user experience.

Use the same candidate pool when comparing profiles.

Show that different leadership knowledge produces different scenario priorities and explanations.

The user should be able to see the selected futures change directly in the strategy tree or future cards.

Provide a concise explanation:

**Why did the selection change?**

Profile A has already explored competitive risks but has underexplored internal resource dependencies.

Profile B has considered internal dependencies but has less thoroughly examined competitor escalation.

The comparison should visually demonstrate the core message:

**Same company. Same decision. Same possible futures. Different learning needs.**

Leadership profiles are synthetic demo fixtures. Preserve that disclosure.

Do not imply that real organizations use predefined A/B profiles.

-----

## **17. Learning feedback**

Retain the existing feedback mechanism.

However, do not display four feedback buttons repeatedly beneath every piece of information.

Make feedback available in a compact form within the selected strategic insight.

For example:

Was this insight useful?

  - Already considered.
  - New insight.
  - Needs further investigation.

Preserve the existing more detailed feedback classifications internally.

Record feedback without disrupting the exploration flow.

Leadership knowledge must remain separate from the hypothetical business environment.

Returning to an earlier World State must not erase learning accumulated during the session.

Do not treat opening or viewing an insight as proof that leadership has accepted or understood it.

-----

## **18. Information hierarchy**

Apply progressive disclosure throughout the application.

### **Primary information — always visible**

  - Strategic question.
  - Current World State.
  - Relevant strategic decision.
  - Strategy tree.
  - Approximately three relevant futures when available.
  - Primary strategic insight.
  - Next useful action.

### **Secondary information — expandable**

  - Additional strategic insights.
  - Leadership assumptions.
  - Causal chains.
  - Stakeholder reactions.
  - Financial consequences.
  - Supporting evidence.
  - Assumptions and uncertainty.

### **Advanced information — hidden by default**

  - Full market intelligence.
  - Detailed model parameters.
  - Raw agent outputs.
  - Technical simulation trace.
  - Data pack information.
  - Detailed KPI tables.
  - Complete event history.
  - Technical configuration.

The interface should never require a user to scroll through a long report before accessing the main interaction.

Avoid large amounts of empty space caused by narrow sidebars and excessively tall panels.

Use the available screen width effectively.

-----

## **19. Visual direction**

Retain the existing dark visual identity and orange accent colour.

However, reduce the technical dashboard appearance.

Prioritize:

  - Readable typography.
  - Larger and clearer primary headings.
  - Meaningful visual hierarchy.
  - Adequate spacing.
  - Fewer permanent borders and panels.
  - Clear primary actions.
  - Understandable world names.
  - A visually coherent strategy tree.
  - Concise strategic explanations.

Reduce:

  - Tiny technical labels.
  - Decorative grid lines.
  - Excessive monospace typography.
  - Repeated metadata.
  - Dense tables.
  - Long uninterrupted text blocks.
  - Multiple equally prominent competing panels.

The product should feel appropriate for a leadership team rather than a software engineer.

Do not spend this iteration on elaborate animations or decorative visual effects.

Clarity is more important than visual sophistication.

-----

## **20. Preserve honesty and technical transparency**

The simplified interface must not hide important uncertainty or misrepresent the product.

Preserve clear disclosure that:

  - Leadership records in the Thansen demonstration are synthetic.
  - The browser demonstration uses the existing mock simulation and Analyst implementation.
  - Simulated developments are hypothetical.
  - Qualitative plausibility is not a calibrated forecast.
  - Financial projections depend on model assumptions.

These disclosures should be concise and visible without overwhelming the main experience.

Do not generate unsupported probabilities.

Do not claim that the current mock implementation possesses open-ended LLM reasoning capabilities that have not been implemented.

-----

## **21. Scope restrictions**

Do not add major new backend functionality in this iteration.

Do not introduce:

  - Monte Carlo simulations.
  - New complex agent architectures.
  - Live LLM integrations.
  - Enterprise data ingestion.
  - Additional industries or countries.
  - New financial modelling systems.
  - Complex scoring algorithms.
  - Extensive new reporting features.
  - Elaborate graph editing functionality.

We already have sufficient underlying functionality to evaluate the central product concept.

The purpose of this iteration is to make that functionality accessible and understandable.

Where implementation choices are ambiguous, choose the simplest option that preserves the core strategic exploration loop.

-----

## **22. Implementation order**

Work in this order:

1.  Inspect the existing application and identify reusable components.
2.  Simplify Strategic Setup.
3.  Simplify the World State overview.
4.  Streamline initial and subsequent decision-making.
5.  Make the strategy tree central to navigation.
6.  Present the selected future worlds immediately.
7.  Integrate the AI Analyst into the exploration experience.
8.  Simplify leadership profile comparison and feedback.
9.  Move detailed information into expandable sections.
10. Test the entire exploration loop.
11. Build and publish an updated preview through the existing deployment process, if authorized.

Use focused changes and preserve existing working functionality.

Coordinate file ownership with other coding agents.

Do not perform destructive changes or modify shared branches without following repository rules.

-----

## **23. Acceptance criteria**

The simplified version is successful if:

  - A new user understands the purpose of ReCon immediately.
  - The main strategic question is clearly visible.
  - The user can understand the initial World State without reading a long report.
  - The user can make a meaningful strategic decision.
  - The resulting future worlds are immediately visible.
  - The strategy tree makes the relationship between decisions and futures understandable.
  - The Analyst explains why particular futures are relevant to the specific leadership team.
  - The user can inspect a world and understand its causal history.
  - The user can make another decision from that world.
  - The user can return to an earlier world and explore a different decision.
  - The profile comparison demonstrates adaptive strategic learning.
  - Detailed data remains accessible without dominating the experience.
  - The product works reliably in the existing offline mock mode.
  - Existing tests and the production build continue to pass.

The team should be able to understand and evaluate the full core product experience within a few minutes.

Document known shortcuts, remaining limitations and the files changed.

-----

## **24. Final instruction**

Do not interpret this task as a request to make the existing dashboard slightly cleaner.

We want a meaningful change in the product experience.

The existing application exposes too much of its underlying machinery.

The simplified application should expose the strategic thinking process itself.

**Make the world explorable. Make decisions intuitive. Make learning visible.**

The purpose of ReCon is not to impress leadership with the amount of information it can generate.

The purpose is to help leadership understand what matters.

Build the simplest coherent version of that experience using the functionality we already have.

  