// Briefing = the World State 0 inspector (PROMPT §2 Phase 0, U1). Every fact shows its confidence
// and explains its source on hover; provenance tags mark where a statement comes from.
import type { ReactNode } from "react";
import type { ActorDef, AgentGroup, Analogy, Fact, GameContext, VisibilityClass } from "../../engine/types";
import { countFacts, mergeCounts } from "../lib/facts";
import { compact, index, money, num, pct, shortDate, titleCase } from "../lib/format";
import { marketLeader, tripwireSummary } from "../lib/market";
import { currentWorld, useGame, useStore } from "../state/store";
import { ConfidenceBar, FactTag, FactValue, ProvTag } from "../ui/Fact";
import { Button, cx, MicroLabel, Panel } from "../ui/primitives";
import { Tooltip } from "../ui/Tooltip";
import "./briefing.css";

const SECTIONS = [
  { id: "summary", label: "Summary" },
  { id: "market", label: "Market & competitors" },
  { id: "demand", label: "Customers & seasons" },
  { id: "stakeholders", label: "Stakeholders" },
  { id: "rules", label: "Regulation & operating basics" },
  { id: "entrants", label: "Earlier entrants" },
  { id: "company", label: "Company situation & fit" },
  { id: "risks", label: "Risks & assumptions" },
  { id: "data", label: "Data confidence" },
] as const;

/** U3 cells (labels only). */
const CELLS: Record<AgentGroup, { tag: string; name: string; who: string }> = {
  red: { tag: "R", name: "Red cell", who: "Competitors" },
  green: { tag: "G", name: "Green cell", who: "Customers, partners, regulators, public" },
  blue_internal: { tag: "B", name: "Blue cell", who: "Leadership and the company's own departments" },
  white: { tag: "W", name: "White cell", who: "The impartial adjudicator" },
};

const SEES: Record<VisibilityClass, string> = {
  public: "Public market information and public moves",
  counterparty: "Public information plus its own dealings with the company",
  regulator: "Public information plus filings and compliance flags",
  internal: "The company's internals: cash, plans, pipeline",
  full: "The whole world state",
};

function jump(id: string) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(`b-${id}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** Label + fact value row. */
function KV({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="kv">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Stat({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="stat">
      <MicroLabel>{label}</MicroLabel>
      <span className="stat__value">{children}</span>
      {note && <span className="stat__note">{note}</span>}
    </div>
  );
}

function Prose({ fact }: { fact: Fact<string> }) {
  return <FactValue fact={fact} mono={false} className="prose-fact" />;
}

function ShareBar({ value, max, accent = false }: { value: number; max: number; accent?: boolean }) {
  return (
    <span className="sharebar" aria-hidden="true">
      <span className={cx("sharebar__fill", accent && "is-accent")} style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} />
    </span>
  );
}

function actionLabels(def: ActorDef, ctx: GameContext): string[] {
  return def.actionMenu
    .filter((id) => id !== "ignore" && id !== "support")
    .map((id) => ctx.industry.actionMenu.find((a) => a.id === id)?.label ?? titleCase(id));
}

function StakeholderRow({ def, ctx }: { def: ActorDef; ctx: GameContext }) {
  return (
    <tr>
      <th scope="row">
        <span className="who__name">{def.name}</span>
        <span className="who__desc">{def.description}</span>
      </th>
      <td>
        <ul className="wants">
          {def.incentives.value.map((o) => (
            <li key={o.id}>{o.text}</li>
          ))}
        </ul>
        <span className="cellnote">
          <FactTag confidence={def.incentives.confidence} provenance={def.incentives.provenance} />
        </span>
      </td>
      <td>
        <ul className="chips">
          {actionLabels(def, ctx).map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </td>
      <td className="sees">{SEES[def.visibility]}</td>
      <td>
        <span className="mono posture">{def.posture.toUpperCase()}</span>
      </td>
    </tr>
  );
}

const OUTCOME_TONE: Record<Analogy["outcome"]["value"], string> = { success: "green", mixed: "amber", failure: "red", unknown: "muted" };

export function Briefing() {
  const game = useGame();
  const { dispatch } = useStore();
  const ctx = game.context;
  const { company, country, industry } = ctx;
  const world = currentWorld(game);
  const cur = industry.currency;
  const b = game.briefing;

  const m = (v: number) => money(v, cur);
  const leader = marketLeader(industry.competitors);
  const signals = tripwireSummary(world.tripwires);
  const maxShare = Math.max(...industry.competitors.map((c) => c.marketSharePct.value), world.market.shares.others ?? 0, 1);
  const homeStores = company.homeMarkets.reduce((sum, h) => sum + h.stores.value, 0);

  const counts = { company: countFacts(company), country: countFacts(country), industry: countFacts(industry) };
  const allCounts = mergeCounts(counts.company, counts.country, counts.industry);

  const groups: { group: AgentGroup; actors: ActorDef[] }[] = [
    { group: "red", actors: industry.competitors },
    { group: "green", actors: [...industry.customerSegments, ...industry.partnerTypes, ...industry.otherActors, ...country.stakeholders] },
    { group: "blue_internal", actors: company.stakeholders },
  ];
  const stakeholderCount = groups.reduce((n, g) => n + g.actors.length, 0);
  const sources = [...company.sources, ...country.trustedSources, ...industry.sources].filter((s, i, all) => all.findIndex((x) => x.name === s.name) === i);

  return (
    <div className="grid12 brief">
      <nav className="span-2 brief__nav" aria-label="World State 0 sections">
        <MicroLabel>World State 0</MicroLabel>
        <ol>
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => jump(s.id)}>
                {s.label}
              </button>
            </li>
          ))}
        </ol>
        <div className="brief__navnote">
          <span className="mono">{allCounts.total} FACTS</span>
          <ConfidenceBar counts={allCounts.confidence} legend={false} compact />
          <p>Hover or focus any value for its source.</p>
        </div>
      </nav>

      <div className="span-10 brief__main">
        <header className="brief__head" id="b-summary">
          <div className="brief__title">
            <h1>Entering {country.name}</h1>
            <p className="brief__question">
              <span>{world.meta.strategicQuestion}</span>
              <ProvTag provenance="user_provided" />
            </p>
          </div>
          <div className="brief__cta">
            <Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => dispatch({ type: "screen/set", screen: "entry" })}>
              Make entry decisions
            </Button>
            <span className="mono brief__cta-note">NO DECISION HAS BEEN MADE YET</span>
          </div>
        </header>

        <section className="brief__lead">
          <div className="brief__narrative">
            <h2>{b.headline}</h2>
            <p>{b.narrative}</p>
            <p className="brief__byline">
              <ProvTag provenance="inferred" />
              <span>Written by the Briefing agent from the three data packs. It summarises; it adds no numbers of its own.</span>
            </p>
          </div>
          <div className="brief__uncertain">
            <MicroLabel as="h3">Key uncertainties</MicroLabel>
            <ol>
              {b.keyUncertainties.map((u, i) => (
                <li key={u}>
                  <span className="mono">{String(i + 1).padStart(2, "0")}</span>
                  {u}
                </li>
              ))}
            </ol>
          </div>
        </section>

        <div className="readouts" aria-label="World State 0 at a glance">
          <Stat label="Market size / year" note={<span>growing <FactValue fact={industry.market.growthPctYoY} format={(v) => pct(v)} tag="none" /></span>}>
            <FactValue fact={industry.market.sizeAnnual} format={m} />
          </Stat>
          <Stat label="Leader share" note={leader?.name}>
            {leader ? <FactValue fact={leader.marketSharePct} format={(v) => pct(v)} /> : "—"}
          </Stat>
          <Stat label="Online share" note={`${country.consumer.onlineShoppingPct.value}% across all retail`}>
            <FactValue fact={industry.market.onlineSharePct} format={(v) => pct(v)} />
          </Stat>
          <Stat label="Entry cash" note={<span>group cash <FactValue fact={company.financials.cash} format={m} tag="none" /></span>}>
            <FactValue fact={company.entryDefaults.entryBudget} format={m} />
          </Stat>
          <Stat label="Home stores" note={`${company.homeMarkets.length} home market${company.homeMarkets.length === 1 ? "" : "s"}`}>
            <span className="mono">{homeStores}</span>
          </Stat>
          <Stat label="Management load" note="of bandwidth, today">
            <span className={cx("mono", world.company.kpis.homeMarketStrain > 0.8 && "tone-amber")}>{world.company.kpis.homeMarketStrain.toFixed(2)}</span>
          </Stat>
        </div>

        <div className="grid12 brief__panels">
          {/* Market & competitors */}
          <Panel
            id="b-market"
            className="span-12"
            flush
            title="Market & competitors"
            meta={
              <>
                <Prose fact={industry.market.concentration} />
                <span className="mono">PRICE INDEX: LEADER = 1.00</span>
              </>
            }
          >
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Chain</th>
                  <th scope="col" className="r">Revenue / yr</th>
                  <th scope="col" className="r">Stores</th>
                  <th scope="col" className="share-col">Market share</th>
                  <th scope="col" className="r">Price index</th>
                  <th scope="col" className="r">Overlap</th>
                  <th scope="col">Posture</th>
                </tr>
              </thead>
              <tbody>
                {industry.competitors.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">
                      <span className="who__name">{c.name}</span>
                      <span className="who__desc">
                        <Prose fact={c.positioning} />
                      </span>
                    </th>
                    <td className="r"><FactValue fact={c.revenueAnnual} format={m} /></td>
                    <td className="r"><FactValue fact={c.stores} format={(v) => num(v)} /></td>
                    <td className="share-col">
                      <span className="sharecell">
                        <ShareBar value={c.marketSharePct.value} max={maxShare} />
                        <FactValue fact={c.marketSharePct} format={(v) => pct(v)} />
                      </span>
                    </td>
                    <td className="r"><FactValue fact={c.priceIndex} format={index} /></td>
                    <td className="r"><FactValue fact={c.overlap} format={(v) => pct(v, { fraction: true, digits: 0 })} /></td>
                    <td><span className="mono posture">{c.posture.toUpperCase()}</span></td>
                  </tr>
                ))}
                <tr className="tbl__others">
                  <th scope="row">
                    <span className="who__name">Others</span>
                    <span className="who__desc">Independents, grocers' non-food aisles, online-only sellers</span>
                  </th>
                  <td className="r muted mono">—</td>
                  <td className="r muted mono">—</td>
                  <td className="share-col">
                    <span className="sharecell">
                      <ShareBar value={world.market.shares.others ?? 0} max={maxShare} />
                      <span className="mono">{pct(world.market.shares.others ?? 0)}</span>
                    </span>
                  </td>
                  <td className="r muted mono">—</td>
                  <td className="r muted mono">—</td>
                  <td />
                </tr>
                <tr className="tbl__self">
                  <th scope="row">
                    <span className="who__name">{company.identity.name}</span>
                    <span className="who__desc">Not present. This is the move being tested.</span>
                  </th>
                  <td className="r muted mono">—</td>
                  <td className="r mono">0</td>
                  <td className="share-col">
                    <span className="sharecell">
                      <ShareBar value={0} max={maxShare} accent />
                      <span className="mono">0%</span>
                    </span>
                  </td>
                  <td className="r muted mono">—</td>
                  <td className="r muted mono">—</td>
                  <td><span className="mono posture posture--self">ENTRANT</span></td>
                </tr>
              </tbody>
            </table>
          </Panel>

          {/* Customers & seasons */}
          <Panel id="b-demand" className="span-7" flush title="Customer segments" meta={<span className="mono">{industry.customerSegments.length} SEGMENTS</span>}>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Segment</th>
                  <th scope="col" className="r">Share of demand</th>
                  <th scope="col" className="r">Price sensitivity</th>
                  <th scope="col" className="r">Will switch</th>
                </tr>
              </thead>
              <tbody>
                {industry.customerSegments.map((s) => (
                  <tr key={s.id}>
                    <th scope="row">
                      <span className="who__name">{s.name}</span>
                      <span className="who__desc">{s.description}</span>
                    </th>
                    <td className="r"><FactValue fact={s.demandSharePct} format={(v) => pct(v)} /></td>
                    <td className="r"><FactValue fact={s.priceSensitivity} format={(v) => `×${v.toFixed(1)}`} /></td>
                    <td className="r"><FactValue fact={s.switchingPropensity} format={(v) => pct(v, { fraction: true, digits: 0 })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="panel-note panel-note--flush">
              <MicroLabel>Consumers</MicroLabel>
              <FactValue fact={country.consumer.traits} format={(v) => v.join(", ")} mono={false} className="prose-fact" />
            </p>
          </Panel>

          <Panel className="span-5" title="Seasonality" meta={<span className="mono">DEMAND FACTOR BY QUARTER</span>}>
            <div className="seasons">
              {industry.seasonCalendar.map((s) => {
                // Bars grow up or down from the ×1.00 baseline; ±0.25 fills half the plot.
                const delta = s.seasonFactor.value - 1;
                const size = `${Math.min(50, (Math.abs(delta) / 0.25) * 50)}%`;
                return (
                <div key={s.quarter} className={cx("season", s.isPeak && "is-peak")}>
                  <span className="season__bar" aria-hidden="true">
                    <span style={delta >= 0 ? { bottom: "50%", height: size } : { top: "50%", height: size }} />
                  </span>
                  <FactValue fact={s.seasonFactor} format={(v) => `×${v.toFixed(2)}`} />
                  <span className="season__q mono">Q{s.quarter}</span>
                  <span className="season__label">{s.label}</span>
                </div>
                );
              })}
              <span className="mono seasons__base" aria-hidden="true">×1.00</span>
            </div>
            <p className="panel-note">
              <Prose fact={country.seasonality} />
            </p>
          </Panel>

          {/* Stakeholders */}
          <Panel
            id="b-stakeholders"
            className="span-12"
            flush
            title="Stakeholders"
            meta={
              <>
                <span className="mono">{stakeholderCount} ACTORS</span>
                <span>Each reacts only to what it can see.</span>
              </>
            }
          >
            <table className="tbl tbl--who">
              <thead>
                <tr>
                  <th scope="col">Actor</th>
                  <th scope="col">Wants</th>
                  <th scope="col">Can do</th>
                  <th scope="col">Sees</th>
                  <th scope="col">Posture</th>
                </tr>
              </thead>
              {groups.map(({ group, actors }) => (
                <tbody key={group}>
                  <tr className="tbl__group">
                    <th colSpan={5} scope="colgroup">
                      <span className="cell-tag mono" aria-hidden="true">{CELLS[group].tag}</span>
                      <span className="cell-name">{CELLS[group].name}</span>
                      <span className="cell-who">{CELLS[group].who}</span>
                      <span className="mono cell-count">{actors.length}</span>
                    </th>
                  </tr>
                  {actors.map((a) => (
                    <StakeholderRow key={a.id} def={a} ctx={ctx} />
                  ))}
                </tbody>
              ))}
              <tbody>
                <tr className="tbl__group">
                  <th colSpan={5} scope="colgroup">
                    <span className="cell-tag mono" aria-hidden="true">{CELLS.white.tag}</span>
                    <span className="cell-name">{CELLS.white.name}</span>
                    <span className="cell-who">{CELLS.white.who}</span>
                  </th>
                </tr>
                <tr>
                  <th scope="row">
                    <span className="who__name">Director and state model</span>
                    <span className="who__desc">Decides who reacts, checks every proposal, recomputes the numbers.</span>
                  </th>
                  <td>
                    <ul className="wants">
                      <li>A consistent world: no cash spent twice, no reaction to information an actor cannot have</li>
                    </ul>
                  </td>
                  <td>
                    <ul className="chips">
                      <li>Reject or adjust a proposal</li>
                      <li>Apply effects</li>
                    </ul>
                  </td>
                  <td className="sees">{SEES.full}</td>
                  <td><span className="mono posture">IMPARTIAL</span></td>
                </tr>
              </tbody>
            </table>
          </Panel>

          {/* Regulation & operating basics */}
          <Panel id="b-rules" className="span-7" title="Regulation & operating basics" meta={<span className="mono">{country.regulation.length + industry.regulation.length} ITEMS</span>}>
            <dl className="kvgrid">
              <KV label="VAT"><FactValue fact={country.taxes.vatPct} format={(v) => pct(v)} /></KV>
              <KV label="Corporate tax"><FactValue fact={country.taxes.corporateTaxPct} format={(v) => pct(v)} /></KV>
              <KV label="Employer costs on wages"><FactValue fact={country.labour.employerCostPct} format={(v) => pct(v)} /></KV>
              <KV label="Typical shop-floor wage / month"><FactValue fact={country.labour.typicalMonthlyWage} format={m} /></KV>
              <KV label="Interest rate"><FactValue fact={country.macro.interestRatePct} format={(v) => pct(v, { digits: 2 })} /></KV>
              <KV label="Consumer confidence"><FactValue fact={country.macro.consumerConfidence} format={(v) => (v > 0 ? `+${v}` : String(v).replace("-", "−"))} /></KV>
            </dl>
            <ul className="rules">
              <li>
                <MicroLabel>Labour</MicroLabel>
                <div>
                  <strong>{country.labour.collectiveAgreements.value.join("; ")}</strong>
                  <Prose fact={country.labour.holidayPay} />
                  {country.labour.notes && <Prose fact={country.labour.notes} />}
                </div>
              </li>
              <li>
                <MicroLabel>Official languages</MicroLabel>
                <div>
                  <strong>
                    <FactValue fact={country.languages} format={(v) => v.join("; ")} mono={false} className="prose-fact" />
                  </strong>
                </div>
              </li>
              {[...country.regulation, ...industry.regulation].map((r) => (
                <li key={r.id}>
                  <MicroLabel>{titleCase(r.area)}</MicroLabel>
                  <div>
                    <strong>{r.title}</strong>
                    <Prose fact={r.description} />
                  </div>
                </li>
              ))}
            </ul>
          </Panel>

          {/* Earlier entrants */}
          <Panel id="b-entrants" className="span-5" title="Lessons from earlier entrants" meta={<span className="mono">{country.analogies.length} CASES</span>}>
            <ul className="cases">
              {country.analogies.map((a) => (
                <li key={a.id}>
                  <div className="case__head">
                    <strong>{a.entrant}</strong>
                    <span className="mono case__year">{a.year.value}</span>
                    <Tooltip content={`Outcome: ${a.outcome.value}. Source: ${a.outcome.source ?? "not recorded"} (${a.outcome.confidence}).`}>
                      <span className={cx("mono", "outcome", `tone-${OUTCOME_TONE[a.outcome.value]}`)}>{a.outcome.value.toUpperCase()}</span>
                    </Tooltip>
                  </div>
                  <p className="case__mode">
                    {a.sector} · <Prose fact={a.entryMode} />
                  </p>
                  <dl className="case__dl">
                    <dt>What happened</dt>
                    <dd><Prose fact={a.whatHappened} /></dd>
                    <dt>Incumbents</dt>
                    <dd><Prose fact={a.incumbentReaction} /></dd>
                    <dt>Lessons</dt>
                    <dd>
                      <ul className="case__lessons">
                        {a.lessons.value.map((l) => (
                          <li key={l}>{l}</li>
                        ))}
                      </ul>
                    </dd>
                  </dl>
                </li>
              ))}
            </ul>
            <div className="baserates">
              <MicroLabel as="h3">Base rates derived from these cases</MicroLabel>
              <table className="tbl tbl--plain">
                <tbody>
                  {industry.baseRates.map((r) => (
                    <tr key={r.id}>
                      <td>{r.description}</td>
                      <td className="r"><FactValue fact={r.rate} format={(v) => pct(v, { fraction: true, digits: 0 })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {/* Company situation & fit */}
          <Panel id="b-company" className="span-12" title={`${company.identity.name}: situation and fit`} meta={<Prose fact={company.identity.ownership} />}>
            <div className="grid12 fit">
              <div className="span-4">
                <MicroLabel as="h3">Financial and operating conditions</MicroLabel>
                <dl className="kvlist">
                  <KV label="Revenue"><FactValue fact={company.financials.revenueAnnual} format={m} /></KV>
                  <KV label="EBIT"><FactValue fact={company.financials.ebitAnnual} format={m} /></KV>
                  <KV label="Gross margin"><FactValue fact={company.financials.grossMarginPct} format={(v) => pct(v)} /></KV>
                  <KV label="Cash"><FactValue fact={company.financials.cash} format={m} /></KV>
                  <KV label="Debt capacity"><FactValue fact={company.financials.debtCapacity} format={m} /></KV>
                  <KV label="Employees"><FactValue fact={company.employees} format={(v) => num(v)} /></KV>
                  <KV label="Revenue per store"><FactValue fact={company.storeEconomics.revenuePerStoreAnnual} format={m} /></KV>
                  <KV label="Capex per store"><FactValue fact={company.storeEconomics.capexPerStore} format={m} /></KV>
                  <KV label="Spare DC capacity"><FactValue fact={company.logistics.spareCapacityStores} format={(v) => `${v} stores`} /></KV>
                  <KV label="Capex the organisation absorbs / quarter"><FactValue fact={company.management.capexCapacityQ} format={m} /></KV>
                </dl>
              </div>
              <div className="span-4">
                <MicroLabel as="h3">Objectives</MicroLabel>
                <ul className="factlist">
                  {company.strategicGoals.map((g) => (
                    <li key={g.id}><Prose fact={g} /></li>
                  ))}
                </ul>
                <MicroLabel as="h3">Already competing for capital and attention</MicroLabel>
                <ul className="priorities">
                  {company.internalPriorities.map((p) => (
                    <li key={p.id}>
                      <strong>{p.title}</strong>
                      <span>{p.description}</span>
                      <span className="priorities__nums">
                        {p.capexClaimAnnual && (
                          <span>
                            <MicroLabel>Capex / yr</MicroLabel> <FactValue fact={p.capexClaimAnnual} format={m} />
                          </span>
                        )}
                        <span>
                          <MicroLabel>Mgmt load</MicroLabel> <FactValue fact={p.managementLoad} format={(v) => v.toFixed(2)} />
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="span-4 fit__lists">
                <div>
                  <MicroLabel as="h3">Strengths against this market</MicroLabel>
                  <ul className="factlist factlist--plus">
                    {company.capabilities.map((c) => (
                      <li key={c.id}><Prose fact={c} /></li>
                    ))}
                  </ul>
                </div>
                <div>
                  <MicroLabel as="h3">Constraints</MicroLabel>
                  <ul className="factlist factlist--minus">
                    {company.constraints.map((c) => (
                      <li key={c.id}><Prose fact={c} /></li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </Panel>

          {/* Risks & assumptions */}
          <Panel id="b-risks" className="span-7" flush title="Signals to watch" meta={
              <span className={cx("mono", signals.worst === "tripped" && "tone-red", signals.worst === "warning" && "tone-amber")}>
                {world.tripwires.length} TRIPWIRE{world.tripwires.length === 1 ? "" : "S"} · {signals.label}
              </span>
            }>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Signal</th>
                  <th scope="col">Threshold</th>
                  <th scope="col">Check</th>
                  <th scope="col">Revisit</th>
                </tr>
              </thead>
              <tbody>
                {world.tripwires.map((t) => (
                  <tr key={t.id}>
                    <th scope="row">
                      <span className="who__name">{t.signal}</span>
                      <span className="who__desc">{t.source}</span>
                    </th>
                    <td className="mono">{t.threshold}</td>
                    <td>{titleCase(t.frequency)}</td>
                    <td>{t.revisitDecision}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>

          <Panel className="span-5" title="Starting assumptions" meta={<span>Editable on the next screen</span>}>
            <ul className="assume">
              {world.company.assumptions.map((a) => (
                <li key={a.id}>
                  <MicroLabel>{titleCase(a.category ?? "other")}</MicroLabel>
                  <span className="assume__text">
                    {a.text}
                    {a.value !== undefined && <span className="mono assume__value">{String(a.value)}</span>}
                  </span>
                  <FactTag confidence={a.confidence} provenance={a.provenance} />
                </li>
              ))}
            </ul>
          </Panel>

          {/* Data confidence */}
          <Panel id="b-data" className="span-12" title="Data confidence" meta={<span className="mono">{allCounts.total} FACTS · {sources.length} SOURCES</span>}>
            <div className="grid12 dataconf">
              {(
                [
                  ["Company database", company.meta, counts.company],
                  ["Country database", country.meta, counts.country],
                  ["Industry pack", industry.meta, counts.industry],
                ] as const
              ).map(([label, meta, c]) => (
                <div key={label} className="span-3 dataconf__pack">
                  <div className="dataconf__packhead">
                    <strong>{label}</strong>
                    <span className={cx("tag", "mono", meta.label === "curated" ? "tag--fact" : "tag--amber")}>{meta.label === "curated" ? "CURATED" : "AI DRAFT"}</span>
                  </div>
                  <span className="mono dataconf__ver">
                    v{meta.version} · {c.total} FACTS · {shortDate(meta.updatedAt).toUpperCase()}
                  </span>
                  <ConfidenceBar counts={c.confidence} />
                </div>
              ))}
              <div className="span-3 dataconf__sources">
                <MicroLabel as="h3">Sources</MicroLabel>
                <ul>
                  {sources.map((s) => (
                    <li key={s.name}>
                      {s.name}
                      {s.kind && <span className="mono">{s.kind.toUpperCase()}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Panel>
        </div>

        <footer className="brief__foot">
          <p>
            This is the company&rsquo;s reality before any decision. {compact(allCounts.confidence.placeholder)} values are placeholders and {compact(allCounts.confidence.assumption)} are assumptions; both are marked wherever they appear.
          </p>
          <Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => dispatch({ type: "screen/set", screen: "entry" })}>
            Make entry decisions
          </Button>
        </footer>
      </div>
    </div>
  );
}
