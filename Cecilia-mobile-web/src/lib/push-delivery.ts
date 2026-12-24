import {
  sendNotification,
  type PushSubscription,
  type RequestOptions,
} from "web-push";

export type Delivery = {
  subscription: PushSubscription;
  signing: { publicKey: string; privateKey: string };
  receipt: string;
  owner: string;
  peer: string | null;
  created: string;
  kind: "voice" | "video" | "message" | "test";
};

export function supportedEndpoint(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.hash &&
      u.href === endpoint &&
      u.pathname.length > 1 &&
      /^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(
        u.hostname,
      )
    );
  } catch {
    return false;
  }
}

export async function deliver(job: Delivery, send = sendNotification) {
  const { kind, peer, owner } = job;
  const call = kind === "voice" || kind === "video";
  const age = Math.max(
    0,
    Math.ceil((Date.now() - Date.parse(job.created)) / 1000),
  );
  const TTL = (call ? 35 : kind === "test" ? 60 : 600) - age;
  if (!Number.isFinite(TTL) || TTL <= 0) return "expired";
  if (!supportedEndpoint(job.subscription.endpoint)) return "rejected";
  const options: RequestOptions = {
    vapidDetails: {
      subject: "https://cecilia-orpin.vercel.app/",
      publicKey: job.signing.publicKey,
      privateKey: job.signing.privateKey,
    },
    TTL,
    timeout: 7000,
    urgency: "high",
    topic: call ? "incoming-call" : (peer?.replaceAll("-", "") ?? "test"),
  };
  try {
    await send(
      job.subscription,
      JSON.stringify({ kind, peer, owner, created: job.created }),
      options,
    );
    return "sent";
  } catch (err) {
    const status = (err as { statusCode?: number })?.statusCode;
    if (status === 404 || status === 410) return "gone";
    return "failed";
  }
}
