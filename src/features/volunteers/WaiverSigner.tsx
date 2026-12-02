"use client";

import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { Checkbox, Field, TextInput } from "@/components/ui/Field";
import { CHOICES_TOKEN, FormBody } from "@/features/forms/FormBody";
import { SignaturePad, type SignaturePadHandle } from "@/features/forms/SignaturePad";
import type { EventWaiver, EventWaiverSignature } from "@/lib/volunteer-events/waivers";

export type WaiverSignerHandle = {
  /**
   * The signature to send, or a message saying what is missing. The name comes
   * from the signup, so the signer never types it twice.
   */
  collect(signerName: string, esignConsent: boolean): { signature: EventWaiverSignature } | { error: string };
};

/**
 * One waiver inside the event signup form: its exact text, any choice it asks
 * for, the minor/guardian section if it has one, and a signature box.
 *
 * Deliberately the same fields and wording as the Forms page (SignForm), minus
 * what the signup already knows: name, email and which event.
 */
export function WaiverSigner({
  waiver,
  signerName,
  ref
}: {
  waiver: EventWaiver;
  signerName: string;
  ref?: Ref<WaiverSignerHandle>;
}) {
  const id = useId();
  const { config } = waiver;
  const [choice, setChoice] = useState("");
  const [isMinor, setIsMinor] = useState(false);
  const [guardianName, setGuardianName] = useState("");
  const [guardianRelationship, setGuardianRelationship] = useState("");
  const signature = useRef<SignaturePadHandle>(null);
  const guardianSignature = useRef<SignaturePadHandle>(null);

  useImperativeHandle(ref, () => ({
    collect(name, esignConsent) {
      const label = `“${waiver.title}”`;
      if (config.choices.length > 0 && !choice) return { error: `${label}: please choose one of the options.` };
      if (isMinor) {
        if (guardianName.trim().length < 2) return { error: `${label}: please enter the parent or guardian's full name.` };
        if (!guardianRelationship.trim())
          return { error: `${label}: please enter the parent or guardian's relationship to the participant.` };
        if (!guardianSignature.current?.toDataURL()) return { error: `${label}: the parent or guardian needs to sign.` };
      } else if (!signature.current?.toDataURL()) {
        return { error: `${label}: please sign in the signature box.` };
      }
      return {
        signature: {
          form_id: waiver.form_id,
          version: waiver.version,
          signer_name: name,
          choice,
          is_minor: isMinor,
          guardian_name: isMinor ? guardianName.trim() : "",
          guardian_relationship: isMinor ? guardianRelationship.trim() : "",
          signature_png: signature.current?.toDataURL() ?? "",
          guardian_signature_png: isMinor ? (guardianSignature.current?.toDataURL() ?? "") : "",
          esign_consent: esignConsent
        }
      };
    }
  }));

  const choiceGroup =
    config.choices.length > 0 ? (
      <fieldset className="my-4">
        <legend className={config.choices_prompt ? "mb-2 font-medium text-ink" : "sr-only"}>
          {config.choices_prompt || "Choose one"}
        </legend>
        <div className="flex flex-col gap-2">
          {config.choices.map((option) => (
            <label
              key={option.id}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-surface p-3 has-[:checked]:border-brand has-[:checked]:bg-brand-tint"
            >
              <input
                type="radio"
                name={`${id}-choice`}
                value={option.id}
                checked={choice === option.id}
                onChange={() => setChoice(option.id)}
                className="mt-1 size-4 shrink-0 accent-brand"
              />
              <span className="text-sm text-ink-muted">
                <strong className="font-semibold text-ink">{option.label}</strong>
                {option.description ? ` ${option.description}` : ""}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    ) : null;

  return (
    <section className="mb-6 rounded-lg border border-line p-4" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="font-medium text-ink">
        {waiver.title}
      </h3>
      {waiver.summary ? <p className="mt-1 text-sm text-ink-muted">{waiver.summary}</p> : null}

      {/* Scrolls inside the panel so a long waiver doesn't bury the signup button. */}
      <div
        className="mt-3 max-h-72 overflow-y-auto rounded-md border border-line bg-surface-muted/40 px-3 py-1 text-sm"
        tabIndex={0}
        aria-label={`Text of ${waiver.title}`}
      >
        <FormBody body={waiver.body} choices={choiceGroup} />
      </div>
      {!waiver.body.includes(CHOICES_TOKEN) ? choiceGroup : null}

      {config.guardian_section ? (
        <div className="mt-4">
          <Checkbox checked={isMinor} onChange={(e) => setIsMinor(e.target.checked)}>
            <strong className="font-semibold text-ink">The participant is under 18.</strong> A parent or legal guardian
            must also sign.
          </Checkbox>
        </div>
      ) : null}

      <p className="mt-4 mb-2 text-sm font-medium text-ink">
        {isMinor ? "Participant signature (optional)" : "Your signature"}
      </p>
      <SignaturePad ref={signature} label={`Signature for ${waiver.title}`} suggestedName={signerName} />

      {isMinor ? (
        <div className="mt-6 rounded-lg border border-line bg-surface-muted/50 p-4">
          <p className="mb-3 text-sm text-ink-muted">
            I am the participant&apos;s parent or legal guardian, I agree to the above on their behalf, and I have
            authority to sign.
          </p>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <Field label="Parent or guardian name" htmlFor={`${id}-gname`} required>
              <TextInput
                id={`${id}-gname`}
                value={guardianName}
                onChange={(e) => setGuardianName(e.target.value)}
                maxLength={120}
              />
            </Field>
            <Field label="Relationship to participant" htmlFor={`${id}-grel`} required>
              <TextInput
                id={`${id}-grel`}
                value={guardianRelationship}
                onChange={(e) => setGuardianRelationship(e.target.value)}
                maxLength={80}
              />
            </Field>
          </div>
          <SignaturePad
            ref={guardianSignature}
            label={`Parent or guardian signature for ${waiver.title}`}
            suggestedName={guardianName}
          />
        </div>
      ) : null}
    </section>
  );
}

export type WaiverListHandle = {
  /** Every waiver's signature, or the first thing still missing. */
  collect(signerName: string): { signatures: EventWaiverSignature[] } | { error: string };
};

/**
 * All of an event's waivers, with one e-signature agreement covering them.
 * Renders nothing when there are none.
 */
export function WaiverList({
  waivers,
  signerName,
  ref
}: {
  waivers: EventWaiver[];
  signerName: string;
  ref?: Ref<WaiverListHandle>;
}) {
  const signers = useRef<(WaiverSignerHandle | null)[]>([]);
  const [esign, setEsign] = useState(false);

  useImperativeHandle(ref, () => ({
    collect(name) {
      if (name.trim().length < 2) return { error: "Please enter your first and last name above." };
      const signatures: EventWaiverSignature[] = [];
      for (let i = 0; i < waivers.length; i++) {
        const result = signers.current[i]?.collect(name.trim(), esign);
        if (!result) return { error: "Please sign each waiver." };
        if ("error" in result) return result;
        signatures.push(result.signature);
      }
      if (waivers.length > 0 && !esign) {
        return { error: "Please confirm that you agree to sign electronically." };
      }
      return { signatures };
    }
  }));

  if (waivers.length === 0) return null;

  return (
    <div className="mt-2 mb-4">
      <p className="mb-3 text-sm text-ink-muted">
        {waivers.length === 1
          ? "This event asks volunteers to sign a waiver. Please read it and sign below."
          : `This event asks volunteers to sign ${waivers.length} waivers. Please read each one and sign below.`}{" "}
        We&rsquo;ll email you a copy.
      </p>
      {waivers.map((waiver, index) => (
        <WaiverSigner
          key={`${waiver.form_id}-${waiver.version}`}
          waiver={waiver}
          signerName={signerName}
          ref={(handle) => {
            signers.current[index] = handle;
          }}
        />
      ))}
      <Checkbox checked={esign} onChange={(e) => setEsign(e.target.checked)}>
        I agree to sign {waivers.length === 1 ? "this waiver" : "these waivers"} electronically, and I understand that
        my signature here has the same effect as a handwritten one.
      </Checkbox>
    </div>
  );
}
