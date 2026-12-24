import { useEffect, useState } from "react";
import { Bell, BellOff, PhoneIncoming, Send } from "lucide-react";
import { pushRpc } from "@/lib/chat/api";
import {
  disablePush,
  enablePush,
  preparePush,
  pushEnabled,
  pushHelp,
  syncPush,
} from "@/lib/chat/notifications";
import { Dialog } from "./Shared";

export function Notifications({
  owner,
  close,
}: {
  owner: string;
  close: () => void;
}) {
  const [enabled, setEnabled] = useState(() => pushEnabled(owner));
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof preparePush>>>();
  const [busy, setBusy] = useState(false);
  const [status, report] = useState("");
  const [attempt, retry] = useState(0);
  const help = pushHelp();
  useEffect(() => {
    if (help) return;
    let active = true;
    void (async () => {
      const on = await syncPush(owner);
      if (!active) return;
      setEnabled(on);
      if (!on) {
        const next = await preparePush();
        if (active) setSetup(next);
      }
    })().catch(() => {
      if (active)
        report(
          "Couldn’t check this device. Check your connection and reopen Notifications.",
        );
    });
    return () => {
      active = false;
    };
  }, [help, owner, attempt]);
  async function act(action: "on" | "off" | "test") {
    setBusy(true);
    report("");
    try {
      if (action === "test") {
        await pushRpc("test");
        report("Test requested. Check your phone’s notification center.");
      } else if (action === "on" && setup) {
        await enablePush(owner, setup);
        setEnabled(true);
        setSetup(undefined);
        report("Notifications are on. Send a test to check delivery.");
      } else if (action === "off") {
        await disablePush();
        setEnabled(false);
        retry((v) => v + 1);
        report("Notifications turned off on this device.");
      }
    } catch (err) {
      if (action === "on") {
        setSetup(undefined);
        retry((v) => v + 1);
      }
      report(
        pushHelp() ||
          (err instanceof Error ? err.message : "Please try again."),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Notifications" close={close}>
      <div className="pushSummary">
        <Bell size={23} aria-hidden="true" />
        <div>
          <strong>{enabled ? "On for this device" : "Message alerts"}</strong>
          <p>
            Get a private alert even when Cecilia is closed. Previews are off by
            default. Turn them on in Privacy and devices for an unlocked
            session.
          </p>
        </div>
        <PhoneIncoming size={23} aria-hidden="true" />
        <div>
          <strong>Voice and video calls</strong>
          <p>
            Tap an alert to open Cecilia and answer while the call is ringing.
          </p>
        </div>
      </div>
      {help ? (
        <p role="status">{help}</p>
      ) : enabled ? (
        <>
          <button
            className="primary"
            disabled={busy}
            onClick={() => void act("test")}
          >
            <Send size={18} />
            Send test notification
          </button>
          <button
            className="option"
            disabled={busy}
            onClick={() => void act("off")}
          >
            <BellOff />
            Turn off on this device
          </button>
        </>
      ) : (
        <button
          className="primary"
          disabled={busy || !setup}
          onClick={() => void act("on")}
        >
          <Bell size={18} />
          Enable notifications
        </button>
      )}
      {status && !help && <small role="status">{status}</small>}
      <small>
        Muted chats and silent calls follow this device’s settings. Your phone
        controls sound and lock screen visibility.
      </small>
    </Dialog>
  );
}
