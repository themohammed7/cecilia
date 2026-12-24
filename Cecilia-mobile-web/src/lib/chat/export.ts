import { zipSync, strToU8 } from "fflate";
import { sealArchive, readArchive, openNote, openFile } from "./crypto";
import { cachedEnvelope, keepEnvelope } from "./vault";
import { callLog } from "./calls";
import type { Room } from "./room";
import type { Contact, Content } from "./types";
export type Format = "text" | "zip" | "protected";
type RecordCopy = { peer: string; id: string; body: string; file?: string };
type Archive = { owner: string; pub: string; records: RecordCopy[] };
const time = (v: number | string) =>
  new Date(v).toLocaleString("en-US", { hour12: true });
const clean = (name: string) =>
  name.replace(/[^a-zA-Z0-9_. -]/g, "_").slice(-120);
const limit = 18 * 1024 * 1024;
export async function* exportChats(
  room: Room,
  contacts: Contact[],
  format: Format,
  password: string,
  report: (s: string) => void,
) {
  const { me } = room;
  const logs = callLog(me.id);
  let size = 0,
    rows: string[] = [],
    records: RecordCopy[] = [],
    files: Record<string, Uint8Array> = {},
    missing = 0,
    index = 0;
  async function part() {
    const name =
      "Cecilia-" + new Date().toISOString().slice(0, 10) + "-" + ++index;
    const text = rows.join("\n");
    let blob: Blob;
    if (format === "protected")
      blob = new Blob(
        [await sealArchive(password, { owner: me.id, pub: me.pub, records })],
        { type: "application/octet-stream" },
      );
    else if (format === "text")
      blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    else
      blob = new Blob(
        [
          Uint8Array.from(
            zipSync({ ...files, "Chats.txt": strToU8(text) }, { level: 0 }),
          ),
        ],
        { type: "application/zip" },
      );
    rows = [];
    size = 0;
    records = [];
    files = {};
    return {
      blob,
      name:
        name +
        (format === "protected"
          ? ".cecilia"
          : format === "text"
            ? ".txt"
            : ".zip"),
      missing,
    };
  }
  for (const peer of contacts) {
    if (room.keyChanged(peer))
      throw Error("Verify @" + peer.handle + " before exporting.");
    const notes = await room.pages(peer);
    if (format !== "protected") {
      rows.push("\nChat with @" + peer.handle);
      for (const log of logs)
        if (log.peer === peer.id)
          rows.push(
            time(log.at) +
              " · " +
              log.label +
              " · " +
              (log.video ? "Video" : "Voice"),
          );
    }
    for (const [i, n] of notes.entries()) {
      if (Date.parse(n.expires) <= Date.now()) continue;
      report("@" + peer.handle + " · " + (i + 1) + " of " + notes.length);
      const m = await room.unpack(peer, n, true);
      if (
        (n.device_only && n.body === m.body) ||
        (n.sender === me.id && n.sender_old_pub) ||
        (n.target === me.id && n.target_old_pub) ||
        m.content.text === "Unable to verify this message."
      ) {
        missing++;
        continue;
      }
      const f = m.content.file;
      const cost =
        m.body.length + (format === "text" ? 0 : (f?.size ?? 0) * 1.4);
      if (size && size + cost > limit) yield await part();
      size += cost;
      const copy: RecordCopy = { peer: peer.id, id: n.id, body: m.body };
      let path = f ? " [" + clean(f.name) + "]" : "";
      if (f && format !== "text")
        try {
          if (format === "protected")
            copy.file = await room.encryptedFile(peer, m);
          else {
            const name = clean(peer.handle) + "/" + n.id + "-" + clean(f.name);
            const file = await room.media(peer, m);
            files[name] = new Uint8Array(await file.arrayBuffer());
            path = " [" + name + "]";
          }
        } catch {
          missing++;
          path += " [unavailable]";
          if (format === "protected") continue;
        }
      if (format === "protected") records.push(copy);
      else
        rows.push(
          time(m.created) +
            " · @" +
            peer.handle +
            " · " +
            (m.sender === me.id ? "Me" : peer.name) +
            ": " +
            m.content.text +
            path +
            (m.mine ? " " + m.mine : "") +
            (m.theirs ? " " + m.theirs : ""),
        );
    }
  }
  if (rows.length || records.length) yield await part();
  report(
    "Export complete. " +
      index +
      " part(s). " +
      missing +
      " unavailable item(s) skipped.",
  );
}
export async function restore(
  room: Room,
  contacts: Contact[],
  password: string,
  file: File,
) {
  if (file.size > 40 * 1024 * 1024)
    throw Error("Choose one Cecilia backup part up to 40 MB.");
  const archive = await readArchive<Archive>(password, await file.text());
  if (
    archive.owner !== room.me.id ||
    archive.pub !== room.me.pub ||
    !Array.isArray(archive.records)
  )
    throw Error("Use the same account and original chat key.");
  let restored = 0;
  for (const peer of contacts) {
    if (room.keyChanged(peer)) continue;
    const copies = new Map(
      archive.records.filter((n) => n.peer === peer.id).map((n) => [n.id, n]),
    );
    if (!copies.size) continue;
    for (const n of await room.pages(peer)) {
      const copy = copies.get(n.id);
      if (
        !copy ||
        !n.staged ||
        !n.device_only ||
        n.sender_old_pub ||
        n.target_old_pub ||
        (await cachedEnvelope(room.me.id, peer.id, n.id))
      )
        continue;
      const { key } = await room.cipher(peer);
      const msg = await openNote<Content>(key, { ...n, body: copy.body });
      if (
        n.attachment &&
        (!copy.file ||
          (await openFile(key, n, copy.file)).byteLength !== msg.file?.size)
      )
        continue;
      await keepEnvelope(
        room.me.id,
        peer.id,
        n.id,
        { body: copy.body, file: copy.file },
        Date.parse(n.expires),
      );
      restored++;
    }
  }
  room.refresh();
  return restored;
}
