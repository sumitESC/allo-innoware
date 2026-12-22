export function extractJsonObject(rawText) {
  const s = String(rawText || "").trim();
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch (_e) {
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) {
      try {
        return JSON.parse(fence[1].trim());
      } catch (_e2) {
        return null;
      }
    }
    const first = s.indexOf("{");
    const last = s.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        return JSON.parse(s.slice(first, last + 1));
      } catch (_e3) {
        return null;
      }
    }
    return null;
  }
}

export function validateStructuredOutput(rawText, expectJson, operation) {
  if (!expectJson) {
    return {
      ok: true,
      text: String(rawText || "").trim(),
      structuredData: {
        answer: String(rawText || "").trim(),
        observed_facts: [],
        patterns_or_risks: [],
        recommendations: [],
        referenced_ids: [],
      },
    };
  }

  const parsed = extractJsonObject(rawText);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      category: "MALFORMED_STRUCTURED_OUTPUT",
      error: `Expected JSON object for operation ${operation}, received invalid structure.`,
    };
  }

  const summary = typeof parsed.summary === "string"
    ? parsed.summary
    : (typeof parsed.answer === "string" ? parsed.answer : "");

  if (!summary.trim()) {
    return {
      ok: false,
      category: "INCOMPLETE_STRUCTURED_OUTPUT",
      error: "Structured AI output missing required summary/answer field.",
    };
  }

  const normalizeStringList = (val) => {
    if (!Array.isArray(val)) return [];
    return val.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 25);
  };

  const normalized = {
    summary: summary.trim(),
    observed_facts: normalizeStringList(parsed.observed_facts),
    patterns_or_risks: normalizeStringList(parsed.patterns_or_risks || parsed.risks),
    recommendations: normalizeStringList(parsed.recommendations),
    referenced_ids: normalizeStringList(parsed.referenced_ids),
    advisory_only: true,
  };

  return {
    ok: true,
    text: normalized.summary,
    structuredData: normalized,
  };
}
