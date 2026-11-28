// Start: pick a company, a target country and an industry pack, state the strategic question, start the briefing.
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import type { GameContextRef } from "../../engine/types";
import { api } from "../api/client";
import type { Catalog, CatalogEntry } from "../api/types";
import { CONFIDENCE_ORDER, PROVENANCE_HELP, PROVENANCE_ORDER } from "../lib/facts";
import { shortDate } from "../lib/format";
import { currentNode, useStore } from "../state/store";
import { ConfidenceBar, ProvTag } from "../ui/Fact";
import { Icon } from "../ui/Icon";
import { Button, cx, MicroLabel, Notice, Panel, Skeleton } from "../ui/primitives";
import { Tooltip } from "../ui/Tooltip";
import "./start.css";

type Load<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; message: string };

function PackLabel({ label }: { label: CatalogEntry["label"] }) {
  return label === "curated" ? (
    <Tooltip content="Reviewed by a person against its sources.">
      <span className="tag mono tag--fact">CURATED</span>
    </Tooltip>
  ) : (
    <Tooltip content="Drafted by an AI from public material and not yet reviewed. Treat its numbers as estimates.">
      <span className="tag mono tag--amber">AI DRAFT</span>
    </Tooltip>
  );
}

interface PickProps<T extends CatalogEntry> {
  legend: string;
  hint?: string;
  items: T[];
  selected: string | null;
  onSelect: (id: string) => void;
  detail?: (item: T) => ReactNode;
  footer?: ReactNode;
}

/** A radio list of data packs: name, what it holds, its label, version and confidence mix. */
function PickList<T extends CatalogEntry>({ legend, hint, items, selected, onSelect, detail, footer }: PickProps<T>) {
  const name = useId();
  return (
    <fieldset className="pick">
      <legend className="pick__legend">
        <span className="pick__title">{legend}</span>
        {hint && <span className="pick__hint">{hint}</span>}
      </legend>
      <div className="pick__list">
        {items.map((item) => {
          const on = item.id === selected;
          return (
            <label key={item.id} className={cx("pick__row", on && "is-on")}>
              <input type="radio" className="visually-hidden" name={name} checked={on} onChange={() => onSelect(item.id)} />
              <span className="pick__mark" aria-hidden="true">
                {on && <Icon name="check" size={10} />}
              </span>
              <span className="pick__main">
                <span className="pick__name">
                  {item.name}
                  {detail && <span className="pick__detail mono">{detail(item)}</span>}
                </span>
                {item.description && <span className="pick__desc">{item.description}</span>}
              </span>
              <span className="pick__meta">
                <span className="pick__tags">
                  <PackLabel label={item.label} />
                  <span className="mono pick__version">
                    v{item.version} · {shortDate(item.updatedAt)}
                  </span>
                </span>
                {item.confidence && <ConfidenceBar counts={item.confidence} legend={false} compact />}
              </span>
            </label>
          );
        })}
        {footer}
      </div>
    </fieldset>
  );
}

export function Start() {
  const { state, dispatch } = useStore();
  const [catalog, setCatalog] = useState<Load<Catalog>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [companyId, setCompanyId] = useState<string | null>(state.game?.contextRef.companyId ?? null);
  const [countryCode, setCountryCode] = useState<string | null>(state.game?.contextRef.countryCode ?? null);
  const [industryId, setIndustryId] = useState<string | null>(state.game?.contextRef.industryId ?? null);
  const [question, setQuestion] = useState("");
  const [questionEdited, setQuestionEdited] = useState(false);
  const [seed, setSeed] = useState("42");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const questionId = useId();
  const seedId = useId();

  useEffect(() => {
    let live = true;
    setCatalog({ status: "loading" });
    api
      .catalog()
      .then((data) => {
        if (!live) return;
        setCatalog({ status: "ready", data });
        // Preselect when there is only one sensible answer; never override a choice.
        setCompanyId((id) => id ?? (data.companies.find((c) => c.id === "thansen") ?? data.companies[0])?.id ?? null);
        setCountryCode((cc) => cc ?? data.countries[0]?.countryCode ?? null);
      })
      .catch((err: unknown) => live && setCatalog({ status: "error", message: err instanceof Error ? err.message : String(err) }));
    return () => {
      live = false;
    };
  }, [attempt]);

  const data = catalog.status === "ready" ? catalog.data : null;
  const company = data?.companies.find((c) => c.id === companyId) ?? null;
  const country = data?.countries.find((c) => c.countryCode === countryCode) ?? null;
  const industry = country?.industries.find((i) => i.industryId === industryId) ?? null;

  useEffect(() => {
    if (country && !country.industries.some((i) => i.industryId === industryId)) setIndustryId(country.industries[0]?.industryId ?? null);
  }, [country, industryId]);

  useEffect(() => {
    if (!questionEdited && company) setQuestion(company.defaultStrategicQuestion ?? `How should ${company.name} enter ${country?.name ?? "this market"}?`);
  }, [company, country, questionEdited]);

  const totals = useMemo(() => {
    const sum = { verified: 0, estimate: 0, assumption: 0, placeholder: 0 };
    for (const pack of [company, country, industry]) {
      if (!pack?.confidence) continue;
      for (const k of CONFIDENCE_ORDER) sum[k] += pack.confidence[k];
    }
    return sum;
  }, [company, country, industry]);
  const totalFacts = CONFIDENCE_ORDER.reduce((n, k) => n + totals[k], 0);

  const ready = Boolean(company && country && industry && question.trim());
  const missing = !company ? "Pick a company" : !country ? "Pick a target country" : !industry ? "Pick an industry pack" : !question.trim() ? "State the strategic question" : null;

  const start = async () => {
    if (!company || !country || !industry) return;
    setStarting(true);
    setError(null);
    const contextRef: GameContextRef = { companyId: company.id, countryCode: country.countryCode, industryId: industry.industryId };
    try {
      const seedValue = /^\d+$/.test(seed.trim()) ? Number(seed.trim()) : seed.trim() || 42;
      const result = await api.newGame({ context: contextRef, seed: seedValue, strategicQuestion: question.trim() });
      dispatch({ type: "game/started", contextRef, result });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStarting(false);
    }
  };

  const saved = state.game;

  return (
    <div className="grid12 start">
      <div className="span-7 start__main">
        <header className="start__head">
          <h1>Set up the war game</h1>
          <p>Choose whose decision this is and where it plays out. The data packs supply everything else, each fact marked with its source and how firm it is.</p>
        </header>

        {saved && (
          <Notice
            title="A game is in progress"
            action={
              <Button size="sm" iconRight="arrow-right" onClick={() => dispatch({ type: "screen/set", screen: Object.keys(saved.tree.nodes).length > 1 || saved.pendingMove ? "war-room" : "briefing" })}>
                Resume
              </Button>
            }
          >
            {saved.context.company.identity.name} entering {saved.context.country.name}, round {currentNode(saved).round}. Starting a new briefing replaces it.
          </Notice>
        )}

        {catalog.status === "loading" && (
          <div className="pick__list">
            <Skeleton label="LOADING DATA PACKS" rows={4} />
          </div>
        )}

        {catalog.status === "error" && (
          <Notice tone="error" title="The data packs could not be loaded" action={<Button size="sm" icon="reset" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>
            {catalog.message}
          </Notice>
        )}

        {data && (
          <>
            <PickList
              legend="Company"
              hint="The company database: entered by the company itself."
              items={data.companies}
              selected={companyId}
              onSelect={setCompanyId}
              detail={(c) => c.summary}
              footer={
                <div className="pick__row pick__row--stub" aria-disabled="true">
                  <span className="pick__mark pick__mark--icon" aria-hidden="true">
                    <Icon name="upload" size={12} />
                  </span>
                  <span className="pick__main">
                    <span className="pick__name">Upload a company JSON</span>
                    <span className="pick__desc">Validated against the company schema before it is used. Not available in this build yet.</span>
                  </span>
                  <span className="pick__meta">
                    <Button size="sm" icon="lock" disabled>
                      Choose file
                    </Button>
                  </span>
                </div>
              }
            />

            <PickList
              legend="Target country"
              hint="The country database: the same for every company."
              items={data.countries}
              selected={country?.id ?? null}
              onSelect={(id) => setCountryCode(data.countries.find((c) => c.id === id)?.countryCode ?? null)}
              detail={(c) => `${c.countryCode}${c.currency ? ` · ${c.currency}` : ""}`}
            />

            <PickList
              legend="Industry pack"
              hint={country ? `Competitors, customers, base rates and model parameters for ${country.name}.` : "Pick a country first."}
              items={country?.industries ?? []}
              selected={industry?.id ?? null}
              onSelect={(id) => setIndustryId(country?.industries.find((i) => i.id === id)?.industryId ?? null)}
            />
          </>
        )}
      </div>

      <div className="span-5 start__side">
        <Panel
          title="World State 0"
          meta={
            <span className="mono">
              {totalFacts > 0 ? `${totalFacts} FACTS` : "NO PACKS SELECTED"}
            </span>
          }
        >
          <div className="manifest">
            <div className="field">
              <label className="micro" htmlFor={questionId}>
                Primary strategic question
              </label>
              <textarea
                id={questionId}
                className="textarea manifest__question"
                rows={2}
                value={question}
                onChange={(e) => (setQuestion(e.target.value), setQuestionEdited(true))}
                placeholder="How should the company enter this market?"
              />
              <p className="field__help">Every agent receives this question with the world state.</p>
            </div>

            <dl className="manifest__rows">
              <div>
                <MicroLabel as="dt">Company</MicroLabel>
                <dd>{company?.name ?? <span className="muted">Not selected</span>}</dd>
              </div>
              <div>
                <MicroLabel as="dt">Market</MicroLabel>
                <dd>{country ? `${country.name}${industry ? `, ${industry.name.toLowerCase()}` : ""}` : <span className="muted">Not selected</span>}</dd>
              </div>
              <div>
                <MicroLabel as="dt">
                  <label htmlFor={seedId}>Seed</label>
                </MicroLabel>
                <dd className="manifest__seed">
                  <input id={seedId} className="input input--num" value={seed} onChange={(e) => setSeed(e.target.value)} spellCheck={false} autoComplete="off" />
                  <span className="field__help">The same seed and decisions replay the same game.</span>
                </dd>
              </div>
            </dl>

            <div className="manifest__conf">
              <MicroLabel>Data confidence of the selected packs</MicroLabel>
              {totalFacts > 0 ? <ConfidenceBar counts={totals} /> : <p className="field__help">Select packs to see how much of their data is verified.</p>}
              <ul className="provlist">
                {PROVENANCE_ORDER.map((p) => (
                  <li key={p}>
                    <ProvTag provenance={p} />
                    <span>{PROVENANCE_HELP[p]}</span>
                  </li>
                ))}
              </ul>
            </div>

            {error && (
              <Notice tone="error" title="The briefing could not be started">
                {error} Check the selection and try again.
              </Notice>
            )}

            <div className="manifest__cta">
              <Button variant="primary" size="lg" block iconRight="arrow-right" disabled={!ready} loading={starting} loadingLabel="BUILDING WORLD STATE 0" onClick={start}>
                Start briefing
              </Button>
              <p className="field__help manifest__cta-note">{missing ?? "Builds World State 0 from the three packs. No decision is made yet."}</p>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
