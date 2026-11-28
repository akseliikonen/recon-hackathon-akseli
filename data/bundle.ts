// Statically imports every JSON pack so the bundle works in Node, Cloudflare Workers and the browser.
// To add a pack: add the JSON file and one import + one entry below (no engine change).
import type { DataBundle } from "../src/engine/data/providers";

import countryFI from "./countries/FI/country.json";
import autoRetailFI from "./countries/FI/industries/auto-retail.json";
import industrialSuppliesFI from "./countries/FI/industries/industrial-supplies.json";
import thansen from "./companies/thansen.json";
import genericNordicB2b from "./companies/generic-nordic-b2b.json";

export const bundle: DataBundle = {
  countries: {
    FI: {
      country: countryFI,
      industries: {
        "auto-retail": autoRetailFI,
        "industrial-supplies": industrialSuppliesFI,
      },
    },
  },
  companies: {
    thansen,
    "generic-nordic-b2b": genericNordicB2b,
  },
};

export default bundle;
