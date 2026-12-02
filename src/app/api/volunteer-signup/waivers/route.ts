import { NextResponse } from "next/server";
import { API_BASE_URL, PROXY_KEY } from "@/lib/volunteer-events/config";
import { MAX_SIGNUP_BODY_BYTES, pickWaiverSignatures } from "@/lib/volunteer-events/waivers";

/**
 * A waiver reminder link: someone already signed up, and the event now needs a
 * waiver they haven't signed. GET reads what they owe; POST signs it.
 */

function clientKey(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!API_BASE_URL) return NextResponse.json({ error: "upstream_unavailable" }, { status: 502 });
  try {
    const upstream = await fetch(
      `${API_BASE_URL}/volunteer-events/signup/waivers?token=${encodeURIComponent(token)}`,
      { headers: { Accept: "application/json" }, cache: "no-store" }
    );
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[signup-waivers] upstream request failed", error);
    return NextResponse.json({ error: "upstream_unavailable" }, { status: 502 });
  }
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_SIGNUP_BODY_BYTES) {
    return NextResponse.json({ message: "That signature was too large to send. Please try again." }, { status: 413 });
  }
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "That request could not be read." }, { status: 400 });
  }
  if (!API_BASE_URL) return NextResponse.json({ error: "upstream_unavailable" }, { status: 502 });

  try {
    const upstream = await fetch(`${API_BASE_URL}/volunteer-events/signup/waivers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Forwarded-For": clientKey(request),
        "User-Agent": request.headers.get("user-agent") ?? "",
        ...(PROXY_KEY ? { "X-SFLUV-Proxy-Key": PROXY_KEY } : {})
      },
      body: JSON.stringify({
        token: String(body.token ?? ""),
        waiver_signatures: pickWaiverSignatures(body.waiver_signatures) ?? []
      }),
      cache: "no-store"
    });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status });
  } catch (error) {
    console.error("[signup-waivers] upstream request failed", error);
    return NextResponse.json({ error: "upstream_unavailable" }, { status: 502 });
  }
}
