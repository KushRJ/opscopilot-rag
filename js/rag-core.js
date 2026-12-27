/**
 * rag-core.js — pure, dependency-free retrieval logic for OpsCopilot RAG.
 *
 * No DOM, no network, no storage: everything here is unit-testable in Node
 * (`node --test`) and runs unchanged in the browser as an ES module.
 *
 * Technique (honest label): BM25 keyword retrieval over client-side chunks
 * with extractive, cited answers. There is no LLM and no embedding model in
 * this static demo — see README.md for the production upgrade path.
 */

export const STOPWORDS = new Set(
  ("the a an and or of to in for on is are can i my me we you it this that " +
    "with from at by be do does what how when where who which if then than " +
    "should would could will shall may might must have has had not no yes " +
    "please tell give get got").split(" "),
);

export const MAX_DOC_CHARS = 500_000;
export const MAX_QUESTION_CHARS = 2_000;
export const REFUSAL_TEXT =
  "That's not covered in the documents I have access to, so I can't answer " +
  "it reliably. Try asking about refunds, escalations, shipment exceptions, " +
  "delivery rates, or add a document that covers it.";

/** Lowercase alphanumeric tokenisation with stopword removal. */
export function tokenize(text) {
  if (typeof text !== "string") return [];
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    // Keep single digits: "Priority 1" vs "Priority 2" hinges on them.
    (t) => (t.length > 1 || /^\d$/.test(t)) && !STOPWORDS.has(t),
  );
}

let chunkSeq = 0;

/**
 * Split a document into retrievable chunks.
 * - Markdown headings (#..###) set the current section label.
 * - Bullet lines and short paragraphs become their own chunks (SOP-style
 *   documents answer best at statement level).
 * - Long paragraphs are windowed (~600 chars, ~80 char overlap) on
 *   sentence boundaries where possible.
 * CSV text is handled row-by-row by chunkCsvDocument instead.
 */
export function chunkDocument(docId, docName, text, { maxChars = 600, overlap = 80 } = {}) {
  const chunks = [];
  if (typeof text !== "string" || !text.trim()) return chunks;
  let section = "Introduction";

  const push = (raw) => {
    const clean = raw.replace(/\s+/g, " ").trim();
    if (clean.length < 12) return;
    chunks.push({
      id: `${docId}#${chunks.length}`,
      docId,
      docName,
      section,
      index: chunks.length,
      text: clean,
      tokens: tokenize(`${section} ${clean}`),
      seq: chunkSeq++,
    });
  };

  const pushLong = (paragraph) => {
    if (paragraph.length <= maxChars) return push(paragraph);
    const sentences = paragraph.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) ?? [paragraph];
    let window = "";
    for (const sentence of sentences) {
      if (window && window.length + sentence.length > maxChars) {
        push(window);
        window = window.slice(-overlap) + " " + sentence.trim();
      } else {
        window = window ? `${window} ${sentence.trim()}` : sentence.trim();
      }
      while (window.length > maxChars * 1.5) {
        push(window.slice(0, maxChars));
        window = window.slice(maxChars - overlap);
      }
    }
    if (window.trim()) push(window);
  };

  for (const block of text.split(/\n(?=#{1,3}\s)/)) {
    const lines = block.split(/\r?\n/);
    let paragraph = [];
    const flush = () => {
      if (paragraph.length) pushLong(paragraph.join(" "));
      paragraph = [];
    };
    for (const rawLine of lines) {
      const line = rawLine.trim();
      const heading = line.match(/^#{1,3}\s+(.*)$/);
      if (heading) {
        flush();
        section = heading[1].replace(/\s+/g, " ").trim() || section;
      } else if (/^[-*•]\s+/.test(line)) {
        flush();
        pushLong(line.replace(/^[-*•]\s+/, ""));
      } else if (!line) {
        flush();
      } else {
        paragraph.push(line);
      }
    }
    flush();
  }
  return chunks;
}

/** Minimal CSV parser (handles quoted fields and embedded commas). */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  const src = String(text ?? "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  if (rows.length < 2) return { headers: rows[0] ?? [], records: [] };
  const headers = rows[0].map((h) => h.trim());
  const records = rows.slice(1).map((r) =>
    Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])),
  );
  return { headers, records };
}

/** Turn a generic CSV into one chunk per row: "header: value; …". */
export function chunkCsvDocument(docId, docName, text) {
  const { headers, records } = parseCsv(text);
  return records.map((record, i) => {
    const body = headers.map((h) => `${h}: ${record[h]}`).join("; ");
    return {
      id: `${docId}#${i}`,
      docId,
      docName,
      section: `Row ${i + 2}`,
      index: i,
      text: body,
      tokens: tokenize(body),
      seq: chunkSeq++,
    };
  }).filter((c) => c.text.length >= 12);
}

/** Parse the bundled rate-card CSV into structured rows. */
export function parseRateCard(csvText) {
  const { records } = parseCsv(csvText);
  return records
    .map((r) => {
      const slab = String(r.weight_slab ?? "").match(/([\d.]+)\s*-\s*([\d.]+)/);
      if (!r.service || !r.zone || !slab) return null;
      return {
        service: r.service,
        zone: r.zone,
        weightSlab: r.weight_slab,
        minKg: Number(slab[1]),
        maxKg: Number(slab[2]),
        priceInr: Number(r.price_inr),
        deliveryDays: r.delivery_days,
      };
    })
    .filter(Boolean);
}

/** Rate-card rows as retrievable, citable chunks. */
export function rateCardChunks(docId, docName, rows) {
  return rows.map((r, i) => {
    const text =
      `${r.service} delivery to ${r.zone} for ${r.weightSlab} costs ` +
      `₹${r.priceInr} and takes ${r.deliveryDays} days.`;
    return {
      id: `${docId}#${i}`,
      docId,
      docName,
      section: `${r.service} / ${r.zone} / ${r.weightSlab}`,
      index: i,
      text,
      tokens: tokenize(text),
      seq: chunkSeq++,
    };
  });
}

/** BM25 index over chunks, grouped by document so docs can be removed. */
export class BM25Index {
  constructor({ k1 = 1.5, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.documents = new Map(); // docId -> { id, name, chunks }
    this._rebuildStats();
  }

  _rebuildStats() {
    this.chunks = [...this.documents.values()].flatMap((d) => d.chunks);
    this.docFreq = new Map();
    for (const chunk of this.chunks) {
      for (const term of new Set(chunk.tokens)) {
        this.docFreq.set(term, (this.docFreq.get(term) ?? 0) + 1);
      }
    }
    this.avgLen = this.chunks.length
      ? this.chunks.reduce((sum, c) => sum + c.tokens.length, 0) / this.chunks.length
      : 0;
  }

  addDocument(docId, docName, chunks) {
    if (!docId || !Array.isArray(chunks) || chunks.length === 0) {
      throw new Error("Document produced no indexable chunks. Check it contains readable text.");
    }
    this.documents.set(docId, { id: docId, name: docName, chunks });
    this._rebuildStats();
    return chunks.length;
  }

  addTextDocument(docId, docName, text) {
    const chunks = /\.csv$/i.test(docName)
      ? chunkCsvDocument(docId, docName, text)
      : chunkDocument(docId, docName, text);
    return this.addDocument(docId, docName, chunks);
  }

  removeDocument(docId) {
    const existed = this.documents.delete(docId);
    if (existed) this._rebuildStats();
    return existed;
  }

  clear() {
    this.documents.clear();
    this._rebuildStats();
  }

  listDocuments() {
    return [...this.documents.values()].map((d) => ({
      id: d.id,
      name: d.name,
      chunkCount: d.chunks.length,
    }));
  }

  get chunkCount() {
    return this.chunks.length;
  }

  /** Ranked BM25 search. Returns [{ chunk, score }] with score > 0. */
  search(query, k = 4) {
    const terms = tokenize(query);
    if (!terms.length || !this.chunks.length) return [];
    const n = this.chunks.length;
    const scored = [];
    for (const chunk of this.chunks) {
      const tf = new Map();
      for (const t of chunk.tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      let score = 0;
      for (const term of terms) {
        const freq = tf.get(term);
        if (!freq) continue;
        const df = this.docFreq.get(term) ?? 0;
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        const denom = freq + this.k1 * (1 - this.b + (this.b * chunk.tokens.length) / (this.avgLen || 1));
        score += (idf * freq * (this.k1 + 1)) / denom;
      }
      // Phrase bonus: adjacent query bigrams ("priority 1", "first
      // response") are a strong relevance signal BM25 alone misses.
      if (score > 0 && terms.length > 1) {
        const chunkBigrams = new Set();
        for (let i = 0; i + 1 < chunk.tokens.length; i++) {
          chunkBigrams.add(`${chunk.tokens[i]} ${chunk.tokens[i + 1]}`);
        }
        for (let i = 0; i + 1 < terms.length; i++) {
          if (chunkBigrams.has(`${terms[i]} ${terms[i + 1]}`)) score += 0.9;
        }
      }
      if (score > 0) scored.push({ chunk, score });
    }
    scored.sort((a, b2) => b2.score - a.score || a.chunk.seq - b2.chunk.seq);
    return scored.slice(0, k);
  }

  /** Fraction of distinct query terms present anywhere in the corpus. */
  termCoverage(query) {
    const terms = new Set(tokenize(query));
    if (!terms.size) return 0;
    let covered = 0;
    for (const t of terms) if (this.docFreq.has(t)) covered++;
    return covered / terms.size;
  }
}

/** Extract service / zone / weight from a pricing question, if present. */
export function parseRateQuery(question) {
  const q = String(question ?? "");
  const service = q.match(/\b(express|standard)\b/i)?.[1];
  const zone = q.match(/\bzone\s*([ab])\b/i)?.[1];
  const kg = q.match(/(\d+(?:\.\d+)?)\s*kg\b/i)?.[1];
  const grams = kg ? null : q.match(/(\d+(?:\.\d+)?)\s*(?:g|grams?)\b/i)?.[1];
  const weightKg = kg ? Number(kg) : grams ? Number(grams) / 1000 : null;
  return {
    service: service ? service[0].toUpperCase() + service.slice(1).toLowerCase() : null,
    zone: zone ? `Zone ${zone.toUpperCase()}` : null,
    weightKg,
    isPricing:
      /\b(price|cost|charge|rate|how much|fee|tariff)\b/i.test(q) ||
      Boolean(service && (zone || weightKg !== null)),
  };
}

/**
 * Exact rate-card lookup — prices are never guessed by retrieval.
 * Returns null when the question is not a complete pricing query,
 * { found:false, ... } when parsed but outside every slab, else the row.
 */
export function lookupRate(rows, question) {
  const parsed = parseRateQuery(question);
  if (!parsed.service || !parsed.zone || parsed.weightKg === null) return null;
  const row = rows.find(
    (r) =>
      r.service.toLowerCase() === parsed.service.toLowerCase() &&
      r.zone.toLowerCase() === parsed.zone.toLowerCase() &&
      parsed.weightKg > r.minKg &&
      parsed.weightKg <= r.maxKg,
  );
  // The lightest slab starts at 0, so a parcel of exactly its lower bound
  // is impossible; weight must simply be positive and within the slab.
  if (!row && parsed.weightKg > 0) {
    const lightest = rows.find(
      (r) =>
        r.service.toLowerCase() === parsed.service.toLowerCase() &&
        r.zone.toLowerCase() === parsed.zone.toLowerCase() &&
        r.minKg === 0 &&
        parsed.weightKg <= r.maxKg,
    );
    if (lightest) return { found: true, ...parsed, row: lightest };
  }
  if (!row) return { found: false, ...parsed, row: null };
  return { found: true, ...parsed, row };
}

/**
 * Refund approval-matrix reasoning, grounded in the SOP thresholds.
 * Returns null unless the question names a refund amount.
 */
export function refundLookup(index, question) {
  const q = String(question ?? "");
  if (!/refund/i.test(q)) return null;
  const amountMatch = q.match(/₹\s*([\d,]+)/) ?? q.match(/\b([\d,]{4,})\b/);
  if (!amountMatch) return null;
  const amount = Number(amountMatch[1].replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  let who;
  if (amount <= 5000) who = "you can approve it yourself — agents may approve refunds up to ₹5,000";
  else if (amount <= 25000) who = "you cannot approve it yourself — refunds from ₹5,001 to ₹25,000 need a supervisor";
  else who = "it needs Operations Manager approval — that applies to refunds above ₹25,000";
  const extra = /damag/i.test(q)
    ? " For a damaged parcel, photo evidence must be uploaded to the ticket before approval at any amount."
    : "";
  const hits = index.search("refund approve supervisor operations manager photo evidence damaged", 3);
  return {
    answer: `For a ₹${amount.toLocaleString("en-IN")} refund, ${who}.${extra}`,
    hits,
  };
}

function toCitation({ chunk, score }) {
  return {
    docId: chunk.docId,
    docName: chunk.docName,
    section: chunk.section,
    chunkIndex: chunk.index,
    text: chunk.text,
    score: Number(score.toFixed(3)),
  };
}

/**
 * Answer a question: exact rate lookup first, then refund-matrix lookup,
 * then BM25 extractive answer with citations — or an explicit refusal
 * when retrieval is too weak to ground an answer.
 */
export function answerQuestion(index, question, { rateRows = [], rateDocId = "rate-card", rateDocName = "rate_card.csv", k = 4, minScore = 1.2, minCoverage = 0.5 } = {}) {
  const q = String(question ?? "").trim().slice(0, MAX_QUESTION_CHARS);
  if (!q) {
    return { answer: "Please ask a question about the indexed documents.", citations: [], confidence: 0, refused: true, method: "empty" };
  }
  if (index.chunkCount === 0) {
    return { answer: "No documents are indexed yet. Add a document or restore the bundled SOPs, then ask again.", citations: [], confidence: 0, refused: true, method: "no-documents" };
  }

  // 1) Exact rate-card lookup.
  const rate = lookupRate(rateRows, q);
  if (rate?.found) {
    const { row } = rate;
    const citationChunk = rateCardChunks(rateDocId, rateDocName, [row])[0];
    return {
      answer:
        `${row.service} delivery for a ${rate.weightKg} kg parcel to ${row.zone} ` +
        `costs ₹${row.priceInr} and takes ${row.deliveryDays} days ` +
        `(rate-card slab ${row.weightSlab}).`,
      citations: [toCitation({ chunk: citationChunk, score: 0 })],
      confidence: 1,
      refused: false,
      method: "rate-card-lookup",
    };
  }
  if (rate && !rate.found) {
    return {
      answer:
        `The rate card has no ${rate.service} slab covering ${rate.weightKg} kg to ${rate.zone} ` +
        `(slabs run up to 5 kg). That's not covered by the bundled rate card, so I can't quote a price.`,
      citations: [],
      confidence: 0.9,
      refused: true,
      method: "rate-card-lookup",
    };
  }
  const parsed = parseRateQuery(q);
  // Only clarify delivery-pricing questions — "how much does an address
  // change cost?" is an SOP question, not a rate-card query.
  const looksLikeDeliveryPricing =
    parsed.isPricing &&
    (parsed.service || parsed.zone || parsed.weightKg !== null ||
      /\b(delivery|shipping|parcel|rate card|tariff)\b/i.test(q));
  if (looksLikeDeliveryPricing && rateRows.length && (!parsed.service || !parsed.zone || parsed.weightKg === null)) {
    const missing = [
      !parsed.service && "service (Standard or Express)",
      !parsed.zone && "zone (Zone A or Zone B)",
      parsed.weightKg === null && "parcel weight in kg",
    ].filter(Boolean).join(", ");
    return {
      answer: `I can look that up exactly in the rate card — please specify the ${missing}. For example: "Express delivery charge for a 2 kg parcel to Zone B?"`,
      citations: [],
      confidence: 0.6,
      refused: false,
      method: "rate-card-clarify",
    };
  }

  // 2) Refund approval matrix.
  const refund = refundLookup(index, q);
  if (refund && refund.hits.length) {
    return {
      answer: refund.answer,
      citations: refund.hits.map(toCitation),
      confidence: 0.95,
      refused: false,
      method: "refund-matrix",
    };
  }

  // 3) BM25 extractive answer, or refusal below threshold.
  const hits = index.search(q, k);
  const coverage = index.termCoverage(q);
  if (!hits.length || hits[0].score < minScore || coverage < minCoverage) {
    return { answer: REFUSAL_TEXT, citations: [], confidence: Number((coverage * 0.4).toFixed(2)), refused: true, method: "bm25-refusal" };
  }
  const topScore = hits[0].score;
  const confidence = Math.min(0.98, Number((0.45 * coverage + 0.55 * (topScore / (topScore + 3))).toFixed(2)));
  return {
    answer: hits.slice(0, 2).map((h) => h.chunk.text).join(" "),
    citations: hits.map(toCitation),
    confidence,
    refused: false,
    method: "bm25-extractive",
  };
}

/**
 * Run bundled evaluation questions and report retrieval hit-rate.
 * A case hits when: refusal cases are refused; otherwise the answer is not
 * refused and (expectIncludes matches the answer OR a citation's docName
 * equals expectDoc).
 */
export function evaluate(index, cases, options = {}) {
  const results = cases.map((testCase) => {
    const result = answerQuestion(index, testCase.question, options);
    let hit;
    if (testCase.shouldRefuse) {
      hit = result.refused;
    } else if (result.refused) {
      hit = false;
    } else if (testCase.expectIncludes) {
      hit = result.answer.toLowerCase().includes(testCase.expectIncludes.toLowerCase());
    } else if (testCase.expectDoc) {
      hit = result.citations.some((c) => c.docName === testCase.expectDoc);
    } else {
      hit = result.citations.length > 0;
    }
    return { ...testCase, hit, answer: result.answer, refused: result.refused, method: result.method, confidence: result.confidence, citations: result.citations };
  });
  const hits = results.filter((r) => r.hit).length;
  return {
    results,
    total: results.length,
    hits,
    hitRate: results.length ? hits / results.length : 0,
  };
}

/** Validate a user-supplied document before indexing. Returns error string or null. */
export function validateDocumentInput(name, text) {
  if (!name || !String(name).trim()) return "Give the document a name first.";
  if (!/\.(txt|md|csv)$/i.test(String(name).trim())) {
    return "Only .txt, .md and .csv documents are supported.";
  }
  if (typeof text !== "string" || !text.trim()) return "That document is empty — nothing to index.";
  if (text.length > MAX_DOC_CHARS) {
    return `That document is too large for this in-browser demo (limit ${Math.round(MAX_DOC_CHARS / 1000)}k characters).`;
  }
  if (tokenize(text).length < 5) return "That document has too little readable text to index.";
  return null;
}
