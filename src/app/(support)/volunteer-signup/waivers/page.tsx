import type { Metadata } from "next";
import { SignupWaiversForm } from "@/features/volunteers/SignupWaiversForm";

export const metadata: Metadata = {
  title: "Sign your event waiver",
  robots: { index: false, follow: false }
};

/** A personal link: never cached, never indexed. */
export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<{ token?: string | string[] }> };

/**
 * Opened from a "please sign before your event" email. The person is already
 * signed up; the event has a waiver they haven't signed yet.
 */
export default async function SignupWaiversPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const token = (Array.isArray(params.token) ? params.token[0] : params.token) ?? "";
  return <SignupWaiversForm token={token} />;
}
