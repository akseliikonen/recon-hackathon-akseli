// Writes JSON Schema files for the data packs (and a few shared shapes) to data/schemas/.
// Run: npm run schemas
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  CompanyProfileSchema,
  CountryPackSchema,
  EffectSchema,
  GameContextRefSchema,
  IndustryPackSchema,
  MoveSchema,
  WorldStateSchema,
} from "../src/engine/schemas";

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "schemas");

const targets: { file: string; title: string; schema: z.ZodType }[] = [
  { file: "country.schema.json", title: "Country pack (data/countries/<CC>/country.json)", schema: CountryPackSchema },
  { file: "industry.schema.json", title: "Industry pack (data/countries/<CC>/industries/<id>.json)", schema: IndustryPackSchema },
  { file: "company.schema.json", title: "Company profile (data/companies/<id>.json)", schema: CompanyProfileSchema },
  { file: "world-state.schema.json", title: "World state (one per tree node)", schema: WorldStateSchema },
  { file: "move.schema.json", title: "Move (decision language)", schema: MoveSchema },
  { file: "effect.schema.json", title: "Effect (whitelisted world change)", schema: EffectSchema },
  { file: "game-context-ref.schema.json", title: "Game context reference (API)", schema: GameContextRefSchema },
];

mkdirSync(outDir, { recursive: true });
for (const t of targets) {
  const json = z.toJSONSchema(t.schema, { target: "draft-2020-12", unrepresentable: "any" }) as Record<string, unknown>;
  const withTitle = { ...json, title: t.title };
  writeFileSync(join(outDir, t.file), JSON.stringify(withTitle, null, 2) + "\n");
  console.log(`wrote data/schemas/${t.file}`);
}
