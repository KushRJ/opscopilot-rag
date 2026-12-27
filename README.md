# OpsCopilot RAG — document Q&A that runs entirely in your browser

A zero-cost, static **retrieval-augmented generation (RAG) pattern demo** by
[Kush Jain](https://kushrj.github.io) (Data Scientist — production GenAI:
RAG SOP Q&A with 400% faster retrieval, LLM ticket triage, e-commerce chatbot).

Ask questions over the bundled **fictional** Northwind Logistics SOPs
(refunds & escalations, shipment exceptions) and rate card — or add your own
`.txt` / `.md` / `.csv` documents. Answers are extractive, cite the exact
source chunk, carry a confidence score, and **refuse** when the documents
don't cover the question.

> **Honest labelling:** this static demo uses **BM25 keyword retrieval — it
> runs 100% in your browser, with no LLM and no API keys.** That is a
> deliberate constraint (zero hosting cost, zero keys, total privacy), not a
> claim that BM25 is the production technique. The production upgrade path is
> documented below.

**Live demo:** deployed via GitHub Pages from this repository —
[github.com/KushRJ/opscopilot-rag](https://github.com/KushRJ/opscopilot-rag)

## Problem

Support and operations teams answer the same policy questions all day:
*"Can I approve this ₹7,500 refund?"*, *"When is a shipment declared lost?"*,
*"What does Express to Zone B cost for 2 kg?"* The answers live in SOPs and
rate cards. A generic chatbot that guesses is worse than useless here —
prices and approval limits must be exact, every claim must be traceable to a
source, and "not in the documents" must be a valid answer.

## Features

- **Bundled corpus indexed on load** — two SOPs + a 12-row rate card
  (32 chunks), embedded as a JS module so there is no fetch and it even
  works from `file://`.
- **Bring your own documents** — file picker (multiple files) or paste text;
  client-side chunking (heading/section-aware for Markdown, statement-level
  for bullets, one chunk per CSV row) and BM25 indexing.
- **Grounded, cited answers** — every answer quotes its retrieved chunks
  with document name, section and chunk number.
- **Exact rate-card lookup** — pricing questions are parsed for
  service / zone / weight and answered from the table, never by retrieval
  guessing (e.g. Express, 2 kg, Zone B → **₹299**, 2–3 days). Out-of-slab
  weights are refused rather than extrapolated; missing details trigger a
  clarification prompt.
- **Refund approval-matrix reasoning** — amounts are checked against the
  SOP thresholds (agent ≤ ₹5,000, supervisor ≤ ₹25,000, Operations Manager
  above), including the photo-evidence rule for damaged parcels.
- **Refusal below threshold** — if the top BM25 score or query-term coverage
  is too low, the app says *"not covered"* instead of hallucinating.
- **Confidence score** per answer, with the method used
  (rate-card lookup / refund matrix / BM25 extractive / refusal).
- **Evaluation panel** — runs 11 bundled test questions (pricing, refund
  matrix, SOP facts, and two that *should* be refused) against the current
  index and reports the retrieval hit-rate (11/11 with the bundled corpus).
  Remove a document and re-run to watch it drop.
- **Document management** — chunk counts per document, remove document,
  restore bundled SOPs, clear chat, suggested questions.
- **Accessible & responsive** — semantic HTML, labelled controls,
  `aria-live` chat log, visible focus styles, keyboard-friendly, mobile
  layout, reduced-motion support.
- **Private by construction** — no accounts, no trackers, no network calls,
  no external CDNs/fonts/APIs. Documents you add never leave your tab.

## Architecture

Pure static site: vanilla HTML/CSS/JS ES modules, no build step. Core logic
is a pure module (`js/rag-core.js`) with no DOM access, unit-tested in Node;
`js/app.js` is only DOM wiring.

```mermaid
flowchart TD
    subgraph Browser["Browser (everything runs client-side)"]
        UI["index.html + css/styles.css<br/>chat UI · document list · eval panel"]
        APP["js/app.js<br/>DOM wiring, validation, rendering"]
        DATA["js/sample-data.js<br/>bundled fictional SOPs + rate card<br/>suggested & eval questions"]
        subgraph Core["js/rag-core.js (pure, unit-tested)"]
            CHUNK["Chunking<br/>headings · bullets · CSV rows"]
            INDEX["BM25 index<br/>+ phrase bonus"]
            RATE["Exact rate-card lookup<br/>service / zone / weight"]
            REFUND["Refund-matrix lookup"]
            ANSWER["Answer composer<br/>citations · confidence · refusal"]
            EVAL["Evaluator<br/>hit-rate over test set"]
        end
        UI --> APP
        DATA --> APP
        APP --> CHUNK --> INDEX
        APP --> ANSWER
        ANSWER --> RATE
        ANSWER --> REFUND
        ANSWER --> INDEX
        APP --> EVAL --> ANSWER
    end
    USER["User documents (.txt/.md/.csv)<br/>file picker or paste — never uploaded"] --> APP
```

### How answering works

1. **Rate lookup first** — complete pricing questions hit the rate-card
   table exactly; partial ones ask for the missing detail.
2. **Refund matrix** — refund questions with an amount are reasoned against
   the SOP thresholds, cited to the retrieved SOP chunks.
3. **BM25 extractive answer** — top chunks are quoted with citations.
   Ranking is BM25 (k1 = 1.5, b = 0.75) plus a small adjacent-phrase bonus
   (so *"Priority 1"* + *"first response"* beats the Priority 3 chunk).
4. **Refusal** — top score < 1.2 or query-term coverage < 50% ⇒
   *"not covered in the documents"* with no citations.

## Run locally

No dependencies, no build:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

(Opening `index.html` directly also works — sample data is embedded, not
fetched — but a local server matches production behaviour.)

## Tests

Unit tests cover chunking, tokenisation, CSV parsing, BM25 ranking,
citation presence, refusal on unsupported questions, exact rate lookup
(including slab boundaries and grams), the refund matrix, document
add/remove, input validation, and the bundled evaluation hit-rate:

```bash
node --test
```

Requires Node 20+ (built-in test runner; zero npm dependencies). CI runs the
same command on every push and pull request.

## Deployment (GitHub Pages)

`.github/workflows/pages.yml` deploys the repository root to GitHub Pages on
every push to `main` using `actions/upload-pages-artifact` +
`actions/deploy-pages` (with `pages: write` and `id-token: write`
permissions and the `github-pages` environment). To enable: repository
**Settings → Pages → Source: GitHub Actions**. Hosting cost: ₹0.

## Privacy

Everything is client-side. The page makes no network requests beyond loading
its own static files; documents you add and questions you ask are processed
in memory in your tab and discarded when you close it. There are no cookies,
analytics or third-party resources.

## Honest technique & production upgrade path

What this demo is: **BM25 retrieval + extractive answers + rule-based exact
lookups**, chosen so a portfolio demo can run free, offline and privately.

What the production version of this pattern looks like (and what Kush has
built professionally):

| Layer | This demo | Production upgrade |
|---|---|---|
| Chunking | Headings / bullets / CSV rows | Structure-aware chunking with metadata (doc, section, version, ACLs) |
| Retrieval | BM25 keyword index in memory | Embeddings + hybrid search in **Azure AI Search** (vector + BM25 + semantic reranking) |
| Orchestration | Hand-rolled pure JS module | **LangChain** / LangGraph pipelines with tracing |
| Generation | Extractive quotes | Hosted LLM generating *only* from retrieved chunks, with inline citations |
| Guardrails | Score/coverage refusal threshold | Groundedness checks, PII filters, prompt-injection defence |
| Evaluation | 11 bundled questions, hit-rate | Golden datasets, retrieval recall@k, answer faithfulness scoring in CI |
| Serving | GitHub Pages (static) | Authenticated API, per-tenant indexes, audit logging |

The invariants stay the same at both scales: **cite sources, look up exact
figures in tables instead of generating them, and refuse when retrieval is
weak.**

## Roadmap

- [ ] Optional in-browser embeddings (small ONNX model) with hybrid BM25 + vector ranking
- [ ] Highlight matched terms inside cited chunks
- [ ] Export/import index as JSON for sharing a corpus
- [ ] Per-document enable/disable toggles for A/B evaluation runs
- [ ] More eval cases, including adversarial near-miss questions

## Licence

MIT © 2026 Kush Jain. All Northwind Logistics names, SOPs and prices are
fictional demo data.
