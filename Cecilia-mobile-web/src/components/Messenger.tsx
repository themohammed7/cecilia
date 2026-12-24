import { formatStamp, usePhoneViewport } from "./Shared";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  AtSign,
  ArrowLeft,
  MessagesSquare,
  Heart,
  FolderOpen,
  CircleDashed,
  CircleUserRound,
  ContactRound,
  Phone,
  Video,
  Fingerprint,
  QrCode,
  Archive,
  BellOff,
  Bell,
  Mail,
  Lock,
  Camera,
  Ban,
  Flag,
  Shield,
  UserRoundPen,
  Palette,
  Pin,
  PinOff,
  Check,
  ChevronRight,
  Copy,
  KeyRound,
  LockKeyhole,
  LogOut,
  MessageCirclePlus,
  Plus,
  Search,
  ShieldCheck,
  RefreshCw,
  Trash2,
  UserRoundPlus,
  X,
} from "lucide-react";
import {
  deleteAccount,
  rpc,
  local,
  paired,
  accounts,
  activateAdmin,
} from "@/lib/chat/api";
import { Room, type Friend } from "@/lib/chat/room";
import { errorText, type Identity, type Profile } from "@/lib/chat/types";
import { Logo } from "./Logo";
import { usePageHistory } from "./usePageHistory";
import { Avatar, Dialog, formatTime } from "./Shared";
import { CallView } from "./CallView";
import { Management, Blocked } from "./Management";
import { Notifications } from "./Notifications";
import { syncPush, expireMutes } from "@/lib/chat/notifications";
import { photoTypes, preparePhoto } from "@/lib/chat/photos";
import { Appearance, useAppearance } from "./Appearance";
import {
  MyCode,
  Duration,
  PrivacySettings,
  ScreenLock,
  readList,
  pref,
  flag,
} from "./Settings";
import { Updates } from "./Updates";
import { Storage } from "./Storage";
import { TransferPanel } from "./TransferPanel";
import { removeDeviceCopies } from "@/lib/chat/vault";
import { callLog } from "@/lib/chat/calls";
import { Thread } from "./Thread";

type Props = {
  me: Identity;
  created: boolean;
  toggle: ReactNode;
  exit: () => Promise<void>;
  reset: () => void;
};
const chatFilters = ["All", "Unread", "Favorites", "Archived"] as const;
type Panel =
  | "actions"
  | "storage"
  | "privacy"
  | "qr"
  | "manage"
  | "activate"
  | "edit"
  | "block"
  | "blocked"
  | "report"
  | "themes"
  | "appearance"
  | "invite"
  | "notifications"
  | "delete"
  | "recovery"
  | "details"
  | "shared"
  | "remove"
  | "welcome"
  | null;
function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="icon"
      title={copied ? "Copied" : "Copy"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          window.prompt("Copy this value", value);
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
    </button>
  );
}
export function Messenger({
  me: initial,
  created,
  toggle,
  exit,
  reset,
}: Props) {
  usePhoneViewport();
  const [me, setMe] = useState(initial);
  const [draftPhoto, preview] = useState<string | null>();
  const defaults = useAppearance(initial);
  const [chatFilter, setChatFilter] =
    useState<(typeof chatFilters)[number]>("All");
  const [targets, selectTargets] = useState<string[]>([]);
  const hold = useRef<{ x: number; y: number; timer: number } | null>(null);
  const swallowed = useRef(false);
  const pull = useRef<number | null>(null);
  const [pullSize, pulling] = useState(0);
  function cancelHold() {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  }
  function actions(contact: string) {
    cancelHold();
    swallowed.current = true;
    window.setTimeout(() => {
      swallowed.current = false;
    }, 550);
    if (locks.includes(contact) && hasPin()) {
      chooseChat(contact);
      return;
    }
    selectTargets([contact]);
    show("actions");
  }
  function refreshList() {
    room.refresh();
    room.notify("Refreshing chats…");
  }
  const [favorites, setFavorites] = useState(() =>
    readList(me.id, "favorites"),
  );
  const [locked, lock] = useState(
    () => !!localStorage.getItem(pref(me.id, "pin")),
  );
  const [archives, setArchives] = useState(() => readList(me.id, "archive"));
  const [marked, mark] = useState(() => readList(me.id, "unread"));
  const [locks, setLocks] = useState(() => readList(me.id, "locked"));
  const savedPins = "mayfly-pins:" + me.id;
  const [pins, setPins] = useState<string[]>(() =>
    JSON.parse(localStorage.getItem(savedPins) || "[]"),
  );
  const [room] = useState(() => new Room(me, reset));
  const {
    friends,
    id,
    loading,
    offline,
    history,
    now,
    toast,
    call,
    announcement,
    stories,
    pending,
  } = useSyncExternalStore(room.subscribe, room.read, room.read);
  const params = new URLSearchParams(location.search);
  const profileParam = params.get("chat") ?? "";
  const adminLink = !paired && params.get("admin") === "1";
  const [tab, tabTo] = useState(adminLink && !created ? "Profile" : "Chats");
  const [panel, setPanel] = useState<Panel>(
    created ? "welcome" : adminLink ? "manage" : profileParam ? "invite" : null,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const [lookup, fill] = useState(
    () => new URLSearchParams(location.search).get("chat") ?? "",
  );
  const phonebook = (
    navigator as Navigator & {
      contacts?: {
        select: (
          properties: string[],
          options: { multiple: boolean },
        ) => Promise<{ tel?: string[]; email?: string[] }[]>;
      };
    }
  ).contacts;
  const detector = (
    window as Window & {
      BarcodeDetector?: new (options: { formats: string[] }) => {
        detect: (source: ImageBitmap) => Promise<{ rawValue: string }[]>;
      };
    }
  ).BarcodeDetector;
  const [safety, setSafety] = useState("");
  const peer = friends.find((p) => p.id === id);
  const is = (field: string) => !!localStorage.getItem(field + ":" + me.id);
  const hasPin = () => !!localStorage.getItem(pref(me.id, "pin"));
  useEffect(() => {
    room.setLocked(locked);
    room.refresh();
  }, [locked, room]);
  useEffect(() => room.connect(), [room]);
  useEffect(() => {
    const tick = () => {
      if (expireMutes(me.id)) void syncPush(me.id).catch(() => {});
    };
    tick();
    const timer = setInterval(tick, 60000);
    const sync = () => {
      void syncPush(me.id).catch(() => {});
    };
    sync();
    window.addEventListener("online", sync);
    return () => {
      window.removeEventListener("online", sync);
      clearInterval(timer);
    };
  }, [me.id]);
  useEffect(() => {
    if (local || locked || loading) return;
    const open = (data: { owner?: string; peer?: string; reply?: boolean }) => {
      if (data.owner !== me.id || !data.peer) return;
      room.refresh();
      if (!friends.some((p) => p.id === data.peer && p.status === "chat"))
        return;
      if (locks.includes(data.peer)) return;
      tabTo("Chats");
      setChatFilter("All");
      setFilter("");
      setPanel(null);
      room.select(data.peer);
      if (data.reply)
        setTimeout(() => {
          if (room.state.id === data.peer)
            document
              .querySelector<HTMLElement>(
                '[role="textbox"][aria-label="Message"]',
              )
              ?.focus();
        }, 240);
    };
    const hash = new URLSearchParams(location.hash.slice(1));
    if (hash.has("alert")) {
      window.history.replaceState(
        window.history.state,
        "",
        location.pathname + location.search,
      );
      queueMicrotask(() =>
        open({
          reply: hash.has("reply"),
          owner: hash.get("alert") ?? "",
          peer: hash.get("peer") ?? "",
        }),
      );
    }
    const receive = (event: MessageEvent) => {
      if (event.data?.type === "cecilia-preview" && event.ports[0]) {
        const { peer, owner, created } = event.data;
        const answer = () => {
          const p = room.state.friends.find(
            (f) => f.id === peer && f.status === "chat",
          );
          const allowed =
            owner === me.id &&
            p?.last &&
            p.last.sender === peer &&
            !p.last.deleted &&
            !p.last.once_only &&
            Date.parse(p.last.expires) > Date.now() &&
            Math.abs(Date.parse(p.last.created) - Date.parse(created)) < 2000 &&
            !!localStorage.getItem("preview:" + me.id) &&
            !localStorage.getItem(pref(me.id, "pin")) &&
            !locks.includes(peer) &&
            room.canPreview;
          event.ports[0].postMessage(
            allowed && p
              ? p.name + " · " + (p.preview || "Message").slice(0, 110)
              : "",
          );
        };
        const previous = room.state.friends.find((f) => f.id === peer)?.last;
        if (
          owner === me.id &&
          localStorage.getItem("preview:" + me.id) &&
          !localStorage.getItem(pref(me.id, "pin")) &&
          (!previous ||
            Date.parse(previous.created) < Date.parse(created) - 2000)
        ) {
          room.refresh();
          window.setTimeout(answer, 430);
        } else answer();
      }
      if (event.data?.type === "cecilia-open") open(event.data);
    };
    navigator.serviceWorker?.addEventListener("message", receive);
    return () =>
      navigator.serviceWorker?.removeEventListener("message", receive);
  }, [locked, loading, friends, me.id, room, locks]);
  // An assignment made in Supabase doesn't invalidate the current session.
  // Recheck only the signed-in profile and preserve local keys and preferences.
  useEffect(() => {
    if (paired || locked) return;
    let revision = 0;
    const refreshRole = async () => {
      if (document.hidden) return;
      const request = ++revision;
      try {
        const profile = await rpc<Profile | null>("profile");
        if (request !== revision || profile?.id !== me.id) return;
        const admin = profile.admin === true;
        setMe((current) =>
          current.admin === admin ? current : { ...current, admin },
        );
      } catch {
        // An unavailable connection is not a change of permissions.
        // All management actions are still authorized by the database.
      }
    };
    if (tab === "Profile" && (panel === null || panel === "manage"))
      void refreshRole();
    window.addEventListener("focus", refreshRole);
    document.addEventListener("visibilitychange", refreshRole);
    return () => {
      revision++;
      window.removeEventListener("focus", refreshRole);
      document.removeEventListener("visibilitychange", refreshRole);
    };
  }, [locked, me.id, panel, tab]);
  useEffect(() => {
    const screen = () => {
      document.documentElement.classList.toggle(
        "concealed",
        document.hidden &&
          localStorage.getItem("privacyScreen:" + me.id) !== "off",
      );
      if (
        document.hidden &&
        !room.calls.current &&
        localStorage.getItem(pref(me.id, "pin"))
      ) {
        lock(true);
        room.select(null);
        setPanel(null);
      }
    };
    document.addEventListener("visibilitychange", screen);
    const sys = matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      if (localStorage.getItem("system:" + me.id))
        document.documentElement.classList.toggle("light", sys.matches);
    };
    apply();
    sys.addEventListener("change", apply);
    return () => {
      document.documentElement.classList.remove("concealed");
      document.removeEventListener("visibilitychange", screen);
      sys.removeEventListener("change", apply);
    };
  }, [me, room]);
  function chooseChat(target: string) {
    localStorage.removeItem(pref(me.id, "hidden:" + target));
    if (hasPin() && locks.includes(target)) {
      room.setLocked(true);
      lock(true);
    }
    if (marked.includes(target)) flip("unread", marked, mark, target);
    room.select(target);
  }
  const previousPage = usePageHistory(tab, id, {
    locked,
    restore(page) {
      setError("");
      setPanel(null);
      tabTo(page.tab);
      if (
        page.peer &&
        friends.some((f) => f.id === page.peer && f.status === "chat")
      ) {
        chooseChat(page.peer);
      } else {
        room.select(null);
      }
    },
    dismissFilter() {
      if (id) return false;
      if (filter) {
        setFilter("");
        return true;
      }
      if (tab === "Chats" && chatFilter !== "All") {
        setChatFilter("All");
        return true;
      }
      return false;
    },
    backAtHome() {
      room.notify("Press Back again to leave Cecilia");
    },
  });
  function flip(
    key: string,
    values: string[],
    update: (ids: string[]) => void,
    target: string,
  ) {
    const next = values.includes(target)
      ? values.filter((i) => i !== target)
      : [...values, target];
    localStorage.setItem(pref(me.id, key), JSON.stringify(next));
    update(next);
  }
  function navigate(next: string) {
    tabTo(next);
    setFilter("");
    setChatFilter("All");
    room.select(null);
  }
  const navigation = [
    ["Chats", MessagesSquare],
    ["Updates", CircleDashed],
    ["Contacts", ContactRound],
    ["Calls", Phone],
    ["Profile", CircleUserRound],
  ] as const;
  const logs = tab === "Calls" ? callLog(me.id) : [];
  const nav = !paired && (
    <nav className="dock" aria-label="Main">
      {navigation.map(([name, Icon]) => (
        <button
          key={name}
          onClick={() => navigate(name)}
          aria-current={tab === name ? "page" : undefined}
        >
          <span>
            <Icon size={21} />
          </span>
          {name}
        </button>
      ))}
    </nav>
  );
  useEffect(() => {
    if (!peer || panel !== "details") return;
    let active = true;
    room
      .reviewKey(peer)
      .then((c) => {
        if (active) setSafety(c.safety);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [panel, peer, room]);
  function show(next: Panel) {
    if (next === "edit") preview(undefined);
    setPanel(next);
    setError("");
    setSafety("");
  }
  const close = () => {
    if (busy) return;
    if (adminLink && panel === "manage") {
      const url = new URL(location.href);
      url.searchParams.delete("admin");
      window.history.replaceState(window.history.state, "", url);
    }
    show(null);
  };
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      show(null);
    } catch (e) {
      if (panel) setError(errorText(e));
      else room.notify(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function respond(p: Friend, accept: boolean) {
    await run(async () => {
      await room.action(accept ? "accept" : "remove", { peer: p.id });
      if (accept) room.select(p.id);
    });
  }
  const selected = friends.filter(
    (p) => p.status === "chat" && targets.includes(p.id),
  );
  const single = selected.length === 1 ? selected[0] : null;
  const toggled = (
    list: string[],
    active = !targets.every((i) => list.includes(i)),
  ) => [
    ...list.filter((i) => !targets.includes(i)),
    ...(active ? targets : []),
  ];
  function listChange(
    key: string,
    values: string[],
    apply: (v: string[]) => void,
    active?: boolean,
  ) {
    const next = toggled(values, active);
    localStorage.setItem(
      key === "pins" ? savedPins : pref(me.id, key),
      JSON.stringify(next),
    );
    apply(next);
  }
  function muted(p: Friend) {
    return !!localStorage.getItem("muted:" + me.id + ":" + p.id);
  }
  function mute(hours: number) {
    for (const p of selected) {
      const key = "muted:" + me.id + ":" + p.id;
      if (hours === 0) localStorage.removeItem(key);
      else
        localStorage.setItem(
          key,
          hours < 0 ? "yes" : String(now + hours * 3600000),
        );
    }
    void syncPush(me.id).catch(() =>
      room.notify("Reconnect to sync notification settings."),
    );
    close();
  }
  const unread = selected.some((p) => p.unread || marked.includes(p.id));
  async function clearSelected(hide: boolean) {
    if (
      !window.confirm(
        (hide ? "Delete" : "Clear") +
          " " +
          selected.length +
          " chat(s) for you? This removes your messages on all devices, and call history, saved chat files and drafts here. Your contacts keep their copies. This cannot be undone.",
      )
    )
      return;
    await run(async () => {
      for (const p of selected) {
        await rpc("clear_mine", { peer: p.id });
        if (hide) localStorage.setItem(pref(me.id, "hidden:" + p.id), "yes");
        if (id === p.id) room.select(null);
        await room.purge(p.id);
      }
      listChange("unread", marked, mark, false);
      if (hide) {
        listChange("pins", pins, setPins, false);
        listChange("archive", archives, setArchives, false);
        listChange("favorites", favorites, setFavorites, false);
      }
      room.refresh();
      room.notify(
        hide
          ? "Deleted for you. Find contacts under Contacts."
          : "Cleared for you.",
      );
    });
  }
  const matched = friends
    .filter(
      (p) =>
        (tab !== "Chats" ||
          ((!localStorage.getItem(pref(me.id, "hidden:" + p.id)) ||
            p.last ||
            p.status !== "chat") &&
            archives.includes(p.id) === (chatFilter === "Archived"))) &&
        (chatFilter !== "Favorites" ||
          (p.status === "chat" && favorites.includes(p.id))) &&
        (chatFilter !== "Unread" ||
          p.unread ||
          marked.includes(p.id) ||
          p.status === "request") &&
        (p.name + " @" + p.handle).toLowerCase().includes(filter.toLowerCase()),
    )
    .sort((a, b) =>
      tab === "Contacts"
        ? a.name.localeCompare(b.name)
        : Number(pins.includes(b.id)) - Number(pins.includes(a.id)),
    );
  const start = (
    <button className="primary" onClick={() => show("invite")}>
      <UserRoundPlus size={18} />
      Add a contact
    </button>
  );
  const alert = error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : null;
  const name = (
    <div className="row identity">
      <Avatar person={me} />
      <div className="grow truncate">
        <strong>{me.name}</strong>
        <small>@{me.handle}</small>
      </div>
      <CopyButton value={"@" + me.handle} />
    </div>
  );
  if (locked)
    return (
      <ScreenLock
        id={me.id}
        unlock={() => lock(false)}
        exit={() => void exit()}
      />
    );
  return (
    <main
      className={[
        "workspace",
        ...["reduce", "large", "square"].filter(is),
      ].join(" ")}
      style={defaults.appStyle}
    >
      <div
        className={
          tab === "Profile"
            ? "shell profileMode"
            : peer
              ? "shell selected"
              : "shell"
        }
      >
        <aside>
          <header className="bar">
            {tab !== "Chats" && !paired && !peer && (
              <button
                className="icon tabBack"
                title="Previous page"
                onClick={() => previousPage(() => navigate("Chats"))}
              >
                <ArrowLeft />
              </button>
            )}
            <span className="wordmark grow">
              <Logo className="size-8" />
              Cecilia
            </span>
            {local && (
              <span className="testLabel">
                {paired
                  ? "Phone test"
                  : accounts
                    ? "Device test"
                    : "Local test"}
              </span>
            )}
            {paired && toggle}
          </header>
          {announcement && <div className="notice">{announcement}</div>}
          {tab === "Profile" ? (
            <div className="profilePage">
              <section
                className="profileOverview"
                aria-labelledby="profileTitle"
              >
                <h2 id="profileTitle">Profile</h2>
                <div className="profileGroup">
                  <div className="profileDetails">
                    {name}
                    {me.email && <small>{me.email}</small>}
                    {me.about && <p>{me.about}</p>}
                  </div>
                  <button className="option" onClick={() => show("edit")}>
                    <UserRoundPen />
                    Edit profile
                    <ChevronRight />
                  </button>
                  <button className="option" onClick={() => show("qr")}>
                    <QrCode />
                    My contact code
                    <ChevronRight />
                  </button>
                </div>
                {me.admin && (
                  <button
                    className="option dashboardLink"
                    onClick={() => show("manage")}
                  >
                    <ShieldCheck />
                    Admin dashboard
                    <ChevronRight />
                  </button>
                )}
                {local && me.canActivate && !me.admin && (
                  <button className="option" onClick={() => show("activate")}>
                    <Shield />
                    Activate admin
                    <ChevronRight />
                  </button>
                )}
              </section>
              <section className="preferences" aria-labelledby="settingsTitle">
                <h2 id="settingsTitle">Settings</h2>
                <div className="profileGroup">
                  {!local && (
                    <button
                      className="option"
                      onClick={() => show("notifications")}
                    >
                      <Bell /> Notifications <ChevronRight />
                    </button>
                  )}
                  <button
                    className="option"
                    onClick={() => {
                      selectTargets([]);
                      show("storage");
                    }}
                  >
                    <FolderOpen />
                    Storage and backup
                    <ChevronRight />
                  </button>
                  <button className="option" onClick={() => show("themes")}>
                    <Palette />
                    Themes and wallpapers <ChevronRight />
                  </button>
                  <div className="row modeRow">
                    <span className="grow">Light or dark mode</span>
                    {toggle}
                  </div>
                </div>
                <h3>Privacy and security</h3>
                <div className="profileGroup">
                  <button className="option" onClick={() => show("privacy")}>
                    <Fingerprint />
                    Privacy and devices
                    <ChevronRight />
                  </button>
                  <button className="option" onClick={() => show("blocked")}>
                    <Ban />
                    Blocked contacts
                    <ChevronRight />
                  </button>
                  <button className="option" onClick={() => show("recovery")}>
                    <KeyRound />
                    Recovery code
                    <ChevronRight />
                  </button>
                  {hasPin() && (
                    <button
                      className="option"
                      onClick={() => {
                        close();
                        room.select(null);
                        lock(true);
                      }}
                    >
                      <Lock />
                      Lock now
                    </button>
                  )}
                </div>
                <h3>Account</h3>
                <div className="profileGroup">
                  {!local && (
                    <button
                      className="option"
                      disabled={!!call || !!pending || busy}
                      onClick={() =>
                        run(async () => {
                          if (!navigator.onLine)
                            throw Error("Reconnect before updating.");
                          if (
                            !window.confirm(
                              "Reload Cecilia to get the latest version? Unsent drafts in this window will be lost.",
                            )
                          )
                            return;
                          const registration =
                            await navigator.serviceWorker?.getRegistration();
                          await registration?.update();
                          window.location.reload();
                        })
                      }
                    >
                      <RefreshCw />
                      Refresh app
                    </button>
                  )}
                  <button className="option" onClick={() => run(exit)}>
                    <LogOut />
                    Log out
                  </button>
                  <button
                    className="option danger"
                    onClick={() => show("delete")}
                  >
                    <Trash2 />
                    Delete account
                  </button>
                </div>
              </section>
            </div>
          ) : (
            <>
              <div className="sideHead">
                <header>
                  <h2 className="grow">{tab}</h2>
                  {tab === "Chats" && (
                    <button
                      title="Refresh chats"
                      className="icon"
                      onClick={refreshList}
                    >
                      <RefreshCw size={19} />
                    </button>
                  )}
                  {!paired && (
                    <button
                      title="New chat"
                      className="send"
                      onClick={() => show("invite")}
                    >
                      <Plus />
                    </button>
                  )}
                </header>
                {(tab === "Chats" || tab === "Contacts") && (
                  <div className="field">
                    <Search />
                    <input
                      placeholder="Search chats"
                      aria-label="Search chats"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                  </div>
                )}
                {tab === "Chats" && !paired && friends.length > 0 && (
                  <div
                    className="row filters"
                    role="group"
                    aria-label="Filter chats"
                  >
                    {chatFilters.map((label) => (
                      <button
                        key={label}
                        aria-pressed={chatFilter === label}
                        onClick={() => setChatFilter(label)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div
                className="contacts"
                onTouchStart={(e) => {
                  pull.current =
                    tab === "Chats" &&
                    e.currentTarget.scrollTop <= 0 &&
                    e.touches.length === 1
                      ? e.touches[0].clientY
                      : null;
                }}
                onTouchMove={(e) => {
                  if (pull.current === null) return;
                  const y = e.touches[0].clientY - pull.current;
                  if (y < 0 || e.currentTarget.scrollTop > 0) {
                    pull.current = null;
                    pulling(0);
                  } else if (y > 15) {
                    cancelHold();
                    pulling(Math.min(90, y));
                  }
                }}
                onTouchCancel={() => {
                  pull.current = null;
                  pulling(0);
                }}
                onTouchEnd={() => {
                  if (pullSize >= 75) refreshList();
                  pull.current = null;
                  pulling(0);
                }}
              >
                {pullSize > 0 && (
                  <small className="pullNotice">
                    {pullSize >= 75 ? "Release to refresh" : "Pull to refresh"}
                  </small>
                )}
                {tab === "Updates" ? (
                  stories ? (
                    <Updates
                      room={room}
                      friends={friends}
                      openChat={(target) => {
                        navigate("Chats");
                        chooseChat(target);
                      }}
                    />
                  ) : (
                    <p className="sideEmpty">Updates are paused.</p>
                  )
                ) : tab === "Calls" ? (
                  <>
                    <small className="sectionLabel">
                      Recent calls on this browser
                    </small>
                    {!logs.length && (
                      <div className="sideEmpty">No recent calls</div>
                    )}
                    {logs.map((entry) => {
                      const f = friends.find((p) => p.id === entry.peer);
                      if (!f) return null;
                      return (
                        <button
                          className="contact row"
                          key={entry.id}
                          onClick={() => room.calls.start(f, entry.video)}
                        >
                          <Avatar person={f} />
                          <div className="grow truncate">
                            <strong>{f.name}</strong>
                            <small>
                              {entry.label} · {formatStamp(entry.at)}
                            </small>
                          </div>
                          {entry.video ? <Video /> : <Phone />}
                        </button>
                      );
                    })}
                    {!!logs.length && (
                      <button
                        className="textButton"
                        onClick={() => {
                          localStorage.removeItem("calls:" + me.id);
                          room.refresh();
                        }}
                      >
                        Clear history
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {tab === "Contacts" && (
                      <button className="option" onClick={() => show("qr")}>
                        <QrCode />
                        My contact code
                      </button>
                    )}
                    {paired && !matched.length && (
                      <div className="sideEmpty">
                        {filter
                          ? "No matching chats"
                          : "Waiting for the other device…"}
                      </div>
                    )}
                    {!paired && !matched.length && !loading && (
                      <div className="sideEmpty">
                        <p>
                          {filter
                            ? "No matching chats"
                            : chatFilter === "Unread"
                              ? "You're all caught up"
                              : chatFilter === "Favorites"
                                ? "Open a chat, tap the name and choose Add to favorites."
                                : chatFilter === "Archived"
                                  ? "No archived chats"
                                  : "Your private conversations will appear here."}
                        </p>
                        {!filter &&
                          chatFilter === "All" &&
                          local &&
                          !accounts && (
                            <a
                              href="/"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Open a second test tab
                            </a>
                          )}
                      </div>
                    )}
                    {matched.map((p) =>
                      p.status === "chat" ? (
                        <button
                          key={p.id}
                          className={
                            "contact row " + (p.id === id ? "active" : "")
                          }
                          onPointerDown={(e) => {
                            if (e.button !== 0 || paired) return;
                            cancelHold();
                            hold.current = {
                              x: e.clientX,
                              y: e.clientY,
                              timer: window.setTimeout(
                                () => actions(p.id),
                                500,
                              ),
                            };
                          }}
                          onPointerMove={(e) => {
                            if (
                              hold.current &&
                              Math.hypot(
                                hold.current.x - e.clientX,
                                hold.current.y - e.clientY,
                              ) > 10
                            )
                              cancelHold();
                          }}
                          onPointerUp={cancelHold}
                          onPointerLeave={cancelHold}
                          onPointerCancel={cancelHold}
                          onContextMenu={(e) => {
                            if (!paired) {
                              e.preventDefault();
                              actions(p.id);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "F10" && e.shiftKey && !paired) {
                              e.preventDefault();
                              actions(p.id);
                            }
                          }}
                          onClick={() => {
                            if (!swallowed.current) chooseChat(p.id);
                          }}
                        >
                          <Avatar person={p} />
                          <div className="grow truncate">
                            <strong>{p.name}</strong>
                            <small className="truncate">
                              {locks.includes(p.id)
                                ? "Locked chat"
                                : tab === "Contacts"
                                  ? "@" + p.handle
                                  : p.typing && Date.parse(p.typing) > now
                                    ? "Typing…"
                                    : room.drafts.get(
                                          "draft:" + me.id + ":" + p.id,
                                        )
                                      ? "Draft · " +
                                        room.drafts.get(
                                          "draft:" + me.id + ":" + p.id,
                                        )
                                      : p.last &&
                                          Date.parse(p.last.expires) > now
                                        ? p.preview
                                        : "@" + p.handle}
                            </small>
                          </div>
                          <div className="read">
                            {p.last && Date.parse(p.last.expires) > now && (
                              <time>{formatTime(p.last.created)}</time>
                            )}
                            {muted(p) && (
                              <BellOff size={13} aria-label="Muted" />
                            )}
                            {(pins.includes(p.id) ||
                              favorites.includes(p.id)) && (
                              <span className="chatFlags">
                                {favorites.includes(p.id) && (
                                  <Heart
                                    size={13}
                                    fill="currentColor"
                                    aria-label="Favorite"
                                  />
                                )}
                                {pins.includes(p.id) && (
                                  <Pin size={14} aria-label="Pinned" />
                                )}
                              </span>
                            )}
                            {(!!p.unread || marked.includes(p.id)) && (
                              <b>{p.unread || "•"}</b>
                            )}
                          </div>
                        </button>
                      ) : (
                        <div className="contact row" key={p.id}>
                          <Avatar person={p} />
                          <div className="grow truncate">
                            <strong>{p.name}</strong>
                            <small>@{p.handle}</small>
                            <small>
                              {p.status === "sent"
                                ? "Invite sent"
                                : "Wants to chat"}
                            </small>
                          </div>
                          {p.status === "request" && (
                            <button
                              disabled={busy}
                              title="Accept invitation"
                              className="icon good"
                              onClick={() => respond(p, true)}
                            >
                              <Check />
                            </button>
                          )}
                          <button
                            disabled={busy}
                            title={
                              p.status === "sent"
                                ? "Cancel invitation"
                                : "Decline invitation"
                            }
                            className="icon"
                            onClick={() => respond(p, false)}
                          >
                            <X />
                          </button>
                        </div>
                      ),
                    )}
                  </>
                )}
              </div>
            </>
          )}
          {paired && (
            <div className="contact row profile">
              <Avatar person={me} />
              <div>
                <strong>{me.name}</strong>
                <small>Temporary account</small>
              </div>
            </div>
          )}
          {nav}
        </aside>
        {tab !== "Profile" && (
          <section
            className={"thread" + (!peer ? " wall" + defaults.look.wall : "")}
            style={!peer ? defaults.css : undefined}
          >
            {peer ? (
              <Thread
                key={peer.id}
                room={room}
                peer={peer}
                history={history}
                now={now}
                info={() => show("details")}
                back={() => previousPage(() => room.select(null), true)}
                library={panel === "shared"}
                appearance={panel === "appearance"}
                defaults={defaults.look}
                close={close}
              />
            ) : (
              <div className="empty">
                <div className="orbit">
                  <Logo className="size-20" />
                </div>
                <h1>
                  {friends.length
                    ? "Choose a chat"
                    : paired
                      ? "Waiting for the other device"
                      : "Start a conversation"}
                </h1>
                <p>
                  {paired
                    ? "Keep both tabs open during calls. The chat will open automatically when both devices are ready."
                    : friends.length
                      ? "Select a private conversation or start a new chat."
                      : "Share @" +
                        me.handle +
                        " with a friend, or add them by username."}
                </p>
                {!paired && start}
                <small className="row">
                  <LockKeyhole size={14} />
                  End-to-end encrypted messages
                </small>
              </div>
            )}
          </section>
        )}
      </div>
      {(toast || offline || !!pending) && (
        <div role="status" className="toast">
          {toast ||
            (pending
              ? pending + " queued · Keep this tab open"
              : "Connection lost. Retrying…")}
        </div>
      )}
      {panel === "invite" && (
        <Dialog title="New chat" close={close}>
          <p>
            Start a private chat instantly. Email and phone lookup require the
            other person to opt in. Phone numbers are unverified.
          </p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const handle = String(new FormData(e.currentTarget).get("handle"))
                .trim()
                .replace(/^@/, "")
                .toLowerCase();
              void run(async () => {
                const target = await rpc<string>("start", { handle });
                navigate("Chats");
                chooseChat(target);
                room.refresh();
                fill("");
                if (profileParam)
                  window.history.replaceState(window.history.state, "", "/");
              });
            }}
          >
            <label>
              Username, email or phone
              <span className="field">
                <AtSign />
                <input
                  name="handle"
                  value={lookup}
                  onChange={(e) => fill(e.target.value)}
                  placeholder="@alex_7"
                  maxLength={254}
                  autoComplete="off"
                  required
                  autoCapitalize="none"
                  autoFocus
                />
              </span>
            </label>
            {phonebook && (
              <button
                type="button"
                className="option"
                onClick={async () => {
                  try {
                    const [contact] = await phonebook.select(["email", "tel"], {
                      multiple: false,
                    });
                    if (contact)
                      fill(contact.email?.[0] || contact.tel?.[0] || "");
                  } catch {
                    setError(
                      "Contact picker unavailable. Enter their details instead.",
                    );
                  }
                }}
              >
                <ContactRound />
                Choose from phone
              </button>
            )}
            {detector && (
              <label className="pickPhoto">
                <QrCode />
                Read a QR photo
                <input
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const picture = await createImageBitmap(f);
                      const [value] = await new detector({
                        formats: ["qr_code"],
                      })
                        .detect(picture)
                        .finally(() => picture.close());
                      const raw = value.rawValue;
                      const handle = raw.startsWith("@")
                        ? raw
                        : raw.startsWith(location.origin + "/?chat=")
                          ? new URL(raw).searchParams.get("chat")
                          : null;
                      if (!handle || !/^@?[a-z0-9_]{3,24}$/i.test(handle))
                        throw Error();
                      fill(handle);
                    } catch {
                      setError(
                        "Use a Cecilia contact QR or enter their username.",
                      );
                    }
                  }}
                />
              </label>
            )}
            {alert}
            <button disabled={busy} className="primary">
              <MessageCirclePlus size={18} />
              Start chat
            </button>
          </form>
        </Dialog>
      )}
      {panel === "privacy" && (
        <PrivacySettings
          me={me}
          save={(m) => {
            setMe(m);
            void syncPush(me.id).catch(() =>
              room.notify("Reconnect to sync notification settings."),
            );
            setLocks(readList(me.id, "locked"));
            room.refresh();
          }}
          close={close}
        />
      )}
      {panel === "qr" && <MyCode handle={me.handle} close={close} />}
      {panel === "themes" && (
        <Appearance
          key={String(defaults.ready)}
          view={defaults}
          close={close}
        />
      )}
      {panel === "notifications" && (
        <Notifications owner={me.id} close={close} />
      )}
      {panel === "manage" &&
        (me.admin ? (
          <Management me={me.id} close={close} />
        ) : (
          <Dialog title="Admin access" close={close}>
            <p>
              You’re signed in as <strong>@{me.handle}</strong>. This profile
              doesn’t have admin access.
            </p>
            <small>
              Check that you signed in with the account assigned in Supabase. If
              you just activated it, refresh to check again.
            </small>
            <button className="primary" onClick={() => location.reload()}>
              Refresh access
            </button>
            <button
              className="textButton"
              onClick={() => {
                close();
                navigate("Chats");
              }}
            >
              Back to chats
            </button>
          </Dialog>
        ))}
      {panel === "blocked" && <Blocked close={close} refresh={room.refresh} />}
      {panel === "activate" && (
        <Dialog title="Activate admin" close={close}>
          <p>
            Assign the only admin role to @{me.handle}. Enter the private code
            printed in the laptop terminal.
          </p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const code = String(
                new FormData(e.currentTarget).get("admin"),
              ).trim();
              void run(async () => {
                await activateAdmin(code);
                setMe({ ...me, admin: true, canActivate: false });
                room.notify("Admin activated. Open the dashboard in Profile.");
              });
            }}
          >
            <label>
              Admin code
              <span className="field">
                <input
                  type="password"
                  autoComplete="off"
                  name="admin"
                  required
                />
              </span>
            </label>
            {alert}
            <button className="primary" disabled={busy}>
              Make me admin
            </button>
          </form>
        </Dialog>
      )}
      {panel === "edit" && (
        <Dialog title="Edit profile" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const name = String(data.get("name")).trim(),
                about = String(data.get("about")).trim();
              void run(async () => {
                if (!name) throw Error("Enter a display name.");
                const result = await rpc<{ photo: string | null }>(
                  "update_profile",
                  {
                    name,
                    about,
                    photo:
                      draftPhoto === null ? null : draftPhoto?.split(",")[1],
                  },
                );
                setMe({ ...me, name, about, photo: result.photo });
                room.refresh();
                room.notify("Profile saved.");
              });
            }}
          >
            <div className="profilePhoto">
              <Avatar person={me} preview={draftPhoto} />
              <div>
                <label className="pickPhoto">
                  <Camera size={17} />
                  {(draftPhoto === undefined ? me.photo : draftPhoto)
                    ? "Change photo"
                    : "Add photo"}
                  <input
                    className="sr-only"
                    type="file"
                    accept={photoTypes}
                    aria-label="Profile photo"
                    disabled={busy}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      setBusy(true);
                      setError("");
                      try {
                        preview(await preparePhoto(file, true));
                      } catch (err) {
                        setError(errorText(err));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                </label>
                {(draftPhoto === undefined ? me.photo : draftPhoto) && (
                  <button
                    type="button"
                    className="textButton"
                    disabled={busy}
                    onClick={() => preview(null)}
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </div>
            <label>
              Display name
              <span className="field">
                <input
                  name="name"
                  maxLength={48}
                  required
                  defaultValue={me.name}
                />
              </span>
            </label>
            <label>
              About
              <span className="field">
                <input
                  name="about"
                  maxLength={140}
                  placeholder="Available"
                  defaultValue={me.about}
                />
              </span>
            </label>
            <small>
              People who start a chat can see your photo and About unless you
              hide them in privacy settings.
            </small>
            {alert}
            <button className="primary" disabled={busy}>
              Save profile
            </button>
          </form>
        </Dialog>
      )}
      {panel === "delete" && (
        <Dialog title="Delete your account?" close={close}>
          <p>
            This permanently deletes @{me.handle}, your contacts, messages and
            attachments for both people. Files already saved elsewhere will
            remain.
          </p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const pw = String(new FormData(e.currentTarget).get("password"));
              void run(async () => {
                await deleteAccount(me, pw);
                await removeDeviceCopies(me.id).catch(() => {});
                localStorage.removeItem("calls:" + me.id);
                reset();
              });
            }}
          >
            <label>
              Confirm password
              <span className="field">
                <KeyRound />
                <input
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                />
              </span>
            </label>
            {alert}
            <button className="primary destructive" disabled={busy}>
              Permanently delete my account
            </button>
            <button
              className="textButton"
              type="button"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </button>
          </form>
        </Dialog>
      )}
      {(panel === "welcome" || panel === "recovery") && (
        <Dialog
          title={
            panel === "welcome" ? "Your account is ready" : "Recovery code"
          }
          close={close}
        >
          {panel === "welcome" && name}
          <p>
            Save this recovery code privately. You’ll need it after clearing
            browser data or signing in on another device.
          </p>
          <div className="row code">
            <code>{me.recovery}</code>
            <CopyButton value={me.recovery} />
          </div>
          <small>
            Never share this code. Anyone with it and access to your account can
            read your chats.
          </small>
          <button className="primary" onClick={close}>
            Done
          </button>
        </Dialog>
      )}
      {panel === "details" && peer && (
        <Dialog title="Chat details" close={close}>
          <div className="row identity">
            <Avatar person={peer} />
            <div>
              <strong>{peer.name}</strong>
              <small>@{peer.handle}</small>
            </div>
          </div>
          {peer.about && <p>{peer.about}</p>}
          <button
            className="option"
            onClick={() => {
              selectTargets([peer.id]);
              show("storage");
            }}
          >
            <FolderOpen />
            Export chat
            <ChevronRight />
          </button>
          <button className="option" onClick={() => show("shared")}>
            <FolderOpen />
            Media, links and files
            <ChevronRight />
          </button>
          {!paired && (
            <button
              className="option"
              onClick={() => {
                const removing = favorites.includes(peer.id);
                flip("favorites", favorites, setFavorites, peer.id);
                close();
                room.notify(
                  removing
                    ? "Removed from favorites"
                    : "Added to favorites on this device",
                );
              }}
            >
              <Heart
                fill={favorites.includes(peer.id) ? "currentColor" : "none"}
              />
              {favorites.includes(peer.id)
                ? "Remove from favorites"
                : "Add to favorites"}
            </button>
          )}
          <button className="option" onClick={() => show("appearance")}>
            <Palette />
            Wallpaper and theme
          </button>
          <button
            className="option"
            onClick={() => {
              const next = pins.includes(peer.id)
                ? pins.filter((id) => id !== peer.id)
                : [...pins, peer.id];
              localStorage.setItem(savedPins, JSON.stringify(next));
              setPins(next);
              close();
            }}
          >
            {pins.includes(peer.id) ? (
              <>
                <PinOff />
                Unpin chat
              </>
            ) : (
              <>
                <Pin />
                Pin chat
              </>
            )}
          </button>
          <Duration room={room} peer={peer} />
          <details className="settingBox">
            <summary>Nickname and storage</summary>
            <small>
              Loaded files ·{" "}
              {(
                history.reduce(
                  (sum, m) =>
                    sum + (m.opened ? 0 : (m.content.file?.size ?? 0)),
                  0,
                ) / 1048576
              ).toFixed(2)}{" "}
              MB
            </small>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const nick = String(
                  new FormData(e.currentTarget).get("nick"),
                ).trim();
                localStorage.setItem("nickname:" + me.id + ":" + peer.id, nick);
                room.refresh();
                close();
              }}
            >
              <label>
                Private nickname
                <span className="field">
                  <input
                    name="nick"
                    maxLength={48}
                    defaultValue={
                      localStorage.getItem(
                        "nickname:" + me.id + ":" + peer.id,
                      ) ?? ""
                    }
                  />
                </span>
              </label>
              <button className="textButton">Save nickname</button>
            </form>
          </details>
          {!paired && (
            <>
              <button
                className="option"
                onClick={() => {
                  flip("archive", archives, setArchives, peer.id);
                  room.select(null);
                  close();
                }}
              >
                <Archive />
                {archives.includes(peer.id) ? "Unarchive" : "Archive"} chat
              </button>
              <button
                className="option"
                onClick={() => {
                  flip("unread", marked, mark, peer.id);
                  room.select(null);
                  close();
                }}
              >
                <Mail />
                Mark unread
              </button>
              <button
                className="option"
                onClick={() => {
                  flag(
                    me.id + ":" + peer.id,
                    "muted",
                    !localStorage.getItem("muted:" + me.id + ":" + peer.id),
                  );
                  void syncPush(me.id).catch(() =>
                    room.notify("Reconnect to sync notification settings."),
                  );
                  close();
                }}
              >
                <BellOff />
                {localStorage.getItem("muted:" + me.id + ":" + peer.id)
                  ? "Unmute"
                  : "Mute"}{" "}
                messages
              </button>
              <button
                className="option"
                onClick={() => {
                  if (!hasPin()) {
                    show("privacy");
                    return;
                  }
                  flip("locked", locks, setLocks, peer.id);
                  room.select(null);
                  close();
                }}
              >
                <Lock />
                {locks.includes(peer.id)
                  ? "Unlock chat"
                  : hasPin()
                    ? "Lock chat"
                    : "Set up chat lock"}
              </button>
            </>
          )}
          <strong className="row">
            <ShieldCheck size={18} />
            Safety number
          </strong>
          <p>
            Compare this number with {peer.name} in person or through another
            trusted channel. It should match exactly.
          </p>
          {safety && (
            <div className="row code">
              <code>{safety}</code>
              <CopyButton value={safety} />
            </div>
          )}
          {room.keyChanged(peer) && safety && (
            <button
              className="option"
              onClick={() => {
                room.acceptKey(peer);
                close();
                room.notify("New security key trusted on this device.");
              }}
            >
              <ShieldCheck />I verified the new safety number
            </button>
          )}
          {alert}
          {!paired && (
            <>
              <button className="option" onClick={() => show("report")}>
                <Flag />
                Report contact
              </button>
              <button className="option danger" onClick={() => show("block")}>
                <Ban />
                Block contact
              </button>
            </>
          )}
          {!paired && (
            <button className="option danger" onClick={() => show("remove")}>
              <Trash2 />
              Remove contact and chat
            </button>
          )}
        </Dialog>
      )}
      {panel === "block" && peer && (
        <Dialog title={"Block @" + peer.handle + "?"} close={close}>
          <p>
            Hide this conversation and stop messages and calls. Unblock them
            under Profile to resume.
          </p>
          {alert}
          <button
            className="primary destructive"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await room.action("block", { peer: peer.id });
                room.select(null);
              })
            }
          >
            Confirm block
          </button>
        </Dialog>
      )}
      {panel === "report" && peer && (
        <Dialog title="Report contact" close={close}>
          <p>
            Send a reason and @{peer.handle} to the admin. Your messages stay
            private.
          </p>
          {alert}
          {["Spam", "Harassment", "Impersonation", "Other"].map((reason) => (
            <button
              className="option"
              key={reason}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await room.action("report", { peer: peer.id, reason });
                  room.notify("Report sent.");
                })
              }
            >
              {reason}
            </button>
          ))}
        </Dialog>
      )}
      {panel === "storage" && !locked && (
        <Storage room={room} initial={targets} close={close} />
      )}
      {panel === "actions" && !locked && (
        <Dialog
          title={single?.name || selected.length + " chats"}
          close={close}
        >
          {alert}
          <details className="settingBox">
            <summary>Select chats · {selected.length}</summary>
            {friends
              .filter((p) => p.status === "chat" && !locks.includes(p.id))
              .map((p) => (
                <label key={p.id} className="check">
                  <input
                    type="checkbox"
                    checked={targets.includes(p.id)}
                    disabled={targets.length === 1 && targets.includes(p.id)}
                    onChange={(e) =>
                      selectTargets(
                        e.target.checked
                          ? [...targets, p.id]
                          : targets.filter((t) => t !== p.id),
                      )
                    }
                  />
                  {p.name} · @{p.handle}
                </label>
              ))}
          </details>
          {!!selected.length && (
            <fieldset disabled={busy} className="stack menuGrid">
              <button
                className="option"
                onClick={() => {
                  listChange("pins", pins, setPins);
                  close();
                }}
              >
                <Pin />
                {targets.every((i) => pins.includes(i)) ? "Unpin" : "Pin"}
              </button>
              <button
                className="option"
                onClick={() => {
                  listChange("favorites", favorites, setFavorites);
                  close();
                }}
              >
                <Heart />
                {targets.every((i) => favorites.includes(i))
                  ? "Unfavorite"
                  : "Favorite"}
              </button>
              <button
                className="option"
                onClick={() => {
                  listChange("archive", archives, setArchives);
                  close();
                }}
              >
                <Archive />
                {targets.every((i) => archives.includes(i))
                  ? "Unarchive"
                  : "Archive"}
              </button>
              <button
                className="option"
                onClick={() =>
                  run(async () => {
                    if (unread)
                      for (const p of selected)
                        if (p.last && p.unread)
                          await rpc("seen", {
                            peer: p.id,
                            through: p.last.created,
                          });
                    listChange("unread", marked, mark, !unread);
                    room.refresh();
                  })
                }
              >
                <Mail />
                {unread ? "Mark read" : "Mark unread"}
              </button>
              {selected.some(muted) && (
                <button className="option" onClick={() => mute(0)}>
                  <Bell />
                  Unmute
                </button>
              )}
              <button className="option" onClick={() => show("storage")}>
                <FolderOpen />
                Export
              </button>
              {single && (
                <button
                  className="option"
                  onClick={() => {
                    chooseChat(single.id);
                    show("details");
                  }}
                >
                  <ContactRound />
                  Chat details
                </button>
              )}
              <details className="settingBox wide">
                <summary>Mute notifications</summary>
                <div className="row">
                  {[8, 168, -1].map((h, i) => (
                    <button className="link" key={h} onClick={() => mute(h)}>
                      {["8 hours", "7 days", "Always"][i]}
                    </button>
                  ))}
                </div>
                <small>Timed mutes sync when Cecilia is open.</small>
              </details>
              <button
                className="option danger"
                onClick={() => clearSelected(false)}
              >
                <Trash2 />
                Clear for me
              </button>
              <button
                className="option danger"
                onClick={() => clearSelected(true)}
              >
                <Trash2 />
                Delete for me
              </button>
              {single && (
                <>
                  <button
                    className="option danger"
                    onClick={() => {
                      room.select(single.id);
                      show("block");
                    }}
                  >
                    <Ban />
                    Block
                  </button>
                  <button
                    className="option danger"
                    onClick={() => {
                      room.select(single.id);
                      show("remove");
                    }}
                  >
                    <Trash2 />
                    Remove for both
                  </button>
                </>
              )}
            </fieldset>
          )}
        </Dialog>
      )}
      {panel === "remove" && peer && (
        <Dialog title="Remove contact?" close={close}>
          <p>
            This removes the conversation with @{peer.handle} and all its
            attachments for both of you. Local drafts, cached files and your
            call history with this contact on this device will also be erased.
          </p>
          {alert}
          <button
            disabled={busy}
            className="primary destructive"
            onClick={() =>
              run(async () => {
                await room.action("remove", { peer: peer.id });
                await room.purge(peer.id);
                room.select(null);
              })
            }
          >
            Remove for both
          </button>
        </Dialog>
      )}
      {!locked && <TransferPanel room={room} />}
      {call && (
        <CallView
          key={call.id}
          call={call}
          calls={room.calls}
          chat={() => {
            show(null);
            navigate("Chats");
            chooseChat(call.peer.id);
          }}
        />
      )}
    </main>
  );
}
