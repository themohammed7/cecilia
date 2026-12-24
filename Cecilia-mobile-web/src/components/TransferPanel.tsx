import { useSyncExternalStore } from "react";
import type { Room } from "@/lib/chat/room";
import { Dialog } from "./Shared";
const size = (n: number) =>
  n > 1073741824
    ? (n / 1073741824).toFixed(2) + " GB"
    : n > 1048576
      ? (n / 1048576).toFixed(1) + " MB"
      : Math.ceil(n / 1024) + " KB";
export function TransferPanel({ room }: { room: Room }) {
  const t = room.direct,
    s = useSyncExternalStore(t.subscribe, t.read, t.read);
  if (!s) return null;
  const incoming = s.status === "Incoming",
    end = ["Saved", "Sent", "Failed"].includes(s.status);
  function close() {
    if (!incoming && !end && !window.confirm("Cancel direct transfer?")) return;
    if (
      s?.status === "Saved" &&
      !window.confirm("Finished saving? Closing removes the temporary copy.")
    )
      return;
    t.cancel();
  }
  return (
    <Dialog title="Direct transfer" close={close}>
      <strong className="wrapFile">{s.name}</strong>
      <p>
        {size(s.size)} · @{s.peer.handle}
      </p>
      <p>
        {s.error ||
          (s.status === "Saved"
            ? "Received. Save before closing."
            : s.status === "Sent"
              ? "Transfer complete"
              : s.paused
                ? "Paused"
                : s.status === "Waiting"
                  ? "Waiting for acceptance…"
                  : s.status)}
      </p>
      {!end && (
        <small>
          Only transfer files with someone you trust. Both apps must stay open.
          A direct connection may reveal your network address to your contact.
          Files do not go into chat storage.
        </small>
      )}
      {!incoming && (
        <>
          <progress value={s.sent} max={s.size} style={{ width: "100%" }} />
          <small>
            {Math.floor((s.sent * 100) / s.size)}%{" "}
            {s.rate > 0 && !end && !s.paused
              ? " · " +
                size(s.rate) +
                "/s · " +
                Math.ceil((s.size - s.sent) / s.rate) +
                "s left"
              : ""}
          </small>
        </>
      )}
      {incoming && (
        <button className="primary" onClick={t.accept}>
          Accept transfer
        </button>
      )}
      {s.status === "Sending" && (
        <button className="primary" onClick={t.pause}>
          {s.paused ? "Resume" : "Pause"}
        </button>
      )}
      {s.status === "Failed" && t.canRetry && (
        <button className="primary" onClick={t.retry}>
          Retry transfer
        </button>
      )}
      {s.url && (
        <a className="primary" download={s.name} href={s.url}>
          Save to device
        </a>
      )}
      <button className="link" onClick={close}>
        {end ? "Finish transfer" : incoming ? "Decline" : "Cancel transfer"}
      </button>
    </Dialog>
  );
}
