# Atenos research · can we commit to local service in Finland?

ReCon explored whether a foreign industrial supplier should serve Finnish customers from abroad, appoint a Finnish partner or reserve backup capacity before launch. The buyer, competitor, partner and home operations team each have something different at stake. After seeing a reaction, leadership can change its promise, price or commitment and compare the consequences. Industrial service is a proposed demonstrator. The broader shortlist includes packaged food and municipal SaaS. [Team concept and alternatives](../atenos.md) · [Sponsor brief](../briefs/atenos.md) · [Technical report](finland-entry-simulation.pdf)

## What runs today

From the repository root, run the following with Python 3.9 or later. The experiment uses the standard library and requires no account, API key or live web access. The second command prints all 48 strategy–world outcomes. [Experiment source](../../experiments/finland_simulation_experiment.py)

```sh
python3 experiments/finland_simulation_experiment.py
python3 experiments/finland_simulation_experiment.py --details
```

**Historical scoring replay.** Liperi’s published pump-service comparison allocated 85 points to price and five points to each of three response times. Using the two bids reproduces scores of 77.59231 and 85.66468. The published totals were 77.59231 and 85.66467. Both bidders entered the framework. Individual assignments have their own selection process, so a ranking alone cannot establish sales volume. [Bid comparison, pp. 4–6](https://tarjouspalvelu.fi/Julkiset/AvaaViesTied/30041e6e-4ed1-4de9-b231-2dcec9af5bd2?naytaSelaimessa=False) · [Award and assignment rules](https://hankintakalenteri.fi/Hankintapaatos/Hankintapaatos/192035)

**Synthetic private service pilot.** Twelve worlds combine the timing of a partner capacity warning, a rival quote and four or twelve jobs. The entry goal requires an award, delivery of the promised service and nonnegative contribution. The experiment counts deliberately chosen cases. It assigns no likelihood to them. All prices, partner behavior and business costs in this pilot are invented and independent of the Liperi procurement.

| Leadership policy | Awards | Service misses | Worlds meeting goal | Worst contribution |
| --- | ---: | ---: | ---: | ---: |
| Rely on a single partner | 6 | 4 | 2 / 12 | −€3,000 |
| Reserve backup early | 6 | 0 | 6 / 12 | −€3,000 |
| Reserve when warned | 6 | 2 | 3 / 12 | −€4,000 |
| Lower the quote and reserve early | 12 | 0 | 6 / 12 | −€800 |

At €2,050 per job, €1,500 per job in cost and €3,000 to reserve a crew, the supplier needs **six jobs** to break even or better. With five jobs it loses €250. A leadership team could ask for a minimum-volume commitment before signing with the partner. In a separate scripted test, only a public launch announced before bidding caused a rival with spare capacity to change its price. Private reservations and announcements that arrived after the bid had no effect. Running the arithmetic checks these mechanics. Actual partner terms, competitor reactions and demand require independent evidence.

## Proposed implementation

| Participant or component | What it knows and does |
| --- | --- |
| Leadership | Chooses the initial move, sees events delivered to the company and can revise the strategy at a saved decision point. |
| Competitor | Sees its backlog, costs and public events. Can keep its offer, change price or coverage, or abstain. A second rival makes sense when it has a different constraint or channel. |
| Finnish service partner | Knows its own roster and the terms offered to it. Can quote a retainer, reserve hours, limit coverage or decline. The environment books a shift only after acceptance. |
| Company operations | Sees aggregate skills, shifts, travel capacity and existing promises. Proposes an allocation or explains which home obligation would be put at risk. |
| Buyer | Executes verified procurement gates and scoring rules. For a private buyer, model plausible negotiation choices within an explicit mandate. Keep unsupported preferences editable. |
| Scenario designer | Proposes bounded changes to uncertain inputs, recording a rationale, timing and who could observe each change. Apply the same external shock to all compared strategies. |
| Simulation engine | Owns the clock, balances, commitments, eligibility, event delivery and outcomes. Validates action proposals and preserves rejected or unresolved actions in the trace. |

For a first build, use a Python service and SQLite. Freeze the state at each round, filter observations by actor and date, collect schema-validated choices, then commit accepted changes in one transaction. Store the evidence or assumption behind each choice and an idempotency key for each actor turn. Replay recorded actions exactly. To explore a new leadership decision, fork the checkpoint, preserve earlier history and rerun the affected actors. The competitor and partner are the first candidates for live LLM calls. The attached experiment implements scripted policies. Model validity, latency and cost still need measurement. [Concordia research](https://deepmind.google/research/publications/64717/) · [Structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs) · [LangGraph checkpointing](https://docs.langchain.com/oss/python/langgraph/use-time-travel)

## Evidence for a Finnish environment

| Decision input | Public source and what it establishes | What the entrant or partner must supply |
| --- | --- | --- |
| Buyer, access and eligibility | Read invitations, amendments and awards by procedure and lot. KRS-Vesi asked for service coverage and response time. Ulvila invited four existing contract suppliers. [KRS-Vesi invitation](https://kristinestad.tweb.fi/ktwebscr/fileshow?docid=142858&doctype=3&version=1) · [Ulvila decision §18](https://paatos.ulvila.fi/kokous/2026395.PDF) · [Hilma read API](https://hns-hilma-prod-apim.developer.azure-api.net/) · [TED published-notice API](https://docs.ted.europa.eu/api/latest/search.html) | Relevant references, technical evidence, channel access and ability to meet terms. |
| Competitors and partners | Prior awards show participation. The official business IDs for Liperi’s two suppliers resolve in PRH as 2263460-2 and 0460197-0. [PRH business register API](https://avoindata.prh.fi/en/info/swagger-ui) | Actual service depots, spare capacity, price limits and willingness to offer terms. |
| Customer footprint and volume | Utility records identify potential customers. Award records establish contracts subject to their own allocation rules. [Syke environmental data](https://www.syke.fi/en/environmental-data/open-web-services/environmental-data-apis) | Pipeline, historic job volumes, signed minimum orders, variation by buyer or region. |
| Staffing, language and travel | Regional labour statistics and road observations can bound a scenario. A service promise also depends on dispatch, queues and the skills available on shift. [Statistics Finland](https://stat.fi/en/services/statistical-data-services/open-data-and-interfaces/interface-use-of-databases) · [Job Market Finland](https://tyomarkkinatori.fi/en/employment-and-statistics/statistics-and-reports/availability-of-labour-and-labour-market-mismatch) · [Digitraffic](https://www.digitraffic.fi/en/road-traffic/) | Team-level coverage and preferences, loaded costs, travel records, workload and commitments to current customers. |
| Regulation, language and sector practice | Store the source clause, jurisdiction, product scope, publication and effective dates. For packaged food, use the authority’s language guidance and the retailer’s own supplier process. [Finlex](https://www.finlex.fi/en/open-data/download-materials) · [Food Authority](https://www.ruokavirasto.fi/en/foodstuffs/food-sector/food-information/labelling/faqs/) · [S Group suppliers](https://s-ryhma.fi/en/businesses/for-suppliers) · [GS1 product information](https://gs1.fi/en/gs1-synkka) | Current product, packaging, localization or repackaging lead time, distribution terms and buyer commitment. |

## Evaluation and demo

1. Reproduce an observed buyer decision and its eligibility gates. Keep the later award out of the information available to actors before bidding. For KRS-Vesi, the lowest two main 2025 offers were €123 apart and cheaper alternative models missed technical requirements. [Board decision §85](https://kristiinankaupunki.tweb.fi/ktwebscr/fileshow?docid=145067&doctype=3)
2. Give a fixed policy and an LLM the same dated inputs. Ask an industry reviewer to assess feasible choices, omissions and whether any reaction changes the decision. Track invalid actions, evidence errors and sensitivity to role wording.
3. Change one uncertain input until the plan fails, then repeat across policy alternatives. Include ordinary and favorable cases. Show the break point, the most useful real signal and the response available at that time. [RAND’s robust decision-making method](https://www.rand.org/pubs/tools/TL320/tool/robust-decision-making.html)
4. Demo one leadership commitment, one partner response, one internal constraint and one revised decision. Show both branches under the same shock, then open the underlying Finnish source. The [report](finland-entry-simulation.pdf) includes a two-person implementation schedule, action contract and proposed API.
