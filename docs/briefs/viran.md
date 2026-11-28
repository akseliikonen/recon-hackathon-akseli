# Viran · Win before the tender drops

Source: Prompt Hack MCP, hackathon-05, retrieved 28 November 2026. Track prize: €1,000.

**Judging.** Viran looks for an original signal that can be found repeatedly, a dated case proving the signal was available before the tender, and an explanation of what triggered the lead. Its judging notes place the emphasis on the method and proof. The slides give the criteria on page 5. [Original sponsor slides](originals/viran-slides.pdf) · [Live track page](https://prompthack.aaltoes.com/hackathon-05/challenges/viran)

Find ways to see a public purchase coming before it is published.

## The problem
By the time a public tender is published, most of it is already decided. The spec was shaped months earlier, and one in four EU contracts gets a single bid.

- **77 days**: median time from a call for tenders to the contract start. Far too late to shape what is bought.
- **1 in 4**: EU contracts get a single bid. Incumbents renew uncontested.

The specification is written months earlier, by whoever talked to the buyer first. Everyone, Viran included, only sees the tender once it is public. Their customers need to see it before it exists.

Viran data: 13,406 TED calls for tenders and 1.1M TED awards with a bid count, Dec 2025 – Nov 2026.

## The challenge
Find ways to see a public purchase coming before it is published.

- **A new university building is going up**: it will need furniture, lab instruments and AV.
- **A weak incumbent's big contract ends next year**: the buyer has to tender it again.
- **Your angle**: or better, a way to find such angles again and again.

**Bonus:** how would a supplier use it to win?

## Data
Use any public data. If you want a head start, take [Viran's starter set on Hugging Face](https://huggingface.co/datasets/viran-ai/win-before-the-tender-drops).

- **12,850 tenders**: every notice of each procedure, from prior information to award, with winners and bid counts. 32 European countries.
- **5,877 with documents**: the extracted text of their tender documents (specifications, contract drafts, price forms, Q&A).
- **TED API**: all EU tenders above the thresholds, every year, no key: [api.ted.europa.eu](https://api.ted.europa.eu)

## About Viran
Viran is public tender intelligence for suppliers in 80+ countries. They help companies win public contracts.

- **Collect**: every tender from major platforms across 80+ countries.
- **Match**: each tender against what a company actually sells.
- **Qualify**: read the documents and check whether the company can win it.

## Resources
- [Challenge slides (PDF)](https://8vueunbji5lrxpfo.public.blob.vercel-storage.com/partners/hackathon-05/viran/Viran-challenge-slides-RV7GdJkzhBFWOqwKZez02TtWQNfiaH.pdf)
- [Starter dataset (Hugging Face)](https://huggingface.co/datasets/viran-ai/win-before-the-tender-drops)
- [viran.ai](https://viran.ai)
