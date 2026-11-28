# Viran · finding Finnish public purchases early

A supplier needs to know which buyer is preparing to buy its service, what evidence supports the lead, and whether there is still time to prepare. The [sponsor brief](briefs/viran.md) asks for repeatable ways to recognize demand before publication. It cites a 77-day median from call to contract start and says one in four EU contracts receives a single bid.

## Cybersecurity demo · Forssa

| Date | Available evidence | Interpretation |
| --- | --- | --- |
| 28 Aug 2026 | Forssa's water utility director recorded a €19,500 purchase from Learnpoint ICT Oy to define and prepare procurement of SOC/SIEM services for the city and water utility. [Decision record](https://www.viranhaltija.fi/paatos/42793/) | The small consultancy purchase names the intended buyers and future service. €19,500 is the preparation fee. The eventual contract value is unknown from this record. |
| 16 Oct 2026 | The joint procurement sought 24/7 security monitoring and log analysis, with Learnpoint acting as consultant. [Publication record](https://hankintavahti.com/h/59574/) · [Buyer's tender](https://tarjouspalvelu.fi/UX/TP/SiirryTarjouspyyntoon?p=40&tpId=631884) · [TED notice 718067-2026](https://ted.europa.eu/en/notice/-/detail/718067-2026) | This matches the earlier decision on buyer and service. There are 49 calendar days between the decision date and notice publication. The first public availability date of the preparatory decision still needs verification. |

**Demo sequence.** Hide the October notice. Give the system the August record and a supplier profile for managed security monitoring. Show a lead with both buyers, the expected service, the evidence passage and the preparation fee. A supplier could decide whether to assign a bid lead and monitor official market consultations. Reveal the October notice and show which details the system got right. For evaluation, freeze inputs at the prediction date and use later notices only to score the prediction.

**Repeatable Finnish searches.** Combine preparation terms (*määrittely*, *kilpailutuksen valmistelu*, *ulkopuolinen asiantuntija*) with service terms (*tietoturvavalvomo*, *kyberturvallisuus*, *SOC-palvelu*, *SIEM*). Two useful comparison cases:

- Vantaa–Kerava's investment plan identifies €1m for cybersecurity and data protection. This supports a watchlist entry. Service, timing of a notice and procurement route remain open. [County investment plan](https://vakehyva.cloudnc.fi/download/noname/%7B4a605795-47bb-4625-b454-b0758c714806%7D/56888)
- Kainuu purchased additional monitoring licences for an existing service. This is a useful test of whether the tool mistakes an expansion with an incumbent for a fresh open competition. [Kainuu decision](https://kainuunhyvinvointialue.cloudnc.fi/download/noname/%7Bd6b4a845-391b-439f-9b64-8cefcf915b62%7D/210622)

## Other Finnish indicators explored

| Signal | Real example | What to extract or verify |
| --- | --- | --- |
| Equipment replacement in a wellbeing services county budget (*uusinta*, *elinkaarivaihto*) | Pirkanmaa lists €2m for a surgical robot replacement in 2028 and €3.9m for two CT scanners in 2027. [Budget](https://pirha.cloudnc.fi/download/noname/%7Ba3766cca-b65d-42e0-b0ea-17037418aeda%7D/69878) | Compare plan versions for buyer, equipment, quantity, spending year and slippage. |
| Purchasing responsibility inside a building plan (*hankintavastuu*, *irtokalustus*) | Uusi Kannelkoti's movable furnishings have a €700,000 ceiling and the operator, Helsingin seniorisäätiö, owns the purchase. [Helsinki decision](https://paatokset.hel.fi/fi/asia/hel-2025-017160/1e0bc08c-14f3-ca3f-adf0-9be158c00001) | Find the organization buying the goods even when a different organization leads the construction project. |
| Contract option declined for one lot (*optiokautta ei oteta käyttöön*) | Helsinki extended parts of a transport-planning framework and declined the option for lot 7. [Decision](https://paatokset.hel.fi/fi/asia/hel-2025-014953) | Track by lot. Confirm continuing demand and how the buyer plans to cover it. |
| School relocation during renovation (*väistötilat*, *perusparannus*) | Pohjoismainen yhtenäiskoulu planned to relocate during June 2025–June 2027. [School project](https://paatokset.hel.fi/fi/asia/hel-2024-003765/15ac6a87-366e-4e9d-b26a-75d867f9d761?decision=333343c9-36e2-4f7b-96e4-cc420bad19de) | Moving out and moving back could trigger demand for transport, storage or IT relocation. Check existing frameworks. |
| State grant awarded to a named project (*myönnetyt avustukset*) | The ministry funded 15 larger sports-facility projects in April 2026, including a retrospective award. [Grant decision](https://valtioneuvosto.fi/-/1410845/liikuntapaikkojen-rakentamiseen-ja-avustamiseen-15-4-miljoonaa-euroa?languageId=fi_FI) | Match recipients with municipal project plans, filter retrospective funding and identify likely purchases. |

## Starter data and unresolved checks

Viran's sample contains 12,850 procurement procedures across 32 countries. 5,877 procedures include extracted documents. The sponsor separately cites a wider analysis of 13,406 TED calls and 1.1m awards with bid counts. The sample has two files, `notices.parquet` and `documents.parquet`. Record access required an approved, signed-in Hugging Face account when checked. **Cybersecurity coverage and Forssa's inclusion in the sample are unverified.** The challenge allows other public data. [Dataset](https://huggingface.co/datasets/viran-ai/win-before-the-tender-drops) · [Hilma](https://www.hankintailmoitukset.fi/en) · [TED Search API](https://docs.ted.europa.eu/api/latest/search.html)

With authorized access, search for 718067-2026, then find Finnish security notices by service terms and deduplicate at procedure level. For the demo, verify first publication of each early signal, link it to a later notice, and record false positives, including purchases fulfilled under existing agreements.
