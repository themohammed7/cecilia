import { formatTime } from "./Shared";
import { useEffect, useState } from "react";
import {
  rpc,
  local,
  accounts,
  otherSessions,
  listDevices,
  changePassword,
} from "@/lib/chat/api";
import {
  errorText,
  type Contact,
  type Identity,
  type Privacy,
} from "@/lib/chat/types";
import type { Room } from "@/lib/chat/room";
import { Dialog } from "./Shared";
import { Check, Clock3, X, Link2 } from "lucide-react";

const lengths = new Map([
  [12, "12 hours"],
  [24, "24 hours"],
  [168, "7 days"],
  [2160, "90 days"],
  [0, "Keep until deleted"],
]);
export function Duration({ room, peer }: { room: Room; peer: Contact }) {
  const [message, set] = useState("");
  const [busy, wait] = useState(false);
  const [hours, choose] = useState(12);
  async function submit(action: string) {
    wait(true);
    set("");
    try {
      await room.action(action, {
        peer: peer.id,
        proposal: peer.proposal,
        hours,
      });
    } catch (e) {
      set(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details className="settingBox" open={!!peer.proposal}>
      <summary>
        <Clock3 size={17} /> Disappearing messages · {lengths.get(peer.hours)}
      </summary>
      <p>
        Both people must agree. This affects new messages only, including
        starred messages and files.
      </p>
      {peer.proposal ? (
        <>
          <strong>
            {peer.proposer === room.me.id
              ? "You proposed"
              : peer.name + " proposes"}{" "}
            · {lengths.get(peer.proposed!)}
          </strong>
          <div className="row">
            {peer.proposer !== room.me.id && (
              <button
                disabled={busy}
                className="primary"
                onClick={() => submit("agree")}
              >
                <Check /> Agree
              </button>
            )}
            <button
              disabled={busy}
              className="option"
              onClick={() => submit("decline")}
            >
              <X />
              {peer.proposer === room.me.id ? "Cancel change" : "Decline"}
            </button>
          </div>
        </>
      ) : (
        <>
          <select
            aria-label="New message duration"
            value={hours}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {Array.from(lengths, ([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
          <button
            className="textButton"
            disabled={busy || hours === peer.hours}
            onClick={() => submit("propose")}
          >
            Request change
          </button>
        </>
      )}
      {message && <p className="error">{message}</p>}
    </details>
  );
}
export function MyCode({
  handle,
  close,
}: {
  handle: string;
  close: () => void;
}) {
  const [qr, load] = useState("");
  const link = local ? "@" + handle : location.origin + "/?chat=" + handle;
  useEffect(() => {
    void import("qrcode")
      .then((q) => q.toDataURL(link, { width: 320, margin: 3 }))
      .then(load)
      .catch(() => {});
  }, [link]);
  return (
    <Dialog title="My contact code" close={close}>
      {qr && (
        <div
          className="qrCode"
          style={{ backgroundImage: "url(" + qr + ")" }}
        />
      )}
      <strong>@{handle}</strong>
      <small>
        {local
          ? "New testers need a separate device invitation first. Share this username with signed-in users."
          : "Scan this link to start a chat."}
      </small>
      <button
        className="primary"
        onClick={async () => {
          try {
            if (navigator.share) await navigator.share({ text: link });
            else await navigator.clipboard.writeText(link);
          } catch {}
        }}
      >
        <Link2 />
        Share {local ? "username" : "profile link"}
      </button>
    </Dialog>
  );
}
export const pref = (id: string, field: string) =>
  "cecilia:" + id + ":" + field;
export function readList(id: string, field: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(pref(id, field)) || "[]");
  } catch {
    return [];
  }
}
export function flag(id: string, field: string, active: boolean) {
  if (active) localStorage.setItem(field + ":" + id, "yes");
  else localStorage.removeItem(field + ":" + id);
}
async function pinDigest(pin: string, salt: string) {
  const encode = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encode.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const digest = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: encode.encode(salt),
      iterations: 600000,
    },
    key,
    256,
  );
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}
export async function verifyPin(id: string, pin: string) {
  const stored = localStorage.getItem(pref(id, "pin"));
  if (!stored) return true;
  const [salt, hash] = stored.split(".");
  return (await pinDigest(pin, salt)) === hash;
}
// A local device prompt for the screen curtain. Login and recovery still use the account flow.
async function enrollDevice(me: Identity) {
  const credential = await navigator.credentials.create({
    publicKey: {
      rp: { name: "Cecilia" },
      user: {
        id: new TextEncoder().encode(me.id),
        name: me.handle,
        displayName: me.name,
      },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
      },
      timeout: 60000,
      attestation: "none",
    },
  });
  if (!credential) throw Error("No device credential available.");
  localStorage.setItem(pref(me.id, "device"), credential.id);
}
async function devicePrompt(id: string) {
  const stored = localStorage.getItem(pref(id, "device"));
  if (!stored) return false;
  const raw = Uint8Array.from(
    atob(stored.replace(/-/g, "+").replace(/_/g, "/")),
    (c) => c.charCodeAt(0),
  );
  const result = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: "public-key", id: raw }],
      userVerification: "required",
      timeout: 60000,
    },
  });
  return result?.id === stored;
}
export function ScreenLock({
  id,
  unlock,
  exit,
}: {
  id: string;
  unlock: () => void;
  exit: () => void;
}) {
  const [error, set] = useState("");
  const [busy, wait] = useState(false);
  return (
    <div className="guard">
      <form
        className="stack sheet"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const pin = String(new FormData(e.currentTarget).get("pin"));
          wait(true);
          if (await verifyPin(id, pin)) unlock();
          else {
            set("Incorrect PIN.");
            setTimeout(() => wait(false), 1500);
          }
        }}
      >
        <h2>Cecilia is locked</h2>
        <label>
          Device PIN
          <span className="field">
            <input
              name="pin"
              required
              type="password"
              inputMode="numeric"
              autoComplete="off"
            />
          </span>
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          Unlock
        </button>
        {localStorage.getItem(pref(id, "device")) && (
          <button
            type="button"
            className="option"
            onClick={async () => {
              try {
                if (await devicePrompt(id)) {
                  unlock();
                  return;
                }
              } catch {}
              set("Device prompt unavailable. Use your PIN.");
            }}
          >
            Use device authentication
          </button>
        )}
        <button type="button" className="textButton" onClick={exit}>
          Log out
        </button>
      </form>
    </div>
  );
}
const options: [keyof Privacy, string][] = [
  ["email", "Find me by exact email"],
  ["number", "Find me by phone number"],
  ["hideSeen", "Hide my last seen"],
  ["hideOnline", "Hide my online status"],
  ["hidePhoto", "Hide my profile photo"],
  ["hideAbout", "Hide my About text"],
  ["noReads", "Hide chat read receipts"],
];
export function PrivacySettings({
  me,
  close,
  save,
}: {
  me: Identity;
  close: () => void;
  save: (m: Identity) => void;
}) {
  const [devices, display] = useState<Awaited<ReturnType<typeof listDevices>>>(
    [],
  );
  const [usage, storage] = useState<Record<string, number>>();
  const [settings, update] = useState<Privacy>(me.privacy ?? {});
  const [msg, set] = useState("");
  const [busy, wait] = useState(false);
  const pinKey = pref(me.id, "pin");
  const hasPin = !!localStorage.getItem(pinKey);
  const [enrolled, enroll] = useState(
    () => !!localStorage.getItem(pref(me.id, "device")),
  );
  async function action(task: () => Promise<void>) {
    wait(true);
    set("");
    try {
      await task();
    } catch (e) {
      set(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog title="Privacy and devices" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          void action(async () => {
            const phone = String(data.get("phone")).replace(/[ ()-]/g, "");
            if ((phone || settings.number) && !/^\+[1-9]\d{6,14}$/.test(phone))
              throw Error(
                "Use a country code, for example +91 followed by your number.",
              );
            const pin = String(data.get("newpin") ?? "");
            const remove = data.has("remove");
            if (
              (pin || remove) &&
              hasPin &&
              !(await verifyPin(me.id, String(data.get("pin"))))
            )
              throw Error("Incorrect device PIN.");
            const salt = crypto.randomUUID();
            const digest = pin ? await pinDigest(pin, salt) : "";
            await rpc("privacy", { prefs: settings, phone });
            if (remove) {
              localStorage.removeItem(pinKey);
              localStorage.removeItem(pref(me.id, "device"));
              localStorage.removeItem(pref(me.id, "locked"));
            } else if (pin) localStorage.setItem(pinKey, salt + "." + digest);
            for (const f of [
              "preview",
              "lite",
              "reduce",
              "large",
              "square",
              "quiet",
              "system",
            ])
              flag(me.id, f, data.has(f));
            localStorage.setItem(
              "privacyScreen:" + me.id,
              data.has("privacyScreen") ? "on" : "off",
            );
            localStorage.setItem("ring:" + me.id, String(data.get("ring")));
            save({ ...me, privacy: settings, phone });
            close();
          });
        }}
      >
        <label>
          Phone number · optional
          <span className="field">
            <input
              name="phone"
              type="tel"
              placeholder="+91 …"
              defaultValue={me.phone ?? ""}
            />
          </span>
        </label>
        <small>
          Numbers are unverified. Confirm the username separately before sharing
          anything private.
        </small>
        {options.map(([k, v]) => (
          <label key={k} className="check">
            <input
              type="checkbox"
              checked={!!settings[k]}
              onChange={(e) => update({ ...settings, [k]: e.target.checked })}
            />
            {v}
          </label>
        ))}
        <strong>On this browser</strong>
        {Object.entries({
          privacyScreen: "Hide Cecilia when switching apps",
          preview:
            "Show message text in alerts when Cecilia is running and unlocked",
          quiet: "Silent incoming calls",
          lite: "Data saver and lightweight effects",
          reduce: "Reduce animations",
          large: "Larger message text",
          square: "Less rounded bubbles",
          system: "Follow system appearance",
        }).map(([k, v]) => (
          <label className="check" key={k}>
            <input
              name={k}
              type="checkbox"
              defaultChecked={
                k === "privacyScreen"
                  ? localStorage.getItem("privacyScreen:" + me.id) !== "off"
                  : !!localStorage.getItem(k + ":" + me.id)
              }
            />
            {v}
          </label>
        ))}
        <label className="settingBox">
          Ringtone
          <select
            name="ring"
            defaultValue={localStorage.getItem("ring:" + me.id) ?? "Glimmer"}
          >
            <option>Glimmer</option>
            <option>Chimes</option>
            <option>Pulse</option>
          </select>
        </label>
        <details className="settingBox">
          <summary>App and chat lock</summary>
          <small>
            Locks the screen in this browser when you switch away. Keep using a
            device passcode to protect stored data.
          </small>
          {hasPin && (
            <>
              <label>
                Current device PIN
                <span className="field">
                  <input
                    name="pin"
                    type="password"
                    autoComplete="off"
                    inputMode="numeric"
                  />
                </span>
              </label>
              <label className="check">
                <input type="checkbox" name="remove" /> Remove PIN and chat
                locks
              </label>
            </>
          )}
          <label>
            New PIN · 6 to 12 digits
            <span className="field">
              <input
                name="newpin"
                inputMode="numeric"
                type="password"
                autoComplete="new-password"
                pattern="[0-9]{6,12}"
              />
            </span>
          </label>
        </details>
        {hasPin && "PublicKeyCredential" in window && (
          <>
            <button
              type="button"
              className="option"
              disabled={busy}
              onClick={() =>
                action(async () => {
                  if (enrolled) {
                    localStorage.removeItem(pref(me.id, "device"));
                    enroll(false);
                    return;
                  }
                  if (
                    !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
                  )
                    throw Error("Use your PIN on this browser.");
                  await enrollDevice(me);
                  enroll(true);
                })
              }
            >
              {enrolled ? "Disable" : "Enable"} device authentication
            </button>
            <small>
              This screen shortcut uses your device lock where supported. It
              applies only on this site address.
            </small>
          </>
        )}
        <button disabled={busy} className="primary">
          Save preferences
        </button>
      </form>
      <details
        className="settingBox"
        onToggle={(e) => {
          if (e.currentTarget.open)
            void action(async () => storage(await rpc("storage")));
        }}
      >
        <summary>Manage storage</summary>
        {usage &&
          Object.entries(usage).map(([k, v]) => (
            <small key={k}>
              {k} · {(v / 1048576).toFixed(2)} MB
            </small>
          ))}
        <small>
          To free space, remove your own messages in Search → Media and files,
          delete a status, or restore the default wallpaper.
        </small>
      </details>
      {accounts && (
        <details
          className="settingBox"
          onToggle={(e) => {
            if (e.currentTarget.open)
              void action(async () => display(await listDevices()));
          }}
        >
          <summary>Active test sessions</summary>
          {devices.map((d) => (
            <div className="row" key={d.id}>
              <small className="grow">
                {d.slot ? "Phone " + d.slot : "Laptop"} ·{" "}
                {formatTime(d.started)}
              </small>
              {d.current ? (
                <strong>Current</strong>
              ) : (
                <button
                  className="textButton"
                  onClick={() =>
                    action(async () => display(await listDevices(d.id)))
                  }
                >
                  Sign out
                </button>
              )}
            </div>
          ))}
        </details>
      )}
      {msg && <p role="status">{msg}</p>}
      {local && "Notification" in window && (
        <button
          className="option"
          onClick={async () =>
            set("Notifications · " + (await Notification.requestPermission()))
          }
        >
          Enable notifications
        </button>
      )}
      {(!local || accounts) && (
        <>
          <button
            className="option"
            disabled={busy}
            onClick={() =>
              action(async () => {
                await otherSessions();
                set("Other sessions signed out.");
              })
            }
          >
            Sign out other sessions
          </button>
          <details className="settingBox">
            <summary>Change password</summary>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget,
                  data = new FormData(form);
                void action(async () => {
                  await changePassword(
                    me.email,
                    String(data.get("old")),
                    String(data.get("new")),
                  );
                  form.reset();
                  set("Password updated.");
                });
              }}
            >
              <label>
                Current password
                <span className="field">
                  <input
                    name="old"
                    type="password"
                    autoComplete="current-password"
                    required
                  />
                </span>
              </label>
              <label>
                New password
                <span className="field">
                  <input
                    name="new"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={256}
                  />
                </span>
              </label>
              <button className="primary" disabled={busy}>
                Update password
              </button>
            </form>
          </details>
        </>
      )}
    </Dialog>
  );
}
