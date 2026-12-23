import { createClient } from "@supabase/supabase-js";

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/)?.[1];
  if (!token || !url || !key) return new Response(null, { status: 401 });
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return new Response(null, { status: 401 });
  const { data: profile, error: accessError } = await client.rpc(
    "mayfly",
    { action: "profile", args: {} },
    { head: false },
  );
  if (accessError || !profile) return new Response(null, { status: 403 });
  // Free hosting uses direct connections only. Never issue metered relay credentials.
  return Response.json(
    { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
