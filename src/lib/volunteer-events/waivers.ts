import type { FormConfig } from "@/lib/site-content/types";

/**
 * Waivers attached to an SFLuv-hosted event, signed as part of signing up.
 * Same text, fields and rules as signing on the Forms page; the signup supplies
 * the name, email and event. See SFLuv/app docs/features/event-waivers.md.
 */
export type EventWaiver = {
  form_id: string;
  slug: string;
  title: string;
  summary: string;
  version: number;
  body: string;
  config: FormConfig;
};

/** One waiver signed inside a signup, as the backend takes it. */
export type EventWaiverSignature = {
  form_id: string;
  version: number;
  signer_name: string;
  choice: string;
  is_minor: boolean;
  guardian_name: string;
  guardian_relationship: string;
  signature_png: string;
  guardian_signature_png: string;
  esign_consent: boolean;
};

const SIGNATURE_FIELDS = [
  "form_id",
  "version",
  "signer_name",
  "choice",
  "is_minor",
  "guardian_name",
  "guardian_relationship",
  "signature_png",
  "guardian_signature_png",
  "esign_consent"
] as const;

/** Copies only the fields a signature has, so a caller cannot slip others through the proxy. */
export function pickWaiverSignatures(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.slice(0, 10).map((item) => {
    const out: Record<string, unknown> = {};
    if (item && typeof item === "object") {
      for (const field of SIGNATURE_FIELDS) {
        if (field in item) out[field] = (item as Record<string, unknown>)[field];
      }
    }
    return out;
  });
}

/** Room for several drawn signatures; the backend caps each one itself. */
export const MAX_SIGNUP_BODY_BYTES = 4 * 1024 * 1024;
