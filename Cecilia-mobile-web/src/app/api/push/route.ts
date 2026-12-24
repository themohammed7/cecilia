import { deliver, type Delivery } from "@/lib/push-delivery";

// A fixed database callback, never a general-purpose URL or payload relay.
export async function POST(request: Request) {
  if (
    Number(request.headers.get("content-length")) > 128 ||
    !request.headers.get("content-type")?.startsWith("application/json")
  )
    return new Response(null, { status: 400 });
  const body = await request.json().catch(() => null);
  if (
    typeof body?.ticket !== "string" ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(body.ticket)
  )
    return new Response(null, { status: 400 });
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return new Response(null, { status: 503 });
  async function redeem(gone: string | null) {
    const response = await fetch(url + "/rest/v1/rpc/cecilia_delivery", {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4500),
      headers: { apikey: key!, "Content-Type": "application/json" },
      body: JSON.stringify({ ticket_id: body.ticket, gone }),
    });
    if (!response.ok) throw new Error("Delivery unavailable");
    const result = await response.text();
    return result ? (JSON.parse(result) as Delivery | null) : null;
  }
  try {
    const job = await redeem(null);
    if (job) {
      const result = await deliver(job);
      if (result === "gone") await redeem(job.receipt);
      if (result === "failed" || result === "rejected")
        return new Response(null, { status: 502 });
    }
    return new Response(null, { status: 204 });
  } catch {
    // Never log subscription endpoints, private keys or tickets.
    return new Response(null, { status: 503 });
  }
}
