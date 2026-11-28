// Entry setup (PROMPT §2 Phase 1): five key decisions, editable defaults, a live year-1 preview, commit.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Assumption, EntryDecision, GameContext, LeverAction } from "../../engine/types";
import { api } from "../api/client";
import type { EntryPreview } from "../api/types";
import { compact, index, money, titleCase } from "../lib/format";
import { buildEntryMove, entryProgress, isDecided } from "../state/entryMove";
import { currentNode, useGame, useStore } from "../state/store";
import type { EntryDecisionId, EntryDraft } from "../state/types";
import { AnimatedNumber } from "../ui/AnimatedNumber";
import { FactTag, ProvTag } from "../ui/Fact";
import { Icon } from "../ui/Icon";
import { OptionSelector, type SelectorOption } from "../ui/OptionSelector";
import { Button, cx, MicroLabel, Notice, Panel, Skeleton } from "../ui/primitives";
import { Tooltip } from "../ui/Tooltip";
import "./entry.css";

/** What an option does, in numbers. Pack facts where the pack defines the option, lever params otherwise. */
function optionMeta(decision: EntryDecision, option: EntryDecision["options"][number], ctx: GameContext): string[] | undefined {
  const cur = ctx.industry.currency;
  if (decision.id === "entry_mode") {
    const mode = ctx.industry.entryModes.find((m) => m.id === option.id);
    if (mode) {
      const parts = [`CAPEX ×${mode.capexMult.value.toFixed(2)}`, `LEAD ${mode.leadTimeQ.value}Q`, `LOAD +${mode.managementLoad.value.toFixed(2)}`];
      if (mode.upfrontCost) parts.push(`${money(mode.upfrontCost.value, cur)} UPFRONT`);
      return parts;
    }
  }
  if (decision.id === "positioning") {
    const preset = ctx.industry.positioningPresets.find((p) => p.id === option.id);
    if (preset) {
      const gm = preset.gmDeltaPct.value;
      return [`INDEX ${index(preset.priceIndex.value)}`, `MARGIN ${gm > 0 ? "+" : gm < 0 ? "−" : "±"}${Math.abs(gm)} PTS`];
    }
  }
  const parts: string[] = [];
  for (const a of option.actions) {
    for (const [key, value] of Object.entries(a.params)) {
      if (typeof value !== "number") continue;
      if (key === "n") parts.push(`${value} STORES`);
      else if (key === "capexEnvelope") parts.push(`${money(value, cur)} ENVELOPE`);
      else if (key === "storesPerQuarter") parts.push(`${value} OPENING${value === 1 ? "" : "S"} / Q`);
      else if (key === "priceIndex") parts.push(`INDEX ${index(value)}`);
      else parts.push(`${titleCase(key).toUpperCase()} ${compact(value)}`);
    }
  }
  return parts.length > 0 ? parts : undefined;
}

function leverLine(actions: LeverAction[]): string {
  return actions.map((a) => `${a.lever}.${a.action}`).join(" + ");
}

interface DecisionProps {
  decision: EntryDecision;
  number: number;
  draft: EntryDraft;
  ctx: GameContext;
}

function DecisionBlock({ decision, number, draft, ctx }: DecisionProps) {
  const game = useGame();
  const { dispatch } = useStore();
  const titleId = useId();
  const customId = useId();
  const citiesId = useId();
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const selected = draft.selections[decision.id] ?? [];
  const custom = draft.custom[decision.id] ?? "";
  const parsed = draft.parsed[decision.id];
  const decided = isDecided(draft, decision.id);

  const options: SelectorOption[] = decision.options.map((o) => ({ id: o.id, label: o.label, description: o.description, meta: optionMeta(decision, o, ctx) }));

  // Enter followed by blur (or a click on "Interpret" while the field blurs) must not parse the same text twice.
  const inFlight = useRef<string | null>(null);
  const interpret = async () => {
    const text = custom.trim();
    if (!text || parsed?.text === text || inFlight.current === text) return;
    inFlight.current = text;
    setParsing(true);
    setParseError(null);
    try {
      const result = await api.parseMove({ state: currentNode(game).state, text, context: game.contextRef });
      dispatch({ type: "entry/parsed", decisionId: decision.id, parsed: { ...result, text } });
    } catch (err) {
      setParseError(err instanceof Error ? err.message : String(err));
    } finally {
      if (inFlight.current === text) inFlight.current = null;
      setParsing(false);
    }
  };

  const cityOptions: SelectorOption[] = ctx.country.cities.map((c) => ({
    id: c.id,
    label: c.name,
    meta: [compact(c.population.value), `×${c.rentIndex.value.toFixed(2)}`],
  }));

  return (
    <section className={cx("decision", decided && "is-decided")} aria-labelledby={titleId}>
      <div className="decision__label">
        <span className="mono decision__num">
          {number}
          <span>/5</span>
        </span>
        <h2 id={titleId}>{decision.label}</h2>
        <p>{decision.description}</p>
        <span className={cx("mono", "decision__state", decided && "is-on")}>
          {decided ? "DECIDED" : "OPEN"}
          {decision.multi ? " · COMBINE" : ""}
        </span>
      </div>

      <div className="decision__body">
        <OptionSelector
          options={options}
          selected={selected}
          multi={decision.multi}
          labelledBy={titleId}
          columns={options.length <= 3 ? options.length : options.length === 4 ? 2 : 3}
          onToggle={(optionId) => dispatch({ type: "entry/select", decisionId: decision.id, optionId, multi: decision.multi })}
        />

        {decision.id === "footprint" && (
          <div className="decision__sub">
            <MicroLabel id={citiesId}>
              Cities <span className="decision__subnote">from the country database, with population and rent against the national average (×1.00)</span>
            </MicroLabel>
            <OptionSelector
              options={cityOptions}
              selected={draft.cities}
              multi
              size="sm"
              columns={Math.min(3, cityOptions.length)}
              labelledBy={citiesId}
              onToggle={(id) => dispatch({ type: "entry/cities", cities: draft.cities.includes(id) ? draft.cities.filter((c) => c !== id) : [...draft.cities, id] })}
            />
          </div>
        )}

        {decision.allowCustom && (
          <div className="custom">
            <label className="micro" htmlFor={customId}>
              Or in your own words
            </label>
            <div className="custom__row">
              <input
                id={customId}
                className="input"
                value={custom}
                placeholder={CUSTOM_HINT[decision.id]}
                onChange={(e) => dispatch({ type: "entry/custom", decisionId: decision.id, text: e.target.value })}
                onBlur={interpret}
                onKeyDown={(e) => e.key === "Enter" && interpret()}
              />
              {custom.trim() && !parsed && (
                <Button size="md" loading={parsing} loadingLabel="INTERPRETING" onClick={interpret}>
                  Interpret
                </Button>
              )}
            </div>
            {parsed && (
              <div className="custom__parsed">
                <p>
                  <MicroLabel>Understood as</MicroLabel>
                  <span>{parsed.interpretation}</span>
                  <span className="mono custom__levers">{leverLine(parsed.move.actions)}</span>
                </p>
                {parsed.requiredAssumptions.map((a) => (
                  <p key={a.id} className="custom__assume">
                    <FactTag confidence={a.confidence} provenance={a.provenance} />
                    <span>{a.text}</span>
                  </p>
                ))}
                {parsed.warnings.map((w) => (
                  <p key={w} className="custom__warn">
                    <Icon name="alert" size={12} />
                    {w}
                  </p>
                ))}
              </div>
            )}
            {parseError && (
              <Notice tone="error" title="This text could not be interpreted" action={<Button size="sm" onClick={interpret}>Try again</Button>}>
                {parseError}
              </Notice>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

const CUSTOM_HINT: Record<EntryDecisionId, string> = {
  entry_mode: "e.g. Buy a minority stake in a local chain with an option to acquire",
  footprint: "e.g. Two flagship stores in the capital, then one per quarter",
  positioning: "e.g. Price fighter on tyres, at par on everything else",
  channels: "e.g. Marketplace listing for the first six months",
  budget_pace: "e.g. 12M now, a second tranche if the first peak beats plan",
};

function DefaultsEditor({ defaults, originals }: { defaults: Assumption[]; originals: Assumption[] }) {
  const { dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const edited = defaults.filter((a) => a.owner === "player").length;

  return (
    <section className={cx("defaults", open && "is-open")}>
      <button type="button" className="defaults__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((v) => !v)}>
        <Icon name="chevron-down" className="defaults__chev" />
        <span className="defaults__title">Defaults &amp; assumptions</span>
        <span className="defaults__summary">Everything you are not deciding now starts from a default. Change any of them.</span>
        <span className="mono defaults__count">
          {defaults.length} DEFAULTS{edited > 0 ? ` · ${edited} EDITED` : ""}
        </span>
      </button>
      {open && (
        <ul id={bodyId} className="defaults__list">
          {defaults.map((a) => {
            const original = originals.find((o) => o.id === a.id);
            const isEdited = a.owner === "player";
            return (
              <li key={a.id}>
                <MicroLabel>{titleCase(a.category ?? "other")}</MicroLabel>
                <input
                  className="input"
                  aria-label={`${titleCase(a.category ?? "Assumption")}: description`}
                  value={a.text}
                  disabled={a.editable === false}
                  onChange={(e) => dispatch({ type: "entry/default-edit", id: a.id, patch: { text: e.target.value } })}
                />
                {typeof a.value === "number" ? (
                  <input
                    className="input input--num"
                    type="number"
                    step="any"
                    aria-label={`${titleCase(a.category ?? "Assumption")}: value`}
                    value={a.value}
                    onChange={(e) => e.target.value !== "" && dispatch({ type: "entry/default-edit", id: a.id, patch: { value: Number(e.target.value) } })}
                  />
                ) : (
                  <span />
                )}
                <FactTag confidence={a.confidence} provenance={a.provenance} />
                {isEdited && original ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="reset"
                    aria-label={`Reset ${titleCase(a.category ?? "assumption")} to its default`}
                    onClick={() => dispatch({ type: "entry/default-reset", id: a.id })}
                  >
                    Reset
                  </Button>
                ) : (
                  <span />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function CashChart({ preview, currency }: { preview: EntryPreview; currency: string }) {
  const values = [preview.totals.cashStart, ...preview.quarters.map((q) => q.cashEnd)];
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const zero = (max / span) * 100;
  return (
    <div className="cash" role="img" aria-label={`Entry cash by quarter: starts at ${money(preview.totals.cashStart, currency)}, ends year 1 at ${money(preview.totals.cashEndYear1, currency)}.`}>
      <div className="cash__plot">
        <span className="cash__zero" style={{ top: `${zero}%` }} />
        {values.map((v, i) => {
          const h = (Math.abs(v) / span) * 100;
          return (
            <span key={i} className="cash__col">
              <span className={cx("cash__bar", v < 0 && "is-neg", i === 0 && "is-start")} style={v >= 0 ? { bottom: `${100 - zero}%`, height: `${h}%` } : { top: `${zero}%`, height: `${h}%` }} />
            </span>
          );
        })}
      </div>
      <div className="cash__axis mono">
        <span>START</span>
        {preview.quarters.map((q) => (
          <span key={q.quarterLabel}>{q.quarterLabel.replace(/ 20(\d\d)$/, " ’$1")}</span>
        ))}
      </div>
    </div>
  );
}

function PreviewPanel({ preview, loading, error, currency, started }: { preview: EntryPreview | null; loading: boolean; error: string | null; currency: string; started: boolean }) {
  const m = (v: number) => money(v, currency);
  if (!started) {
    return (
      <div className="preview__empty">
        <span className="mono">AWAITING DECISIONS</span>
        <p>The year-1 numbers appear with your first decision and update as you change your answers.</p>
      </div>
    );
  }
  if (error && !preview) {
    return (
      <Notice tone="error" title="The preview could not be computed">
        {error} Your decisions are kept; change any answer to retry.
      </Notice>
    );
  }
  if (!preview) return <Skeleton label="RUNNING STATE MODEL · 4 QUARTERS" rows={5} />;

  const t = preview.totals;
  const over = t.capexEnvelope !== undefined && t.capexYear1 > t.capexEnvelope;
  const fill = t.capexEnvelope ? Math.min(100, (t.capexYear1 / t.capexEnvelope) * 100) : 0;

  return (
    <div className={cx("preview", loading && "is-loading")}>
      {error && (
        <Notice tone="error" title="The preview could not be updated">
          {error} The numbers below are from your earlier answers.
        </Notice>
      )}
      <div className="preview__kpis">
        <div className="pk">
          <MicroLabel>Capex, year 1</MicroLabel>
          <AnimatedNumber className={cx("pk__value", over && "tone-red")} value={t.capexYear1} format={m} />
          {t.capexEnvelope !== undefined ? (
            <>
              <span className="envelope" aria-hidden="true">
                <span className={cx("envelope__fill", over && "is-over")} style={{ width: `${fill}%` }} />
              </span>
              <span className="pk__note">
                <span className="mono">{Math.round((t.capexYear1 / t.capexEnvelope) * 100)}%</span> of the <span className="mono">{m(t.capexEnvelope)}</span> envelope
              </span>
            </>
          ) : (
            <span className="pk__note">No envelope chosen yet</span>
          )}
        </div>
        <div className="pk">
          <MicroLabel>Cash, lowest point</MicroLabel>
          <AnimatedNumber className={cx("pk__value", t.cashLow < 0 && "tone-red")} value={t.cashLow} format={m} good="up" />
          <span className="pk__note">
            ends year 1 at <span className="mono">{m(t.cashEndYear1)}</span>
          </span>
        </div>
      </div>

      {/* Warnings sit directly under the headline numbers so they are never below the fold. They never block. */}
      {preview.warnings.length > 0 && (
        <ul className="preview__warnings" aria-label="Feasibility warnings">
          {preview.warnings.map((w) => (
            <li key={w}>
              <Icon name="alert" size={12} />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}

      <CashChart preview={preview} currency={currency} />

      <table className="ptable">
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Metric</span>
            </th>
            {preview.quarters.map((q) => (
              <th key={q.quarterLabel} scope="col" className="mono">
                {q.quarterLabel.replace(/ 20(\d\d)$/, " ’$1")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="mono">
          <tr>
            <th scope="row">Stores open</th>
            {preview.quarters.map((q) => (
              <td key={q.quarterLabel}>{q.storesOpen}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Capex</th>
            {preview.quarters.map((q) => (
              <td key={q.quarterLabel} className={cx(q.capex === 0 && "is-zero")}>{q.capex === 0 ? "0" : m(q.capex)}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Revenue</th>
            {preview.quarters.map((q) => (
              <td key={q.quarterLabel} className={cx(q.revenue === 0 && "is-zero")}>{q.revenue === 0 ? "0" : m(q.revenue)}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">EBIT</th>
            {preview.quarters.map((q) => (
              <td key={q.quarterLabel}>{m(q.ebit)}</td>
            ))}
          </tr>
          <tr className="ptable__total">
            <th scope="row">Cash, end</th>
            {preview.quarters.map((q) => (
              <td key={q.quarterLabel} className={cx(q.cashEnd < 0 && "tone-red")}>{m(q.cashEnd)}</td>
            ))}
          </tr>
        </tbody>
      </table>

      <dl className="preview__facts">
        <div>
          <dt>Stores open, end of year 1</dt>
          <dd className="mono">{t.storesEndYear1}</dd>
        </div>
        <div>
          <dt>Revenue, year 1</dt>
          <dd className="mono">{m(t.revenueYear1)}</dd>
        </div>
        <div>
          <dt>
            <Tooltip content="Management load of the home priorities plus the entry, as a share of what the team can run. Above 1.00 the home market slips.">
              <span className="dotted">Home-market strain, peak</span>
            </Tooltip>
          </dt>
          <dd className={cx("mono", t.peakHomeMarketStrain > 1 && "tone-amber")}>{t.peakHomeMarketStrain.toFixed(2)}</dd>
        </div>
      </dl>

      <ul className="preview__assume">
        {preview.assumptions.map((a) => (
          <li key={a.id}>
            <ProvTag provenance={a.provenance} />
            <span>{a.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EntrySetup() {
  const game = useGame();
  const { dispatch } = useStore();
  const node = currentNode(game);
  const ctx = game.context;
  const options = game.entryOptions;
  const draft = game.entryDraft;
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<EntryPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  /** Commit failures (incl. interpreting leftover custom text) are separate from preview failures. */
  const [commitError, setCommitError] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (options) return;
    let live = true;
    setOptionsError(null);
    api
      .entryOptions({ state: node.state, context: game.contextRef })
      .then((result) => live && dispatch({ type: "entry/options-loaded", options: result }))
      .catch((err: unknown) => live && setOptionsError(err instanceof Error ? err.message : String(err)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, attempt]);

  const move = useMemo(() => (options ? buildEntryMove(options, draft) : null), [options, draft]);
  const progress = options ? entryProgress(options, draft) : null;
  const started = (progress?.decided ?? 0) > 0;
  const moveKey = move ? JSON.stringify([move.actions, move.assumptions?.map((a) => [a.id, a.value])]) : "";

  useEffect(() => {
    if (!move || !started) {
      setPreview(null);
      return;
    }
    const id = ++requestId.current;
    setPreviewLoading(true);
    api
      .entryPreview({ state: node.state, move, context: game.contextRef })
      .then((result) => {
        if (id !== requestId.current) return;
        setPreview(result);
        setPreviewError(null);
      })
      .catch((err: unknown) => id === requestId.current && setPreviewError(err instanceof Error ? err.message : String(err)))
      .finally(() => id === requestId.current && setPreviewLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveKey, started]);

  const commit = async () => {
    if (!options || !move || committing) return;
    setCommitting(true);
    setCommitError(null);
    try {
      // Custom answers that were never interpreted are interpreted now, so nothing is silently dropped.
      let finalDraft = draft;
      for (const decision of options.decisions) {
        const text = draft.custom[decision.id]?.trim();
        if (text && draft.parsed[decision.id]?.text !== text) {
          const result = await api.parseMove({ state: node.state, text, context: game.contextRef });
          finalDraft = { ...finalDraft, parsed: { ...finalDraft.parsed, [decision.id]: { ...result, text } } };
          dispatch({ type: "entry/parsed", decisionId: decision.id, parsed: { ...result, text } });
        }
      }
      dispatch({ type: "entry/committed", move: buildEntryMove(options, finalDraft) });
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : String(err));
      setCommitting(false);
    }
  };

  return (
    <div className="grid12 entry">
      <div className="span-8 entry__main">
        <header className="entry__head">
          <div>
            <h1>Entry decisions</h1>
            <p>Five decisions are yours. Together they are the first move; the market answers in round 1.</p>
          </div>
          <div className="entry__progress" aria-live="polite">
            <span className="mono entry__count">
              <strong>{progress?.decided ?? 0}</strong>/{progress?.total ?? 5}
            </span>
            <MicroLabel>decided</MicroLabel>
          </div>
        </header>

        {optionsError && (
          <Notice tone="error" title="The entry options could not be loaded" action={<Button size="sm" icon="reset" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>
            {optionsError}
          </Notice>
        )}
        {!options && !optionsError && <Skeleton label="LOADING ENTRY OPTIONS" rows={6} />}

        {options && (
          <>
            <div className="decisions">
              {options.decisions.map((d, i) => (
                <DecisionBlock key={d.id} decision={d} number={i + 1} draft={draft} ctx={ctx} />
              ))}
            </div>
            <DefaultsEditor defaults={draft.defaults ?? options.defaults} originals={options.defaults} />
          </>
        )}
      </div>

      <aside className="span-4 entry__side" aria-label="Year-1 preview and commit">
        <Panel
          title="Year-1 preview"
          meta={
            <Tooltip content="Computed by the state model from your decisions and the pack parameters. No competitor, landlord or supplier reactions are included.">
              <span className="mono preview__tag">STATE MODEL · NO REACTIONS</span>
            </Tooltip>
          }
        >
          <PreviewPanel preview={preview} loading={previewLoading} error={previewError} currency={ctx.industry.currency} started={started} />
        </Panel>

        <div className="commit">
          {commitError && (
            <Notice tone="error" title="The entry move was not committed">
              {commitError} Your decisions are kept; press commit to try again.
            </Notice>
          )}
          <Button
            variant="primary"
            size="lg"
            block
            iconRight="arrow-right"
            disabled={!progress || progress.missing.length > 0}
            loading={committing}
            loadingLabel="COMMITTING ENTRY MOVE"
            onClick={commit}
          >
            Commit entry move
          </Button>
          <p className="commit__note mono">
            {!progress
              ? "LOADING"
              : progress.missing.length > 0
                ? `${progress.missing.length} OPEN: ${progress.missing.join(", ").toUpperCase()}`
                : "STARTS ROUND 1 · ACTORS REACT NEXT"}
          </p>
          <Button variant="ghost" size="sm" icon="arrow-left" onClick={() => dispatch({ type: "screen/set", screen: "briefing" })}>
            Back to the briefing
          </Button>
        </div>
      </aside>
    </div>
  );
}
