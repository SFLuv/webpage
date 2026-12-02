"use client";

import { useCallback, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, TextInput } from "@/components/ui/Field";
import { StatusMessage, type Status } from "@/components/ui/StatusMessage";
import { useEventSpots } from "./EventSpotsContext";
import { WaiverList, type WaiverListHandle } from "./WaiverSigner";
import type { EventWaiver, EventWaiverSignature } from "@/lib/volunteer-events/waivers";

type InternalSignupFormProps = {
  eventId: string;
  eventTitle: string;
  spotsRemaining: number | null;
  /** Whether the event has waivers to sign. Their text is loaded fresh when signing. */
  hasWaivers?: boolean;
};

const FAILURE_MESSAGES: Record<string, string> = {
  full: "This event just filled up. Try another event, or check back in case a spot opens.",
  already_signed_up: "You are already signed up for this event — no need to sign up again.",
  closed: "Signups for this event have closed.",
  not_internal: "Signups for this event are handled elsewhere. Please use the signup link.",
  rate_limited: "Too many attempts. Please wait a moment and try again.",
  validation_error: "Please check the details above and try again.",
  not_found: "This event is no longer available.",
  waivers_required: "Please sign the waiver before signing up.",
  waiver_updated: "A waiver was just updated. We've loaded the new wording; please review it and sign again."
};

type Details = { firstName: string; lastName: string; email: string; optIn: boolean };

/**
 * Anonymous signup for internally-managed events.
 *
 * Posts to our own route handler rather than the events API directly, so the
 * backend host stays private and rate limiting happens before the request
 * leaves our infrastructure.
 *
 * When the event has waivers, the form collects name and email first, then
 * opens a full-size dialog with the waivers: the signup card beside the event
 * is far too small to read a waiver and draw a signature in. Signing and the
 * signup go to the server together, in one request.
 */
export function InternalSignupForm({ eventId, eventTitle, spotsRemaining, hasWaivers = false }: InternalSignupFormProps) {
  const id = useId();
  const { setSpotsRemaining } = useEventSpots(spotsRemaining);
  const fieldId = (name: string) => `${id}-${name}`;

  const [status, setStatus] = useState<Status>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  /** Server-reported signup outcome: confirmed | pending_confirmation. */
  const [signupState, setSignupState] = useState<string>("confirmed");
  const [signedCount, setSignedCount] = useState(0);

  const [details, setDetails] = useState<Details | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const waiverList = useRef<WaiverListHandle>(null);
  /*
   * Loaded in the browser each time the dialog opens, never from the cached
   * page: the backend refuses a signature on an older wording, so the text
   * shown has to be the current one. Anonymous signups always sign every
   * waiver; nothing here can prove who already has.
   */
  const [waivers, setWaivers] = useState<EventWaiver[]>([]);
  const [waiverState, setWaiverState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [dialogStatus, setDialogStatus] = useState<Status>(null);

  const loadWaivers = useCallback(async () => {
    setWaiverState("loading");
    try {
      const response = await fetch(`/api/volunteer-events/${encodeURIComponent(eventId)}/waivers`, { cache: "no-store" });
      if (!response.ok) throw new Error("waivers");
      const payload = (await response.json()) as { waivers?: EventWaiver[] };
      setWaivers(payload.waivers ?? []);
      setWaiverState("ready");
    } catch {
      setWaiverState("error");
    }
  }, [eventId]);

  /** Sends the signup. Returns the failure reason, or null when it went through. */
  const submitSignup = async (who: Details, waiverSignatures?: EventWaiverSignature[]): Promise<string | null> => {
    setSubmitting(true);
    const report = waiverSignatures ? setDialogStatus : setStatus;
    report({ tone: "neutral", message: "Signing you up…" });

    try {
      const response = await fetch("/api/volunteer-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: eventId,
          first_name: who.firstName,
          last_name: who.lastName,
          email: who.email,
          volunteer_list_opt_in: who.optIn,
          ...(waiverSignatures ? { waiver_signatures: waiverSignatures } : {}),
          // Honeypot: bots fill every field, people never see this one.
          company: ""
        })
      });

      if (response.ok) {
        const payload = await response.json().catch(() => null);
        /*
         * Anonymous portal signups land `pending_confirmation` — the spot is
         * held, but the address is unproven until they click the emailed link
         * (comms.md [29]). Copy is driven off the server's `status` rather
         * than assumed, so it stays true if that policy changes.
         */
        const state = payload?.status === "pending_confirmation" ? "pending_confirmation" : "confirmed";
        const signed = Number(payload?.waivers_signed ?? 0);
        setSignupState(state);
        setSignedCount(signed);
        if (typeof payload?.spots_remaining === "number") {
          setSpotsRemaining(payload.spots_remaining);
        }
        setStatus({
          tone: "success",
          message:
            state === "pending_confirmation"
              ? `Your spot at ${eventTitle} is held. Check your email and click the link to confirm it.` +
                (signed > 0 ? " The email also has a copy of what you signed." : "")
              : `Your spot at ${eventTitle} is confirmed. We've emailed you the details, including a link to cancel if your plans change.`
        });
        dialogRef.current?.close();
        setDone(true);
        return null;
      }

      const body = await response.json().catch(() => null);
      const reason: string = body?.reason ?? body?.error ?? "";
      // The backend names exactly what was wrong with a signature.
      const message =
        reason === "waiver_invalid" && typeof body?.message === "string"
          ? body.message
          : (FAILURE_MESSAGES[reason] ??
            (response.status === 422
              ? "Please check the details and try again."
              : "We could not complete your signup. Please try again shortly."));

      // A waiver we didn't know about, or new wording: sign what is current.
      if (reason === "waivers_required" || reason === "waiver_updated") {
        dialogRef.current?.showModal();
        void loadWaivers();
        setDialogStatus({ tone: "error", message });
        return reason;
      }
      report({ tone: "error", message });
      return reason;
    } catch {
      report({ tone: "error", message: "We could not reach the signup service. Please try again shortly." });
      return "network";
    } finally {
      setSubmitting(false);
    }
  };

  const handleDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    // Honeypot filled: pretend it worked, send nothing.
    if (String(data.get("company") ?? "").trim()) {
      setDone(true);
      return;
    }
    const who: Details = {
      firstName: String(data.get("first_name") ?? "").trim(),
      lastName: String(data.get("last_name") ?? "").trim(),
      email: String(data.get("email") ?? "").trim(),
      optIn: data.get("volunteer_list_opt_in") === "on"
    };
    setDetails(who);

    if (!hasWaivers) {
      await submitSignup(who);
      return;
    }
    setStatus(null);
    setDialogStatus(null);
    dialogRef.current?.showModal();
    void loadWaivers();
  };

  const handleSign = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!details || submitting) return;
    const collected = waiverList.current?.collect(`${details.firstName} ${details.lastName}`.trim());
    if (!collected) return;
    if ("error" in collected) {
      setDialogStatus({ tone: "error", message: collected.error });
      return;
    }
    await submitSignup(details, collected.signatures);
  };

  if (done) {
    return (
      <div>
        <StatusMessage status={status} className="text-base" />

        {/*
          The spot is genuinely held while they confirm, so this says so
          plainly. The 24-hour release is stated because an abandoned form does
          eventually lose the place — but the framing is a deadline to act on,
          not a spot that is already at risk.
        */}
        {signupState === "pending_confirmation" ? (
          <p className="mt-3 text-sm text-ink-muted">
            We&rsquo;ll hold it for 24 hours while you confirm. If the email hasn&rsquo;t arrived in a few
            minutes, check your spam folder.
          </p>
        ) : null}
        {signedCount > 0 && signupState !== "pending_confirmation" ? (
          <p className="mt-3 text-sm text-ink-muted">We&rsquo;ve emailed you a copy of what you signed.</p>
        ) : null}

        {/*
          Signups are matched to app accounts by email, so an anonymous signup
          here can trigger a phone reminder. Disclosed at the point of
          collection rather than letting the notification be a surprise —
          see comms.md [14].
        */}
        <p className="mt-3 text-sm text-ink-subtle">
          If this address is linked to your SFLuv app account, you&rsquo;ll get a reminder on your phone
          before the event too.
        </p>
      </div>
    );
  }

  const signerName = details ? `${details.firstName} ${details.lastName}`.trim() : "";

  return (
    <>
      <form onSubmit={handleDetails}>
        <div className="hidden" aria-hidden="true">
          <label htmlFor={fieldId("company")}>Leave this field empty</label>
          <input id={fieldId("company")} name="company" type="text" tabIndex={-1} autoComplete="off" />
        </div>

        <div className="grid gap-x-4 sm:grid-cols-2">
          <Field label="First name" htmlFor={fieldId("first")} required>
            <TextInput id={fieldId("first")} name="first_name" type="text" autoComplete="given-name" required />
          </Field>

          <Field label="Last name" htmlFor={fieldId("last")} required>
            <TextInput id={fieldId("last")} name="last_name" type="text" autoComplete="family-name" required />
          </Field>
        </div>

        <Field label="Email" htmlFor={fieldId("email")} required>
          <TextInput id={fieldId("email")} name="email" type="email" autoComplete="email" required />
        </Field>

        {/*
          Wording deliberately avoids starting with "Email" — the accessible name
          would otherwise collide with the Email field for anyone (or anything)
          picking controls by label.
        */}
        <Checkbox name="volunteer_list_opt_in" defaultChecked>
          Keep me posted about other SFLuv volunteer events. You can unsubscribe at any time.
        </Checkbox>

        {hasWaivers ? (
          <p className="mb-3 text-sm text-ink-muted">This event asks volunteers to sign a waiver as part of signing up.</p>
        ) : null}

        <Button type="submit" disabled={submitting}>
          {submitting ? "Signing up…" : hasWaivers ? "Continue to waiver" : "Sign up"}
        </Button>

        <StatusMessage status={status} className="mt-4" />
      </form>

      {hasWaivers ? (
        <dialog
          ref={dialogRef}
          aria-label={`Sign up for ${eventTitle}`}
          className="m-auto w-[min(44rem,calc(100vw-1.5rem))] max-w-none overflow-clip rounded-panel bg-surface p-0 text-ink shadow-xl backdrop:bg-black/50"
        >
          <form onSubmit={handleSign} noValidate className="flex max-h-[90vh] flex-col">
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="text-title font-medium">Sign before you sign up</h2>
                <p className="mt-1 text-sm text-ink-muted">
                  {eventTitle}
                  {signerName ? ` · signing as ${signerName}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                disabled={submitting}
                className="shrink-0 rounded-full px-3 py-1 text-sm font-medium text-ink-muted hover:bg-surface-muted"
              >
                Close
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              {waiverState === "loading" ? <p className="text-sm text-ink-subtle">Loading the waiver…</p> : null}
              {waiverState === "error" ? (
                <p className="text-sm text-danger">
                  We couldn&rsquo;t load the waiver for this event.{" "}
                  <button type="button" className="underline" onClick={() => void loadWaivers()}>
                    Try again
                  </button>
                </p>
              ) : null}
              {waiverState === "ready" ? <WaiverList ref={waiverList} waivers={waivers} signerName={signerName} /> : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-5 py-4 sm:px-6">
              <Button type="submit" size="lg" disabled={submitting || waiverState !== "ready"}>
                {submitting ? "Signing up…" : "Sign and sign up"}
              </Button>
              <StatusMessage status={dialogStatus} />
            </div>
          </form>
        </dialog>
      ) : null}
    </>
  );
}
