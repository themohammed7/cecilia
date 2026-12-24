import { formatStamp } from "./Shared";
import { useState, useEffect } from "react";
import { RefreshCw, Search } from "lucide-react";
import { rpc } from "@/lib/chat/api";
import { errorText } from "@/lib/chat/types";
import { Dialog } from "./Shared";
type User = {
  id: string;
  name: string;
  handle: string;
  suspended: boolean;
  reports: number;
};
type Dashboard = {
  databaseBytes?: number;
  waiting?: number;
  released?: number;
  config: {
    uploads_paused?: boolean;
    maintenance?: boolean;
    upload_budget?: number;
    registration: boolean;
    stories: boolean;
    announcement: string;
  };
  online: number;
  bytes: number;
  users: User[];
  reports: { handle: string; reason: string; created: string }[];
  recent: { handle: string; event: string; created: string }[];
};
type Change = {
  target: User;
  operation: "Suspend" | "Restore" | "Resolve" | "Delete" | "Revoke";
};
export function Management({ me, close }: { me: string; close: () => void }) {
  const [data, show] = useState<Dashboard>();
  const [error, setError] = useState("");
  const [search, filter] = useState("");
  const [change, select] = useState<Change>();
  const [busy, wait] = useState(false);
  const [version, refresh] = useState(0);
  useEffect(() => {
    let alive = true;
    rpc<Dashboard>("admin_list")
      .then((v) => {
        if (alive) {
          show(v);
          setError("");
        }
      })
      .catch((e) => {
        if (alive) setError(errorText(e));
      });
    return () => {
      alive = false;
    };
  }, [version]);
  async function apply() {
    if (!change || busy) return;
    wait(true);
    try {
      const confirm =
        change.operation === "Delete"
          ? window.prompt(
              "Permanently delete this user and their messages? Type their exact username to confirm.",
            )
          : undefined;
      if (change.operation === "Delete" && confirm !== change.target.handle)
        return;
      await rpc("admin_" + change.operation.toLowerCase(), {
        peer: change.target.id,
        confirm,
      });
      select(undefined);
      refresh((v) => v + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog title="Manage users" close={close}>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {change ? (
        <>
          <strong>
            {change.operation}{" "}
            {change.operation === "Resolve" ? "reports for " : ""}@
            {change.target.handle}?
          </strong>
          <p>
            {change.operation === "Revoke"
              ? "Sign this user out of all Cecilia sessions. They can log in again."
              : change.operation === "Delete"
                ? "This permanently deletes the suspended account and its chats for both participants."
                : change.operation === "Suspend"
                  ? "They will lose access to Cecilia until restored."
                  : "Resolve" === change.operation
                    ? "Close all open reports for this account."
                    : "This person can sign in and chat again."}
          </p>
          <button className="primary" disabled={busy} onClick={apply}>
            Confirm {change.operation.toLowerCase()}
          </button>
          <button
            className="textButton"
            disabled={busy}
            onClick={() => select(undefined)}
          >
            Cancel
          </button>
        </>
      ) : data ? (
        <>
          <div className="row">
            <small className="grow">
              {data.users.length} users ·{" "}
              {data.users.filter((u) => u.suspended).length} suspended ·{" "}
              {data.reports.length} reports
            </small>
            <button
              title="Refresh users"
              className="icon"
              onClick={() => refresh((v) => v + 1)}
            >
              <RefreshCw />
            </button>
          </div>
          <small>
            {data.online} online · {(data.bytes / 1048576).toFixed(1)} MB of
            attachments and updates
          </small>
          {typeof data.databaseBytes === "number" && (
            <details className="settingBox">
              <summary>
                Delivery and storage ·{" "}
                {(data.databaseBytes / 1048576).toFixed(1)} MB
              </summary>
              <progress
                max={400}
                value={data.databaseBytes / 1048576}
                style={{ width: "100%" }}
              />
              <small>
                {data.databaseBytes >= 335544320
                  ? "Nearly full. Consider pausing uploads. "
                  : ""}
                New chat and story media pause near 400 MB of database usage.
                This measures database space only. Check hosting dashboards for
                transfer and compute limits.
              </small>
              <small>
                {data.waiting} waiting for local delivery · {data.released} on
                devices
              </small>
              <form
                className="stack"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  if (
                    !window.confirm(
                      "Apply these delivery settings for all Cecilia users?",
                    )
                  )
                    return;
                  wait(true);
                  try {
                    await rpc("admin_delivery", {
                      pause: form.has("pause"),
                      maintenance: form.has("maintenance"),
                      budget: Number(form.get("budget")),
                    });
                    refresh((v) => v + 1);
                  } catch (e) {
                    setError(errorText(e));
                  } finally {
                    wait(false);
                  }
                }}
              >
                <label>
                  Stored media allowance per user (MB)
                  <span className="field">
                    <input
                      name="budget"
                      type="number"
                      required
                      min="1"
                      max="350"
                      defaultValue={data.config.upload_budget ?? 100}
                    />
                  </span>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    name="pause"
                    defaultChecked={data.config.uploads_paused}
                  />
                  Pause chat and story uploads
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    name="maintenance"
                    defaultChecked={data.config.maintenance}
                  />
                  Maintenance · pause user messages, invitations and posts
                </label>
                <button className="primary" disabled={busy}>
                  Save delivery settings
                </button>
              </form>
            </details>
          )}
          <details className="settingBox">
            <summary>Registration and announcements</summary>
            <form
              className="stack"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                wait(true);
                try {
                  await rpc("admin_config", {
                    registration: form.has("registration"),
                    stories: form.has("stories"),
                    announcement: form.get("message"),
                  });
                  refresh((n) => n + 1);
                } catch (err) {
                  setError(errorText(err));
                } finally {
                  wait(false);
                }
              }}
            >
              <label className="check">
                <input
                  type="checkbox"
                  name="registration"
                  defaultChecked={data.config.registration}
                />
                Allow new profiles
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  name="stories"
                  defaultChecked={data.config.stories}
                />
                Enable status updates
              </label>
              <textarea
                className="editBody"
                name="message"
                aria-label="Announcement"
                maxLength={280}
                placeholder="Announcement for all users"
                defaultValue={data.config.announcement}
              />
              <button className="primary" disabled={busy}>
                Save settings
              </button>
            </form>
          </details>
          <span className="field">
            <Search />
            <input
              type="search"
              value={search}
              onChange={(e) => filter(e.target.value)}
              placeholder="Search users"
            />
          </span>
          <div className="manageList">
            {data.users
              .filter((u) =>
                (u.name + " @" + u.handle)
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((u) => (
                <div className="managed" key={u.id}>
                  <div className="row">
                    <div className="grow truncate">
                      <strong>{u.name}</strong>
                      <small>
                        @{u.handle} ·{" "}
                        {me === u.id
                          ? "Admin"
                          : u.suspended
                            ? "Suspended"
                            : "Active"}
                      </small>
                    </div>
                    {u.id !== me && (
                      <button
                        className="textButton"
                        onClick={() =>
                          select({
                            target: u,
                            operation: u.suspended ? "Restore" : "Suspend",
                          })
                        }
                      >
                        {u.suspended ? "Restore" : "Suspend"}
                      </button>
                    )}
                  </div>
                  {u.id !== me && !u.suspended && (
                    <button
                      className="textButton"
                      onClick={() => select({ target: u, operation: "Revoke" })}
                    >
                      Revoke sessions
                    </button>
                  )}
                  {u.suspended && (
                    <button
                      className="textButton danger"
                      onClick={() => select({ target: u, operation: "Delete" })}
                    >
                      Delete suspended user
                    </button>
                  )}
                  {!!u.reports && (
                    <div>
                      {data.reports
                        .filter((r) => r.handle === u.handle)
                        .map((r, i) => (
                          <small key={i}>
                            {r.reason} · {formatStamp(r.created)}
                          </small>
                        ))}
                      {u.id !== me && (
                        <button
                          className="textButton"
                          onClick={() =>
                            select({ target: u, operation: "Resolve" })
                          }
                        >
                          Resolve reports
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
          </div>
          <strong>Recent actions</strong>
          {data.recent.length === 0 && <small>No actions yet</small>}
          {data.recent.map((r, i) => (
            <small key={i}>
              {r.event} · @{r.handle} · {formatStamp(r.created)}
            </small>
          ))}
        </>
      ) : (
        !error && <small>Loading users…</small>
      )}
    </Dialog>
  );
}
export function Blocked({
  close,
  refresh,
}: {
  close: () => void;
  refresh: () => void;
}) {
  const [users, setUsers] = useState<{ id: string; handle: string }[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    rpc<{ id: string; handle: string }[]>("blocked")
      .then(setUsers)
      .catch((e) => setError(errorText(e)));
  }, []);
  return (
    <Dialog title="Blocked contacts" close={close}>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {users && !users.length && <p>No blocked contacts</p>}
      {users?.map((u) => (
        <div className="row" key={u.id}>
          <strong className="grow">@{u.handle}</strong>
          <button
            className="textButton"
            onClick={async () => {
              try {
                await rpc("unblock", { peer: u.id });
                setUsers((l) => l?.filter((p) => p.id !== u.id));
                refresh();
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            Unblock
          </button>
        </div>
      ))}
    </Dialog>
  );
}
