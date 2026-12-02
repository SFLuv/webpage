"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";
import { Panel } from "@/components/ui/Panel";
import { StatusMessage, type Status } from "@/components/ui/StatusMessage";
import { EmailPreferenceResult } from "./EmailPreferenceResult";
import { WaiverList, type WaiverListHandle } from "./WaiverSigner";
import type { EventWaiver } from "@/lib/volunteer-events/waivers";

type State = {
  event_id: string;
  event_title: string;
  start_at: number;
  first_name: string;
  last_name: string;
  waivers: EventWaiver[];
};

/**
 * Signs the waivers a signup still owes, from a reminder email's link. Waivers
 * can be added to an event after people have signed up, so this is how they
 * catch up without signing up again.
 */
export function SignupWaiversForm({ token }: { token: string }) {
  const [state, setState] = useState<State | null>(null);
  const [load, setLoad] = useState<"loading" | "ready" | "invalid" | "error">("loading");
  const [status, setStatus] = useState<Status>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const list = useRef<WaiverListHandle>(null);

  const fetchState = useCallback(async () => {
    setLoad("loading");
    try {
      const response = await fetch(`/api/volunteer-signup/waivers?token=${encodeURIComponent(token)}`, { cache: "no-store" });
      if (response.status === 404) return setLoad("invalid");
      if (!response.ok) return setLoad("error");
      setState((await response.json()) as State);
      setLoad("ready");
    } catch {
      setLoad("error");
    }
  }, [token]);

  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  const name = state ? `${state.first_name} ${state.last_name}`.trim() : "";

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const collected = list.current?.collect(name);
    if (!collected || "error" in collected) {
      setStatus({ tone: "error", message: collected && "error" in collected ? collected.error : "Please sign each waiver." });
      return;
    }
    setSubmitting(true);
    setStatus({ tone: "neutral", message: "Submitting your signature…" });
    try {
      const response = await fetch("/api/volunteer-signup/waivers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, waiver_signatures: collected.signatures })
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        setDone(true);
        return;
      }
      if (body?.reason === "waiver_updated") void fetchState();
      setStatus({ tone: "error", message: body?.message ?? "We could not record your signature. Please try again." });
    } catch {
      setStatus({ tone: "error", message: "We could not reach the server. Check your connection and try again." });
    } finally {
      setSubmitting(false);
    }
  };

  if (load === "loading") {
    return <EmailPreferenceResult title="Loading your waiver…" body="One moment." />;
  }
  if (load === "invalid") {
    return (
      <EmailPreferenceResult
        tone="error"
        title="That link didn't work"
        body="Your signup may have been cancelled. If you're still signed up, contact support@sfluv.org."
      />
    );
  }
  if (load === "error" || !state) {
    return (
      <EmailPreferenceResult
        tone="error"
        title="We couldn't load your waiver"
        body="Something went wrong on our end. Please try the link again in a few minutes."
      />
    );
  }
  if (done) {
    return (
      <EmailPreferenceResult
        title="Signed. Thank you!"
        body={`You're all set for ${state.event_title}. We've emailed you a copy of what you signed.`}
      />
    );
  }
  if (state.waivers.length === 0) {
    return (
      <EmailPreferenceResult
        title="Nothing left to sign"
        body={`You've already signed everything ${state.event_title} needs. See you there.`}
      />
    );
  }

  const when = new Date(state.start_at * 1000).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric"
  });

  return (
    <section className="py-12 sm:py-16">
      <Container width="narrow">
        <Panel padding="lg" bordered>
          <h1 className="text-title font-medium">Sign before your event</h1>
          <p className="mt-2 mb-6 text-ink-muted">
            You&rsquo;re signed up for <strong className="text-ink">{state.event_title}</strong> on {when}, signing as{" "}
            <strong className="text-ink">{name}</strong>.
          </p>
          <form onSubmit={submit} noValidate>
            <WaiverList ref={list} waivers={state.waivers} signerName={name} />
            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit" size="lg" disabled={submitting}>
                {submitting ? "Submitting…" : "Sign and submit"}
              </Button>
              <StatusMessage status={status} />
            </div>
          </form>
        </Panel>
      </Container>
    </section>
  );
}
