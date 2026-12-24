import { createStore, get, setMany, delMany, keys } from "idb-keyval";
type Envelope = { body: string; file?: string };
const store = () =>
  (createStoreOnce ??= createStore("cecilia-delivery", "envelopes"));
let createStoreOnce: ReturnType<typeof createStore> | undefined;
const name = (owner: string, peer: string, id: string) =>
  owner + ":" + peer + ":" + id;
export function localMode(owner: string) {
  return localStorage.getItem("localDelivery:" + owner) === "yes";
}
export async function cachedEnvelope(owner: string, peer: string, id: string) {
  const k = name(owner, peer, id);
  return get<Envelope>(k, store()).catch(() => undefined);
}
export async function keepEnvelope(
  owner: string,
  peer: string,
  id: string,
  env: Envelope,
  until: number,
) {
  const k = name(owner, peer, id);
  if (!Number.isFinite(until) || until <= Date.now()) throw Error("Expired");
  await setMany(
    [
      [k, env],
      ["until:" + k, until],
    ],
    store(),
  );
}
export async function forgetEnvelope(owner: string, peer: string, id: string) {
  const k = name(owner, peer, id);
  await delMany([k, "until:" + k], store());
}
export async function sweep(owner: string, peer?: string) {
  const ids = (await keys<string>(store())).filter((k) =>
    k.startsWith(owner + ":" + (peer ? peer + ":" : "")),
  );
  const remove: string[] = [];
  for (const k of ids) {
    if (peer || ((await get<number>("until:" + k, store())) ?? 0) <= Date.now())
      remove.push(k, "until:" + k);
  }
  if (remove.length) await delMany(remove, store());
  return ids.length - remove.length / 2;
}

export async function removeDeviceCopies(owner: string) {
  const ids = (await keys<string>(store())).filter(
    (k) => k.startsWith(owner + ":") || k.startsWith("until:" + owner + ":"),
  );
  if (ids.length) await delMany(ids, store());
}
