// ResearchProvider implementations: a mock that answers from the country pack analogies
// and the industry pack base rates, and a Firecrawl stub (live research is a stretch goal).
import type { Env, Evidence, GameContext, ResearchProvider } from "../types";

const STOP = new Set(["the", "and", "for", "with", "that", "this", "from", "what", "how", "are", "will", "into", "about", "entry", "enter", "market"]);

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOP.has(t));
}

/**
 * Mock research: ranks analogies and base rates by keyword overlap with the query and
 * returns them as Evidence. Deterministic; no network. Returns at most `limit` rows.
 */
export function createMockResearchProvider(ctx: GameContext, limit = 4): ResearchProvider {
  const rows: { evidence: Evidence; words: Set<string> }[] = [];

  for (const a of ctx.country.analogies) {
    const text = [a.entrant, a.sector, a.origin.value, a.entryMode.value, a.whatHappened.value, a.incumbentReaction.value, ...a.lessons.value].join(" ");
    rows.push({
      evidence: { kind: "analogy", ref: a.id, confidence: a.whatHappened.confidence, note: `${a.entrant} (${a.sector}): ${a.incumbentReaction.value}` },
      words: new Set(tokens(text)),
    });
  }
  for (const b of ctx.industry.baseRates) {
    rows.push({
      evidence: { kind: "data", ref: b.id, confidence: b.rate.confidence, note: `${b.description}: ${b.rate.value}` },
      words: new Set(tokens(`${b.description} ${b.reactionType}`)),
    });
  }

  return {
    async search(query: string): Promise<Evidence[]> {
      const q = tokens(query);
      const scored = rows
        .map((r, i) => ({ r, i, score: q.reduce((n, t) => n + (r.words.has(t) ? 1 : 0), 0) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .slice(0, limit)
        .map((x) => structuredClone(x.r.evidence));
      if (scored.length > 0) return scored;
      return [{ kind: "assumption", ref: "no-matching-evidence", confidence: "placeholder", note: `No analogy or base rate matched "${query}"; treat any claim as an assumption.` }];
    },
  };
}

/**
 * Firecrawl-backed research (stub). Without FIRECRAWL_API_KEY it throws "not implemented"
 * on every search; with a key it still returns no evidence until the integration is built.
 */
export function createFirecrawlResearchProvider(env: Env): ResearchProvider {
  const key = env.FIRECRAWL_API_KEY;
  return {
    async search(query: string): Promise<Evidence[]> {
      if (!key) throw new Error(`FirecrawlResearchProvider: not implemented (set FIRECRAWL_API_KEY to enable the stub). Query: "${query}"`);
      // TODO(stretch): call Firecrawl search/scrape and map pages to Evidence rows.
      return [];
    },
  };
}

/**
 * Picks the provider for the environment: Firecrawl (with mock fallback on error) when a key
 * is set, otherwise the mock.
 */
export function createResearchProvider(ctx: GameContext, env: Env = {}): ResearchProvider {
  const mock = createMockResearchProvider(ctx);
  if (!env.FIRECRAWL_API_KEY) return mock;
  const live = createFirecrawlResearchProvider(env);
  return {
    async search(query) {
      try {
        const found = await live.search(query);
        return found.length > 0 ? found : await mock.search(query);
      } catch {
        return mock.search(query);
      }
    },
  };
}
