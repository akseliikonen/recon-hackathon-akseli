// Provenance + confidence on every fact (U1): pips, tags, values with a source tooltip, and the summary bar.
import type { ReactNode } from "react";
import type { Confidence, Fact, Provenance } from "../../engine/types";
import { CONFIDENCE_HELP, CONFIDENCE_ORDER, PROVENANCE_HELP, PROVENANCE_TAG, type FactCounts } from "../lib/facts";
import { cx } from "./primitives";
import { Tooltip } from "./Tooltip";

const PIP_COUNT: Record<Confidence, number> = { verified: 3, estimate: 2, assumption: 1, placeholder: 0 };

/** Three pips: how firm a number is. Placeholder = empty and amber. */
export function Pips({ confidence, label = true }: { confidence: Confidence; label?: boolean }) {
  const filled = PIP_COUNT[confidence];
  return (
    <span className={cx("pips", `pips--${confidence}`)} role={label ? "img" : undefined} aria-label={label ? `Confidence: ${confidence}` : undefined} aria-hidden={label ? undefined : true}>
      {[0, 1, 2].map((i) => (
        <span key={i} className={cx("pips__pip", i < filled && "is-on")} />
      ))}
    </span>
  );
}

/** U1 mono tag: FACT · USER · INFERRED · ASSUMED. */
export function ProvTag({ provenance }: { provenance: Provenance }) {
  return <span className={cx("tag", "mono", `tag--${provenance}`)}>{PROVENANCE_TAG[provenance]}</span>;
}

/** Confidence as a word tag (for legends and lists where pips alone are too terse). */
export function ConfTag({ confidence }: { confidence: Confidence }) {
  return (
    <span className={cx("conf", `conf--${confidence}`)}>
      <Pips confidence={confidence} label={false} />
      <span className="mono conf__word">{confidence.toUpperCase()}</span>
    </span>
  );
}

/** Provenance tag + confidence pips together. */
export function FactTag({ confidence, provenance }: { confidence: Confidence; provenance: Provenance }) {
  return (
    <span className="fact-tag">
      <ProvTag provenance={provenance} />
      <Pips confidence={confidence} />
    </span>
  );
}

export function FactTooltip({ fact, extra }: { fact: Pick<Fact<unknown>, "confidence" | "provenance" | "source" | "asOf" | "notes">; extra?: ReactNode }) {
  return (
    <div className="tt-fact">
      <div className="tt-fact__head">
        <ProvTag provenance={fact.provenance} />
        <ConfTag confidence={fact.confidence} />
      </div>
      <dl className="tt-fact__dl">
        <dt>Source</dt>
        <dd>{fact.source ?? "Not recorded"}</dd>
        {fact.asOf && (
          <>
            <dt>As of</dt>
            <dd className="mono">{fact.asOf}</dd>
          </>
        )}
      </dl>
      {fact.notes && <p className="tt-fact__note">{fact.notes}</p>}
      <p className="tt-fact__help">
        {PROVENANCE_HELP[fact.provenance]}. {CONFIDENCE_HELP[fact.confidence]}.
      </p>
      {extra}
    </div>
  );
}

interface FactValueProps<T> {
  fact: Fact<T>;
  /** Formats the raw value (defaults to String). */
  format?: (value: T) => ReactNode;
  /** "pips": value + pips (dense tables). "full": value + provenance tag + pips. "none": value only. */
  tag?: "pips" | "full" | "none";
  /** Numbers are mono; prose facts are not. */
  mono?: boolean;
  className?: string;
}

/** A value that always carries its confidence, and explains its source on hover or focus. */
export function FactValue<T>({ fact, format, tag = "pips", mono = true, className }: FactValueProps<T>) {
  return (
    <Tooltip content={<FactTooltip fact={fact} />} focusable className={cx("fact", `fact--${fact.confidence}`, className)}>
      <span className={cx("fact__v", mono && "mono")}>{format ? format(fact.value) : String(fact.value)}</span>
      {tag === "full" && <ProvTag provenance={fact.provenance} />}
      {tag !== "none" && <Pips confidence={fact.confidence} />}
    </Tooltip>
  );
}

const CONF_LABEL: Record<Confidence, string> = { verified: "verified", estimate: "estimate", assumption: "assumed", placeholder: "placeholder" };

/** Segmented bar: how much of a pack is verified, estimated, assumed or placeholder. */
export function ConfidenceBar({ counts, legend = true, compact = false }: { counts: FactCounts["confidence"]; legend?: boolean; compact?: boolean }) {
  const total = CONFIDENCE_ORDER.reduce((sum, k) => sum + counts[k], 0);
  if (total === 0) return null;
  const summary = CONFIDENCE_ORDER.map((k) => `${counts[k]} ${CONF_LABEL[k]}`).join(", ");
  return (
    <div className={cx("confbar", compact && "confbar--compact")}>
      <div className="confbar__track" role="img" aria-label={`Data confidence of ${total} facts: ${summary}`}>
        {CONFIDENCE_ORDER.map((k) => (counts[k] > 0 ? <span key={k} className={cx("confbar__seg", `confbar__seg--${k}`)} style={{ flexGrow: counts[k] }} /> : null))}
      </div>
      {legend && (
        <ul className="confbar__legend">
          {CONFIDENCE_ORDER.map((k) => (
            <li key={k} className={cx(counts[k] === 0 && "is-zero")}>
              <span className={cx("confbar__key", `confbar__seg--${k}`)} aria-hidden="true" />
              <span className="mono">{counts[k]}</span> {CONF_LABEL[k]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
