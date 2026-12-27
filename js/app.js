/**
 * app.js — DOM wiring for OpsCopilot RAG.
 * All retrieval logic lives in rag-core.js (pure, unit-tested); this file
 * only renders state and handles user input. No network calls anywhere.
 */
import {
  BM25Index,
  answerQuestion,
  evaluate,
  parseRateCard,
  rateCardChunks,
  validateDocumentInput,
  MAX_DOC_CHARS,
} from "./rag-core.js";
import { EVAL_CASES, RATE_CARD_CSV, SAMPLE_DOCUMENTS, SUGGESTED_QUESTIONS } from "./sample-data.js";

const $ = (id) => document.getElementById(id);
const els = {
  docList: $("doc-list"),
  docsEmpty: $("docs-empty"),
  indexStatus: $("index-status"),
  restoreDocs: $("restore-docs"),
  fileForm: $("file-form"),
  fileInput: $("file-input"),
  pasteForm: $("paste-form"),
  pasteName: $("paste-name"),
  pasteText: $("paste-text"),
  docError: $("doc-error"),
  docOk: $("doc-ok"),
  chips: $("suggestion-chips"),
  chatLog: $("chat-log"),
  chatForm: $("chat-form"),
  question: $("question-input"),
  chatError: $("chat-error"),
  clearChat: $("clear-chat"),
  runEval: $("run-eval"),
  evalSummary: $("eval-summary"),
  evalTable: $("eval-table"),
  evalBody: $("eval-body"),
};

const index = new BM25Index();
const rateRows = parseRateCard(RATE_CARD_CSV);
let userDocSeq = 0;

const METHOD_LABELS = {
  "rate-card-lookup": "Exact rate-card lookup",
  "rate-card-clarify": "Rate-card clarification",
  "refund-matrix": "Refund approval matrix",
  "bm25-extractive": "BM25 extractive answer",
  "bm25-refusal": "Refused — not covered",
  "no-documents": "No documents indexed",
  empty: "Empty question",
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showDocMessage(kind, message) {
  els.docError.hidden = kind !== "error";
  els.docOk.hidden = kind !== "ok";
  if (kind === "error") els.docError.textContent = message;
  if (kind === "ok") els.docOk.textContent = message;
}

function loadSampleDocuments() {
  for (const doc of SAMPLE_DOCUMENTS) {
    if (index.listDocuments().some((d) => d.id === doc.id)) continue;
    if (doc.id === "rate-card") {
      index.addDocument(doc.id, doc.name, rateCardChunks(doc.id, doc.name, rateRows));
    } else {
      index.addTextDocument(doc.id, doc.name, doc.text);
    }
  }
}

function renderDocuments() {
  const docs = index.listDocuments();
  els.docList.replaceChildren();
  for (const doc of docs) {
    const item = el("li", "doc-item");
    const info = el("div");
    info.append(
      el("span", "doc-name", doc.name),
      el("div", "doc-meta", `${doc.chunkCount} chunk${doc.chunkCount === 1 ? "" : "s"} indexed`),
    );
    const remove = el("button", "btn btn-remove", "Remove");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove document ${doc.name}`);
    remove.addEventListener("click", () => {
      index.removeDocument(doc.id);
      renderDocuments();
      showDocMessage("ok", `Removed ${doc.name} from the index.`);
    });
    item.append(info, remove);
    els.docList.append(item);
  }
  els.docsEmpty.hidden = docs.length > 0;
  els.indexStatus.textContent = docs.length
    ? `${docs.length} document${docs.length === 1 ? "" : "s"} · ${index.chunkCount} chunks in the BM25 index.`
    : "Index is empty.";
}

function addUserDocument(name, text) {
  const error = validateDocumentInput(name, text);
  if (error) throw new Error(error);
  const cleanName = name.trim();
  const id = `user-${++userDocSeq}-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const chunkCount = index.addTextDocument(id, cleanName, text);
  return { name: cleanName, chunkCount };
}

els.fileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const files = [...els.fileInput.files];
  if (!files.length) {
    showDocMessage("error", "Choose at least one .txt, .md or .csv file first.");
    els.fileInput.focus();
    return;
  }
  const added = [];
  const errors = [];
  for (const file of files) {
    try {
      if (file.size > MAX_DOC_CHARS) {
        throw new Error(`${file.name} is larger than the 500 KB in-browser limit.`);
      }
      const text = await file.text();
      const { chunkCount } = addUserDocument(file.name, text);
      added.push(`${file.name} (${chunkCount} chunks)`);
    } catch (err) {
      errors.push(err.message);
    }
  }
  renderDocuments();
  if (errors.length) showDocMessage("error", errors.join(" "));
  else showDocMessage("ok", `Indexed locally: ${added.join(", ")}. Nothing was uploaded.`);
  if (added.length) els.fileForm.reset();
});

els.pasteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    const { name, chunkCount } = addUserDocument(els.pasteName.value, els.pasteText.value);
    renderDocuments();
    showDocMessage("ok", `Indexed ${name} (${chunkCount} chunks) locally. Nothing was uploaded.`);
    els.pasteForm.reset();
    els.question.focus();
  } catch (err) {
    showDocMessage("error", err.message);
  }
});

els.restoreDocs.addEventListener("click", () => {
  loadSampleDocuments();
  renderDocuments();
  showDocMessage("ok", "Bundled Northwind SOPs and rate card are indexed.");
});

/* ---------------- Chat ---------------- */

function renderChatEmpty() {
  els.chatLog.replaceChildren(
    el("div", "chat-empty", "No questions yet. Pick a suggested question or ask your own — answers cite their source chunks."),
  );
}

function appendMessage(role, text) {
  els.chatLog.querySelector(".chat-empty")?.remove();
  const msg = el("article", `msg msg-${role}`);
  msg.append(el("p", "msg-role", role === "user" ? "You" : "OpsCopilot"));
  msg.append(el("p", "", text));
  els.chatLog.append(msg);
  msg.scrollIntoView({ block: "nearest", behavior: "smooth" });
  return msg;
}

function appendAnswer(result) {
  const msg = appendMessage("assistant", result.answer);

  const meta = el("div", "msg-meta");
  meta.append(el("span", "pill pill-method", METHOD_LABELS[result.method] ?? result.method));
  if (result.refused) meta.append(el("span", "pill pill-refused", "Not covered"));
  const pct = Math.round(result.confidence * 100);
  const confWrap = el("span", "pill");
  confWrap.append(document.createTextNode(`Confidence ${pct}% `));
  const bar = el("span", "confidence-bar");
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", `Confidence ${pct} percent`);
  const fill = el("span", "confidence-fill");
  fill.style.width = `${pct}%`;
  fill.style.display = "block";
  bar.append(fill);
  confWrap.append(bar);
  meta.append(confWrap);
  msg.append(meta);

  if (result.citations.length) {
    const list = el("ul", "citations");
    list.setAttribute("aria-label", "Cited source chunks");
    result.citations.forEach((citation, i) => {
      const item = el("li", "citation");
      item.append(
        el("span", "citation-source",
          `[${i + 1}] ${citation.docName} — ${citation.section} (chunk ${citation.chunkIndex + 1})`),
        el("span", "citation-text", `“${citation.text}”`),
      );
      list.append(item);
    });
    msg.append(list);
  }
}

function ask(question) {
  const q = question.trim();
  if (!q) {
    els.chatError.textContent = "Type a question first — or pick one of the suggestions above.";
    els.chatError.hidden = false;
    els.question.focus();
    return;
  }
  els.chatError.hidden = true;
  appendMessage("user", q);
  const result = answerQuestion(index, q, { rateRows });
  appendAnswer(result);
}

els.chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  ask(els.question.value);
  els.question.value = "";
  els.question.focus();
});

els.clearChat.addEventListener("click", () => {
  renderChatEmpty();
  els.question.focus();
});

for (const question of SUGGESTED_QUESTIONS) {
  const chip = el("button", "chip", question);
  chip.type = "button";
  chip.addEventListener("click", () => ask(question));
  els.chips.append(chip);
}

/* ---------------- Evaluation ---------------- */

els.runEval.addEventListener("click", () => {
  const report = evaluate(index, EVAL_CASES, { rateRows });
  const pct = Math.round(report.hitRate * 100);
  els.evalSummary.replaceChildren(
    el("span", "hit-rate", `${report.hits}/${report.total} hits (${pct}%)`),
    document.createTextNode(
      ` — retrieval hit-rate over ${report.total} bundled questions against the current index ` +
      `(${index.chunkCount} chunks). Refusal cases count as hits only when correctly refused.`,
    ),
  );
  els.evalBody.replaceChildren();
  for (const result of report.results) {
    const row = document.createElement("tr");
    const status = el("td", result.hit ? "result-pass" : "result-fail", result.hit ? "✓ Hit" : "✗ Miss");
    row.append(
      status,
      el("td", "", result.question + (result.shouldRefuse ? " (should refuse)" : "")),
      el("td", "", METHOD_LABELS[result.method] ?? result.method),
      el("td", "", `${Math.round(result.confidence * 100)}%`),
    );
    els.evalBody.append(row);
  }
  els.evalTable.hidden = false;
});

/* ---------------- Init ---------------- */

loadSampleDocuments();
renderDocuments();
renderChatEmpty();
// Seed one worked example so the citation format is visible immediately.
ask("What's the Express delivery charge for a 2 kg parcel to Zone B?");
