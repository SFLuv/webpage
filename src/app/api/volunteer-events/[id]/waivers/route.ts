import { NextResponse } from "next/server";
import { API_BASE_URL, usingStubs } from "@/lib/volunteer-events/config";

/**
 * The full text of the waivers an event requires, for the signup form.
 *
 * Always fetched fresh: if a waiver is edited, the person must sign the new
 * wording, and the backend refuses a signature on an older version.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  if (usingStubs()) return NextResponse.json({ waivers: [] });
  if (!API_BASE_URL) return NextResponse.json({ error: "upstream_unavailable" }, { status: 502 });

  try {
    const upstream = await fetch(`${API_BASE_URL}/volunteer-events/${encodeURIComponent(id)}/waivers`, {
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[event-waivers] upstream request failed", error);
    return NextResponse.json({ error: "upstream_unavailable" }, { status: 502 });
  }
}
