import type { EvidenceInput, Verification } from "../types";

const validVerifications = new Set<Verification>(["verified", "unverified", "stale"]);

export function validateEvidenceItem(
  draft: Partial<EvidenceInput>,
): { valid: true; item: EvidenceInput } | { valid: false; error: string } {
  const claim = typeof draft.claim === "string" ? draft.claim.trim() : "";
  const value = typeof draft.value === "string" ? draft.value.trim() : "";
  const source = typeof draft.source === "string" ? draft.source.trim() : "";
  const verification = draft.verification;
  const reliability = Number(draft.reliability);
  const observedAtRaw = typeof draft.observed_at === "string" ? draft.observed_at.trim() : "";

  if (claim.length < 2 || !value || source.length < 2) {
    return {
      valid: false,
      error: "Enter a claim (2+ chars), value, and source (2+ chars) before adding evidence.",
    };
  }
  if (!verification || !validVerifications.has(verification)) {
    return { valid: false, error: "Verification must be verified, unverified, or stale." };
  }
  if (!Number.isFinite(reliability) || reliability < 0 || reliability > 1) {
    return { valid: false, error: "Reliability must be a number between 0 and 1." };
  }
  if (observedAtRaw && Number.isNaN(Date.parse(observedAtRaw))) {
    return { valid: false, error: "Observed date must be a valid ISO date or timestamp (e.g. 2026-11-20)." };
  }

  return {
    valid: true,
    item: {
      claim,
      value,
      source,
      verification,
      reliability,
      observed_at: observedAtRaw || null,
    },
  };
}

export function parseUploadedEvidenceJson(
  rawText: string,
): { valid: true; items: EvidenceInput[] } | { valid: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, error: "Uploaded file is not valid JSON." };
  }

  let list: unknown = parsed;
  if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.evidence)) {
      list = obj.evidence;
    } else if (typeof obj.input === "object" && obj.input !== null && Array.isArray((obj.input as Record<string, unknown>).evidence)) {
      list = (obj.input as Record<string, unknown>).evidence;
    }
  }

  if (!Array.isArray(list)) {
    return { valid: false, error: "JSON must be an evidence array or an object containing an 'evidence' array." };
  }
  if (list.length > 30) {
    return { valid: false, error: "At most 30 evidence items can be imported at once." };
  }

  const items: EvidenceInput[] = [];
  for (let index = 0; index < list.length; index += 1) {
    const entry = list[index];
    if (typeof entry !== "object" || entry === null) {
      return { valid: false, error: `Evidence item #${index + 1} must be an object.` };
    }
    const result = validateEvidenceItem(entry as Partial<EvidenceInput>);
    if (!result.valid) {
      return { valid: false, error: `Item #${index + 1}: ${result.error}` };
    }
    items.push(result.item);
  }

  return { valid: true, items };
}
