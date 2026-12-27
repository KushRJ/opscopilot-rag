import { test } from "node:test";
import assert from "node:assert/strict";

import {
  BM25Index,
  answerQuestion,
  chunkDocument,
  evaluate,
  lookupRate,
  parseCsv,
  parseRateCard,
  parseRateQuery,
  rateCardChunks,
  tokenize,
  validateDocumentInput,
} from "../js/rag-core.js";
import { EVAL_CASES, RATE_CARD_CSV, SAMPLE_DOCUMENTS } from "../js/sample-data.js";

function buildIndex() {
  const index = new BM25Index();
  const rateRows = parseRateCard(RATE_CARD_CSV);
  for (const doc of SAMPLE_DOCUMENTS) {
    if (doc.id === "rate-card") {
      index.addDocument(doc.id, doc.name, rateCardChunks(doc.id, doc.name, rateRows));
    } else {
      index.addTextDocument(doc.id, doc.name, doc.text);
    }
  }
  return { index, rateRows };
}

const ask = (index, rateRows, q) => answerQuestion(index, q, { rateRows });

test("tokenize lowercases, drops stopwords and single characters", () => {
  assert.deepEqual(tokenize("What is the Refund for a Damaged parcel?"), [
    "refund",
    "damaged",
    "parcel",
  ]);
  assert.deepEqual(tokenize(""), []);
  assert.deepEqual(tokenize(null), []);
});

test("chunking keeps markdown sections and bullet statements separate", () => {
  const chunks = chunkDocument("d1", "sop.md", SAMPLE_DOCUMENTS[0].text);
  assert.ok(chunks.length >= 10);
  const approval = chunks.find((c) => c.text.includes("up to ₹5,000"));
  assert.ok(approval, "approval-matrix chunk exists");
  assert.match(approval.section, /Refund approval matrix/);
  assert.equal(approval.docName, "sop.md");
  assert.ok(chunks.every((c) => c.tokens.length > 0));
});

test("chunking windows long paragraphs and skips empty documents", () => {
  const long = "word ".repeat(400).trim() + ".";
  const chunks = chunkDocument("d2", "long.txt", long, { maxChars: 200, overlap: 20 });
  assert.ok(chunks.length > 1);
  assert.deepEqual(chunkDocument("d3", "empty.txt", "   \n\n"), []);
});

test("parseCsv handles quoted fields with commas", () => {
  const { headers, records } = parseCsv('name,note\n"Acme, Inc","paid, in full"\n');
  assert.deepEqual(headers, ["name", "note"]);
  assert.equal(records[0].name, "Acme, Inc");
  assert.equal(records[0].note, "paid, in full");
});

test("BM25 ranks the most relevant chunk first", () => {
  const { index } = buildIndex();
  const hits = index.search("shipment declared lost tracking scan days", 3);
  assert.ok(hits.length >= 1);
  assert.match(hits[0].chunk.text, /declared lost/);
  assert.ok(hits[0].score >= hits[hits.length - 1].score);
});

test("answers carry citations with document name, section and chunk index", () => {
  const { index, rateRows } = buildIndex();
  const result = ask(index, rateRows, "When is a shipment declared lost?");
  assert.equal(result.refused, false);
  assert.ok(result.citations.length >= 1);
  for (const citation of result.citations) {
    assert.ok(citation.docName);
    assert.ok(citation.section);
    assert.equal(typeof citation.chunkIndex, "number");
    assert.ok(citation.text.length > 0);
  }
  assert.ok(result.confidence > 0 && result.confidence <= 1);
});

test("unsupported questions are refused, not hallucinated", () => {
  const { index, rateRows } = buildIndex();
  for (const q of ["What's the CEO's home address?", "What is the weather on Mars?"]) {
    const result = ask(index, rateRows, q);
    assert.equal(result.refused, true, q);
    assert.match(result.answer, /not covered/i);
    assert.deepEqual(result.citations, []);
  }
});

test("empty question and empty index fail gracefully", () => {
  const { index, rateRows } = buildIndex();
  assert.equal(ask(index, rateRows, "  ").refused, true);
  const empty = new BM25Index();
  const result = answerQuestion(empty, "refund policy?", { rateRows });
  assert.equal(result.refused, true);
  assert.match(result.answer, /No documents are indexed/);
});

test("rate lookup: Express 2 kg Zone B is exactly ₹299", () => {
  const rateRows = parseRateCard(RATE_CARD_CSV);
  const hit = lookupRate(rateRows, "What's the express delivery charge for a 2 kg parcel to Zone B?");
  assert.equal(hit.found, true);
  assert.equal(hit.row.priceInr, 299);
  assert.equal(hit.row.deliveryDays, "2-3");
});

test("rate lookup respects slab boundaries and grams", () => {
  const rateRows = parseRateCard(RATE_CARD_CSV);
  assert.equal(lookupRate(rateRows, "Standard price 1 kg Zone A").row.priceInr, 79);
  assert.equal(lookupRate(rateRows, "Standard price 1.01 kg Zone A").row.priceInr, 129);
  assert.equal(lookupRate(rateRows, "Express cost 500g Zone B").row.priceInr, 199);
  assert.equal(lookupRate(rateRows, "Express cost 9 kg Zone B").found, false);
  assert.equal(lookupRate(rateRows, "How much is delivery?"), null);
});

test("parseRateQuery extracts service, zone and weight", () => {
  assert.deepEqual(parseRateQuery("standard rate for 3.5kg to zone a"), {
    service: "Standard",
    zone: "Zone A",
    weightKg: 3.5,
    isPricing: true,
  });
});

test("pricing answer cites the rate card and never guesses out-of-slab prices", () => {
  const { index, rateRows } = buildIndex();
  const ok = ask(index, rateRows, "Express delivery charge for a 2 kg parcel to Zone B?");
  assert.match(ok.answer, /₹299/);
  assert.equal(ok.citations[0].docName, "rate_card.csv");
  assert.equal(ok.method, "rate-card-lookup");

  const outOfSlab = ask(index, rateRows, "Express delivery charge for a 9 kg parcel to Zone B?");
  assert.equal(outOfSlab.refused, true);
  assert.doesNotMatch(outOfSlab.answer, /₹\d/);

  const partial = ask(index, rateRows, "How much does Express delivery cost?");
  assert.match(partial.answer, /please specify/);
});

test("refund matrix: ₹7,500 damaged parcel needs a supervisor plus photo evidence", () => {
  const { index, rateRows } = buildIndex();
  const result = ask(index, rateRows, "A customer wants a refund of ₹7,500 for a damaged parcel. Can I approve it myself?");
  assert.match(result.answer, /supervisor/);
  assert.match(result.answer, /photo evidence/);
  assert.ok(result.citations.length >= 1);
});

test("documents can be added and removed, changing retrieval", () => {
  const { index } = buildIndex();
  const before = index.chunkCount;
  index.addTextDocument("custom", "returns.txt", "# Returns\n- Customers may return unopened widgets within 30 days for store credit.");
  assert.ok(index.chunkCount > before);
  assert.match(index.search("return unopened widgets store credit")[0].chunk.text, /30 days/);
  assert.equal(index.removeDocument("custom"), true);
  assert.equal(index.chunkCount, before);
  assert.equal(index.removeDocument("custom"), false);
});

test("validateDocumentInput rejects bad extensions, empty and oversized docs", () => {
  assert.match(validateDocumentInput("evil.pdf", "plenty of readable text here"), /Only \.txt/);
  assert.match(validateDocumentInput("a.txt", "   "), /empty/);
  assert.match(validateDocumentInput("a.txt", "x".repeat(500_001)), /too large/);
  assert.equal(validateDocumentInput("a.md", "# Title\n- Some readable policy text."), null);
});

test("bundled evaluation set has ≥8 cases and a high hit-rate", () => {
  const { index, rateRows } = buildIndex();
  assert.ok(EVAL_CASES.length >= 8);
  const report = evaluate(index, EVAL_CASES, { rateRows });
  assert.equal(report.total, EVAL_CASES.length);
  assert.ok(
    report.hitRate >= 0.9,
    `hit-rate ${report.hits}/${report.total}; misses: ${report.results.filter((r) => !r.hit).map((r) => r.question).join(" | ")}`,
  );
});
