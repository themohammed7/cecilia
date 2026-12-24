import { useEffect, useState, useRef } from "react";
import { Download, ShieldCheck, Camera, HardDrive, Mic } from "lucide-react";
import { Dialog } from "./Shared";
import { verifyPin, readList, pref } from "./Settings";
import { localMode, sweep } from "@/lib/chat/vault";
import { errorText } from "@/lib/chat/types";
import type { Room } from "@/lib/chat/room";
import type { Format, exportChats } from "@/lib/chat/export";

export function Storage({
  room,
  initial,
  close,
}: {
  room: Room;
  initial: string[];
  close: () => void;
}) {
  const { me } = room;
  const contacts = room.state.friends.filter((p) => p.status === "chat");
  const [selected, select] = useState(() =>
    initial.length ? initial : contacts.map((p) => p.id),
  );
  const [format, choose] = useState<Format | "restore">("protected");
  const [mode, change] = useState(() => localMode(me.id));
  const [info, setInfo] = useState("");
  const [status, report] = useState("");
  const [busy, wait] = useState(false);
  const [part, ready] = useState<{
    url: string;
    name: string;
    missing: number;
  }>();
  const job = useRef<ReturnType<typeof exportChats> | null>(null);
  const chosen = contacts.filter((p) => selected.includes(p.id));
  const pin =
    !!localStorage.getItem(pref(me.id, "pin")) &&
    chosen.some((p) => readList(me.id, "locked").includes(p.id));
  const working = !!part || busy;
  async function inspect() {
    const { usage, quota } =
      (await navigator.storage
        ?.estimate?.()
        .catch(() => ({ usage: 0, quota: 0 }))) || {};
    const count = await sweep(me.id).catch(() => -1);
    const persistent = await navigator.storage
      ?.persisted?.()
      .catch(() => false);
    setInfo(
      (quota
        ? ((usage || 0) / 1048576).toFixed(1) +
          " MB used of " +
          Math.round(quota / 1048576) +
          " MB browser quota. "
        : "") +
        (count >= 0
          ? count + " encrypted device copies. "
          : "Device storage unavailable. ") +
        (persistent
          ? "Persistent storage enabled."
          : "Your browser can reclaim space."),
    );
  }
  useEffect(() => {
    const timer = window.setTimeout(() => void inspect(), 0);
    return () => window.clearTimeout(timer);
  }, [me.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      if (part) URL.revokeObjectURL(part.url);
    },
    [part],
  );
  async function task(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    report("");
    try {
      await fn();
    } catch (e) {
      job.current = null;
      report(errorText(e));
    } finally {
      wait(false);
    }
  }
  async function next() {
    ready(undefined);
    const result = await job.current?.next();
    if (result && !result.done) {
      const { name, missing, blob } = result.value;
      ready({ name, missing, url: URL.createObjectURL(blob) });
      report("Save this part before continuing.");
    } else job.current = null;
  }
  async function test(video: boolean) {
    if (room.calls.current) throw Error("Finish your call before testing.");
    const stream = await navigator.mediaDevices.getUserMedia({
      video,
      audio: !video,
    });
    try {
      const track = stream.getTracks()[0];
      report((video ? "Camera" : "Microphone") + " ready · " + track.label);
    } finally {
      stream.getTracks().forEach((t) => t.stop());
    }
  }
  return (
    <Dialog
      title="Storage and backup"
      close={() => {
        if (!working || window.confirm("Stop this export or backup?")) close();
      }}
    >
      <details className="settingBox" open={!initial.length}>
        <summary>On this device</summary>
        <p>{info}</p>
        <label className="check">
          <input
            type="checkbox"
            checked={mode}
            onChange={async (e) => {
              const value = e.target.checked;
              if (
                value &&
                !window.confirm(
                  "Use this device for new messages? When both sides save a copy, the cloud content is removed. Losing browser data can lose that copy. This does not change message expiry.",
                )
              )
                return;
              if (value) {
                localStorage.setItem("localDelivery:" + me.id, "yes");
                void navigator.storage
                  ?.persist?.()
                  .then(inspect)
                  .catch(() => false);
              } else localStorage.removeItem("localDelivery:" + me.id);
              change(value);
              room.refresh();
              void inspect();
            }}
          />
          Prefer device delivery
        </label>
        <small>
          Both people must opt in. Open media to save it. Other devices may need
          a backup. New chats default to 12 hours. Your existing timers stay
          unchanged.
        </small>
        <label className="check">
          <input
            type="checkbox"
            defaultChecked={!!localStorage.getItem("manual:" + me.id)}
            onChange={(e) => {
              if (e.target.checked)
                localStorage.setItem("manual:" + me.id, "yes");
              else localStorage.removeItem("manual:" + me.id);
            }}
          />
          Tap to download all chat media
        </label>
        <button
          className="option"
          disabled={busy}
          onClick={() =>
            task(async () => {
              const ok = await navigator.storage?.persist?.();
              await inspect();
              report(
                ok
                  ? "Persistent storage enabled."
                  : "Storage persistence unavailable. Keep a backup.",
              );
            })
          }
        >
          <HardDrive />
          Request persistent storage
        </button>
      </details>
      <details className="settingBox">
        <summary>Device permissions</summary>
        <p>
          These checks open the selected device, then release it immediately.
          For denied permissions, use the browser’s site settings. Cecilia calls
          use the internet.
        </p>
        <div className="row">
          <button
            className="option"
            disabled={busy}
            onClick={() => task(() => test(true))}
          >
            <Camera />
            Test camera
          </button>
          <button
            className="option"
            disabled={busy}
            onClick={() => task(() => test(false))}
          >
            <Mic />
            Test mic
          </button>
        </div>
        <small>
          Notifications ·{" "}
          {"Notification" in window ? Notification.permission : "Unavailable"} ·{" "}
          {matchMedia("(display-mode: standalone)").matches
            ? "Installed"
            : "Browser"}
        </small>
      </details>
      <strong>Export or restore</strong>
      <small>
        Includes available, unexpired chats. Skips view-once items and deleted
        messages. Direct transfers stay in your Downloads.
      </small>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          void task(async () => {
            if (!chosen.length) throw Error("Select a chat first.");
            if (pin && !(await verifyPin(me.id, String(values.get("pin")))))
              throw Error("Incorrect PIN.");
            const { exportChats, restore } = await import("@/lib/chat/export");
            const password = String(values.get("pass") || "");
            if (format === "restore") {
              const file = values.get("archive") as File;
              const count = await restore(room, chosen, password, file);
              report(
                count +
                  " missing device copies restored. Existing messages unchanged.",
              );
              void inspect();
              return;
            }
            if (
              format !== "protected" &&
              !window.confirm(
                "This readable export contains private data. Anyone with the file can read it, even after messages expire. Continue?",
              )
            )
              return;
            job.current = exportChats(room, chosen, format, password, report);
            await next();
          });
        }}
      >
        <fieldset className="stack exportForm" disabled={working}>
          <details className="settingBox">
            <summary>Chats selected · {chosen.length}</summary>
            <button
              type="button"
              className="link"
              onClick={() =>
                select(
                  chosen.length === contacts.length
                    ? []
                    : contacts.map((p) => p.id),
                )
              }
            >
              {chosen.length === contacts.length
                ? "Clear selection"
                : "Select all"}
            </button>
            {contacts.map((p) => (
              <label key={p.id} className="check">
                <input
                  type="checkbox"
                  checked={selected.includes(p.id)}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...selected, p.id]
                        : selected.filter((i) => i !== p.id),
                    )
                  }
                />
                {p.name} · @{p.handle}
              </label>
            ))}
          </details>
          <label className="settingBox">
            Format
            <select
              aria-label="Export format"
              value={format}
              onChange={(e) => choose(e.target.value as typeof format)}
            >
              <option value="protected">Encrypted backup</option>
              <option value="text">Readable text and calls</option>
              <option value="zip">Readable ZIP with media and calls</option>
              <option value="restore">Restore a backup part</option>
            </select>
          </label>
          {pin && (
            <input
              type="password"
              className="field"
              name="pin"
              required
              placeholder="Cecilia PIN"
            />
          )}
          {format === "restore" && (
            <input required name="archive" type="file" accept=".cecilia" />
          )}
          {(format === "protected" || format === "restore") && (
            <>
              <small>
                Keep the passphrase safe. Restore only fills missing local
                content for the same account and chat key while the message
                still exists. A backup cannot reset a key.
              </small>
              <input
                aria-label="Backup passphrase"
                autoComplete="new-password"
                type="password"
                className="field"
                name="pass"
                required
                minLength={12}
                placeholder="Passphrase · 12+ characters"
              />
            </>
          )}
          <button disabled={!chosen.length} className="primary">
            {format === "restore" ? <ShieldCheck /> : <Download />}
            {format === "restore"
              ? "Restore copies"
              : format === "protected"
                ? "Create backup"
                : "Prepare export"}
          </button>
        </fieldset>
      </form>
      {part && (
        <>
          <a className="primary wrapFile" href={part.url} download={part.name}>
            {part.name}
          </a>
          <button className="link" onClick={() => task(next)}>
            Saved · Continue
          </button>
        </>
      )}
      {!!status && <p role="status">{status}</p>}
    </Dialog>
  );
}
