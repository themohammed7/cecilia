import { formatStamp } from "./Shared";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Pin,
  ArrowDown,
  Ban,
  Reply,
  Copy,
  Pencil,
  Check,
  CheckCheck,
  Download,
  FileText,
  Star,
  Forward,
  Info,
  Images,
  CircleDashed,
  Phone,
  Search,
  ShieldCheck,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { Appearance, useAppearance } from "./Appearance";
import { documentType, extension, sizeLabel } from "@/lib/chat/attachments";
import { SharedItems, LinkedText } from "./SharedItems";
import { Composer } from "./Composer";
import { Avatar, Dialog, formatTime } from "./Shared";
import { errorText, type Contact } from "@/lib/chat/types";
import { reactions, type Room, type Message } from "@/lib/chat/room";

import { pref, readList } from "./Settings";
function presence(peer: Contact, now: number) {
  if (peer.typing && Date.parse(peer.typing) > now)
    return peer.activity === "recording"
      ? "Recording audio…"
      : peer.activity === "sending"
        ? "Sending media…"
        : "Typing…";
  if (peer.online) return "Online";
  if (!peer.activeAt) return "@" + peer.handle;
  const date = new Date(peer.activeAt),
    today = new Date(now);
  const day =
    date.toDateString() === today.toDateString()
      ? "today"
      : date.toDateString() ===
          new Date(today.setDate(today.getDate() - 1)).toDateString()
        ? "yesterday"
        : date.toLocaleDateString();
  return "Last seen " + day + " at " + formatTime(peer.activeAt);
}
function ViewOnce({
  room,
  peer,
  m,
}: {
  room: Room;
  peer: Contact;
  m: Message;
}) {
  const [url, set] = useState("");
  const [busy, wait] = useState(false);
  const [opened, mark] = useState(false);
  useEffect(() => {
    if (!url) return;
    const close = () => set("");
    const timer = setTimeout(close, 60000);
    document.addEventListener("visibilitychange", close);
    window.addEventListener("blur", close);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", close);
      window.removeEventListener("blur", close);
      URL.revokeObjectURL(url);
    };
  }, [url]);
  return (
    <>
      <button
        className="loadFile"
        disabled={busy || !!m.opened || opened || m.sender === room.me.id}
        onClick={async () => {
          wait(true);
          try {
            const blob = await room.media(peer, m);
            mark(true);
            if (!document.hidden) set(URL.createObjectURL(blob));
            room.refresh();
          } catch (e) {
            room.notify(errorText(e));
          } finally {
            wait(false);
          }
        }}
      >
        <CircleDashed size={16} />
        {m.opened || opened
          ? "Opened"
          : m.sender === room.me.id
            ? "View once"
            : "Open once"}
      </button>
      {url && (
        <Dialog title="View once" close={() => set("")}>
          <div className="onceMedia" onContextMenu={(e) => e.preventDefault()}>
            {m.content.file?.type.startsWith("video/") ? (
              <video
                controls
                autoPlay
                playsInline
                disablePictureInPicture
                controlsList="nodownload noremoteplayback"
                src={url}
                onEnded={() => set("")}
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- one-time private object URL
              <img draggable={false} alt="Private media" src={url} />
            )}
          </div>
          <small>Closes when you leave the window or after one minute.</small>
        </Dialog>
      )}
    </>
  );
}
function Attachment({
  source,
  view,
  room,
  peer,
  m,
}: {
  room: Room;
  peer: Contact;
  m: Message;
  source: (id: string, url?: string) => void;
  view: (id: string) => void;
}) {
  const [url, setUrl] = useState("");
  const [failure, setFailure] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [retry, setRetry] = useState(0);
  const info = m.content.file!;
  const doc = info.type === documentType;
  const auto =
    !localStorage.getItem("manual:" + room.me.id) &&
    info.size <
      (localStorage.getItem("lite:" + room.me.id)
        ? 64 * 1024
        : 2 * 1024 * 1024);
  const audio = useRef<HTMLAudioElement>(null);
  const [rate, speed] = useState(1);
  useEffect(() => {
    if (!auto && !retry) return;
    let active = true,
      resource = "";
    room
      .media(peer, m)
      .then((blob) => {
        if (active) {
          resource = URL.createObjectURL(blob);
          setUrl(resource);
        }
      })
      .catch(() => {
        if (active) setFailure(true);
      });
    return () => {
      active = false;
      if (resource) URL.revokeObjectURL(resource);
    };
    // Message ids are immutable. A sync can update read receipts without changing the file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, m.id, peer.id, retry, auto]);
  useEffect(() => {
    if (
      !url ||
      !(info.type.startsWith("image/") || info.type.startsWith("video/"))
    )
      return;
    source(m.id, url);
    return () => source(m.id);
  }, [m.id, url, source, info.type]);
  if (doc) {
    const badge = extension(info.name).toUpperCase();
    const card = (
      <>
        <FileText size={27} />
        <span>
          <strong>{info.name}</strong>
          <span>
            {badge} · {sizeLabel(info.size)}
          </span>
        </span>
        <Download size={18} />
      </>
    );
    if (url)
      return (
        <a
          download={info.name}
          href={url}
          className="fileCard"
          title={"Download " + info.name}
        >
          {card}
        </a>
      );
    return (
      <button
        disabled={!failure && (auto || !!retry)}
        className="fileCard"
        onClick={() => {
          setFailure(false);
          setRetry((v) => v + 1);
        }}
      >
        {card}
        <span>
          {failure ? "Retry" : auto || retry ? "Decrypting…" : "Load file"}
        </span>
      </button>
    );
  }
  if (!url) {
    if (failure || (!auto && !retry))
      return (
        <button
          className="loadFile"
          onClick={() => {
            setFailure(false);
            setRetry((n) => n + 1);
          }}
        >
          <Download size={17} />
          {failure ? "Retry" : "Open"} {info.name} ·{" "}
          {(info.size / 1048576).toFixed(1)} MB
        </button>
      );
    return <small>Decrypting attachment…</small>;
  }
  return (
    <div className={info.sticker ? "media stickerMedia" : "media"}>
      {info.type.startsWith("image/") ? (
        <button
          className="openPhoto"
          title="View image"
          onClick={() => view(m.id)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- Private blob URLs are only readable on this device. */}
          <img
            src={url}
            alt={info.sticker ? "Sticker · " + info.name : info.name}
            onError={() => setUnsupported(true)}
          />
        </button>
      ) : info.type.startsWith("video/") ? (
        <video
          src={url}
          playsInline
          controls
          preload="metadata"
          onError={() => setUnsupported(true)}
        />
      ) : (
        <>
          <audio
            ref={audio}
            controls
            src={url}
            onError={() => setUnsupported(true)}
          />
          <button
            className="speed"
            onClick={() => {
              const next = rate >= 2 ? 1 : rate + 0.5;
              audio.current!.playbackRate = next;
              speed(next);
            }}
          >
            {rate}×
          </button>
        </>
      )}
      {unsupported && (
        <p role="status">
          No preview in this browser. Download the file below.
        </p>
      )}
      <a href={url} download={info.name} className="download">
        <Download size={14} />
        <span className="truncate">{info.sticker ? "Sticker" : info.name}</span>
      </a>
    </div>
  );
}
type Props = {
  room: Room;
  peer: Contact;
  history: Message[];
  now: number;
  info: () => void;
  library: boolean;
  back: () => void;
  appearance: boolean;
  defaults: import("./Appearance").Style;
  close: () => void;
};
export function Thread({
  room,
  peer,
  history,
  now,
  info,
  library,
  back,
  appearance,
  defaults,
  close,
}: Props) {
  const view = useAppearance(room.me, peer.id, defaults);
  const [selected, pick] = useState("");
  const [photo, viewPhoto] = useState("");
  const [sources, setSources] = useState(() => new Map<string, string>());
  const source = useCallback(
    (id: string, url?: string) =>
      setSources((prev) => {
        const next = new Map(prev);
        if (url) next.set(id, url);
        else next.delete(id);
        return next;
      }),
    [],
  );
  const lastTap = useRef<{
    id: string;
    at: number;
    x: number;
    y: number;
  } | null>(null);
  function quickHeart(m: Message, e: React.MouseEvent<HTMLDivElement>) {
    if (
      m.deleted ||
      m.once_only ||
      m.sender_old_pub ||
      m.target_old_pub ||
      e.detail === 0 ||
      (e.target as Element).closest("a,button,video,audio,input")
    )
      return;
    const prev = lastTap.current;
    const at = e.timeStamp;
    lastTap.current = { id: m.id, at, x: e.clientX, y: e.clientY };
    if (
      !prev ||
      prev.id !== m.id ||
      at - prev.at > 350 ||
      Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 30
    )
      return;
    lastTap.current = null;
    if (m.mine !== "❤️")
      void room
        .react(peer, m, "❤️")
        .catch((err) => room.notify(errorText(err)));
  }
  const item = history.find((m) => m.id === selected);
  const [forward, sendTo] = useState(false);
  const [filter, filterBy] = useState("");
  const key = room.me.id + ":" + peer.id;
  const pinKey = "pinnedNote:" + key;
  const [pinned, pin] = useState(() => localStorage.getItem(pinKey));
  const pinnedMessage = history.find(
    (m) => m.id === pinned && !m.deleted && !m.once_only,
  );
  const [date, onDate] = useState("");
  const [unread] = useState(() => peer.unread);
  const unreadStart = history
    .filter((m) => !m.deleted && m.target === room.me.id)
    .at(-unread)?.id;
  const [stars, star] = useState(() => readList(key, "stars"));
  const start = useRef([0, 0]);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [reply, toReply] = useState("");
  const [edit, toEdit] = useState("");
  const editing = history.find(
    (m) =>
      m.id === edit && !m.deleted && !m.sender_old_pub && !m.target_old_pub,
  );
  const legacy = item?.sender_old_pub || item?.target_old_pub;
  useEffect(() => () => clearTimeout(hold.current), []);
  const messageById = new Map(history.map((m) => [m.id, m]));
  const brief = (m?: Message) =>
    m?.content.text || m?.content.file?.name || "Message unavailable";
  const [search, setSearch] = useState<string | null>(null);
  const [erase, setErase] = useState<string | null>(null);
  const removing = history.find((m) => m.id === erase);
  async function remove(scope: "erase" | "erase_me") {
    if (!removing) return;
    setErase(null);
    try {
      await room.action(scope, { id: removing.id });
      if (removing.staged)
        await import("@/lib/chat/vault")
          .then((v) => v.forgetEnvelope(room.me.id, peer.id, removing.id))
          .catch(() => {});
      if (reply === removing.id) toReply("");
      const next = stars.filter((v) => v !== removing.id);
      star(next);
      localStorage.setItem(pref(key, "stars"), JSON.stringify(next));
    } catch (e) {
      room.notify(errorText(e));
    }
  }
  const list = useRef<HTMLDivElement>(null);
  const near = useRef(true);
  const tail = history.at(-1);
  const [awayAfter, away] = useState<string | null>(null);
  const lastIndex = awayAfter
    ? history.findIndex((m) => m.id === awayAfter)
    : -1;
  const waiting =
    lastIndex === -1
      ? 0
      : history
          .slice(lastIndex + 1)
          .filter((m) => !m.deleted && m.sender !== room.me.id).length;
  function jump(id: string) {
    filterBy("");
    setSearch(null);
    onDate("");
    viewPhoto("");
    if (library) close();
    let tries = 0;
    window.setTimeout(function focusRow() {
      const row = document.getElementById("note-" + id);
      if (!list.current) return;
      if (
        !row ||
        !list.current.contains(row) ||
        document.querySelector("dialog:modal")
      ) {
        if (++tries < 18) requestAnimationFrame(focusRow);
        return;
      }
      row.scrollIntoView({ block: "center" });
      const target = row.querySelector<HTMLElement>(".bubble");
      target?.focus({ preventScroll: true });
      // Chromium may finish native modal focus restoration after React has
      // removed the dialog. Never override a user's next control.
      window.setTimeout(() => {
        if (
          target?.isConnected &&
          document.activeElement === document.body &&
          !document.querySelector("dialog:modal") &&
          document.hasFocus()
        )
          target.focus({ preventScroll: true });
      }, 330);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        row.animate(
          [
            { backgroundColor: "var(--hover)" },
            { backgroundColor: "transparent" },
          ],
          { duration: 1200 },
        );
    }, 80);
  }
  useEffect(() => {
    const el = list.current;
    if (!el || search !== null) return;
    if (near.current || tail?.sender === room.me.id)
      el.scrollTop = el.scrollHeight;
  }, [tail?.id, tail?.sender, room, search]);
  useEffect(() => {
    const el = list.current!;
    const observer = new ResizeObserver(() => {
      if (near.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el.firstElementChild!);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const shown = history.filter(
    (m) =>
      (!date ||
        new Date(m.created).toDateString() ===
          new Date(date + "T12:00:00").toDateString()) &&
      (filter === "stars"
        ? stars.includes(m.id)
        : filter === "media"
          ? m.attachment && !m.once_only
          : true) &&
      (!search ||
        (m.content.text + " " + (m.content.file?.name ?? ""))
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  return (
    <>
      <header className="bar">
        <button title="Back to chats" className="icon back" onClick={back}>
          <ArrowLeft />
        </button>
        <button className="row peer" onClick={info} title="Chat details">
          <Avatar person={peer} />
          <span className="truncate">
            <strong>{peer.name}</strong>
            <small className="row">{presence(peer, now)}</small>
          </span>
        </button>
        <button
          className="icon"
          title="Search messages"
          onClick={() => {
            filterBy("");
            onDate("");
            setSearch(search === null ? "" : null);
          }}
        >
          <Search />
        </button>
        <button
          className="icon"
          title="Voice call"
          onClick={() => room.calls.start(peer, false)}
        >
          <Phone />
        </button>
        <button
          className="icon"
          title="Video call"
          onClick={() => room.calls.start(peer, true)}
        >
          <Video />
        </button>
      </header>
      {pinnedMessage && search === null && (
        <div className="row notePin">
          <button
            className="row grow truncate"
            onClick={() => jump(pinnedMessage.id)}
          >
            <Pin size={14} />
            <span className="truncate">{brief(pinnedMessage)}</span>
          </button>
          <button
            title="Unpin message"
            className="icon"
            onClick={() => {
              localStorage.removeItem(pinKey);
              pin(null);
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {room.keyChanged(peer) && (
        <button className="notice" onClick={info}>
          Security key changed. Verify the new safety number to send messages.
        </button>
      )}
      {peer.proposal && (
        <button className="notice" onClick={info}>
          {peer.proposer === room.me.id
            ? "Waiting for approval"
            : "Review message duration request"}{" "}
          →
        </button>
      )}
      {search !== null && (
        <div className="row find">
          <input
            autoFocus
            placeholder="Search loaded messages"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            className="icon"
            title="Starred messages"
            aria-pressed={filter === "stars"}
            onClick={() => filterBy(filter === "stars" ? "" : "stars")}
          >
            <Star />
          </button>
          <button
            className="icon"
            title="Media and files"
            aria-pressed={filter === "media"}
            onClick={() => filterBy(filter === "media" ? "" : "media")}
          >
            <Images />
          </button>
          <button
            className="icon"
            title="Close search"
            data-close-on-back="search"
            onClick={() => {
              filterBy("");
              onDate("");
              setSearch(null);
            }}
          >
            <X />
          </button>
        </div>
      )}
      {search !== null && (
        <label className="row byDate">
          <span>Filter by date</span>
          <input
            type="date"
            aria-label="Filter by date"
            value={date}
            onChange={(e) => onDate(e.target.value)}
          />
          {!!date && (
            <button className="link" onClick={() => onDate("")}>
              Clear
            </button>
          )}
          <small>{shown.length} loaded</small>
        </label>
      )}
      <div
        className={"messages wall" + view.look.wall}
        style={view.css}
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          near.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
          if (near.current) away(null);
          else if (search === null && tail) away((last) => last ?? tail.id);
        }}
      >
        <div className="history">
          <button className="security" onClick={info}>
            <ShieldCheck size={14} />
            End-to-end encrypted · Verify safety number
          </button>
          {room.state.more && (
            <button className="textButton" onClick={() => room.older()}>
              Load earlier messages
            </button>
          )}
          {!shown.length && !room.state.loading && (
            <p className="nothing">
              {search || date
                ? "No matching messages"
                : "Say hello to " + peer.name + "."}
            </p>
          )}
          {shown.map((m, i) => {
            const mine = m.sender === room.me.id;
            const original = messageById.get(m.content.reply || "");
            const firstOfDay =
              i === 0 ||
              new Date(m.created).toDateString() !==
                new Date(shown[i - 1].created).toDateString();
            return (
              <div key={m.id} id={"note-" + m.id} className="messageRow">
                {firstOfDay && (
                  <time className="date">
                    {new Date(m.created).toDateString() ===
                    new Date(now).toDateString()
                      ? "Today"
                      : new Date(m.created).toLocaleDateString()}
                  </time>
                )}
                {unread > 0 && m.id === unreadStart && search === null && (
                  <div className="unreadHere">Unread messages</div>
                )}
                <div
                  className={
                    "bubble " +
                    (mine ? "mine" : "theirs") +
                    (m.deleted ? " deleted" : "") +
                    (shown[i - 1]?.sender !== m.sender || firstOfDay
                      ? " first"
                      : "")
                  }
                  tabIndex={0}
                  aria-haspopup="dialog"
                  aria-label={mine ? "Your message" : "Received message"}
                  onKeyDown={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      (e.key === "Enter" ||
                        e.key === "ContextMenu" ||
                        (e.shiftKey && e.key === "F10"))
                    ) {
                      e.preventDefault();
                      pick(m.id);
                    }
                  }}
                  onClick={(e) => quickHeart(m, e)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    clearTimeout(hold.current);
                    pick(m.id);
                  }}
                  onPointerDown={(e) => {
                    if (!e.isPrimary || e.button !== 0) return;
                    start.current = [e.clientX, e.clientY];
                    clearTimeout(hold.current);
                    hold.current = setTimeout(() => {
                      hold.current = undefined;
                      pick(m.id);
                    }, 500);
                  }}
                  onPointerMove={(e) => {
                    if (
                      Math.hypot(
                        e.clientX - start.current[0],
                        e.clientY - start.current[1],
                      ) > 10
                    )
                      clearTimeout(hold.current);
                  }}
                  onPointerCancel={() => clearTimeout(hold.current)}
                  onPointerLeave={() => clearTimeout(hold.current)}
                  onPointerUp={(e) => {
                    clearTimeout(hold.current);
                    if (
                      e.pointerType === "touch" &&
                      !m.deleted &&
                      e.clientX - start.current[0] > 65 &&
                      Math.abs(e.clientY - start.current[1]) < 40
                    )
                      toReply(m.id);
                  }}
                  onClickCapture={(e) => {
                    if (selected === m.id) {
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                >
                  {typeof m.content.reply === "string" && (
                    <button
                      className="quote"
                      disabled={!original}
                      onClick={() => original && jump(original.id)}
                    >
                      {original && (
                        <strong>
                          {original.sender === room.me.id ? "You" : peer.name}
                        </strong>
                      )}
                      <span className="truncate">{brief(original)}</span>
                    </button>
                  )}
                  {m.content.file &&
                    (m.once_only ? (
                      <ViewOnce room={room} peer={peer} m={m} />
                    ) : (
                      <Attachment
                        room={room}
                        peer={peer}
                        m={m}
                        source={source}
                        view={viewPhoto}
                      />
                    ))}
                  {m.content.text && (
                    <p>
                      {m.deleted && <Ban size={15} aria-hidden="true" />}
                      <LinkedText text={m.content.text} />
                    </p>
                  )}
                  <div className="meta">
                    {!m.deleted && stars.includes(m.id) && (
                      <Star size={12} fill="currentColor" />
                    )}
                    {m.edited && <span>Edited</span>}
                    <time>{formatTime(m.created)}</time>
                    {mine &&
                      !m.deleted &&
                      (m.seen ? (
                        <CheckCheck size={16} aria-label="Read" />
                      ) : m.delivered ? (
                        <CheckCheck size={16} aria-label="Delivered" />
                      ) : (
                        <Check size={14} aria-label="Sent" />
                      ))}
                  </div>
                  {(m.mine || m.theirs) && (
                    <button
                      className="reactionBadge"
                      title="View reactions"
                      onClick={() => pick(m.id)}
                    >
                      {m.mine}
                      {m.theirs}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {awayAfter && search === null && (
        <div className="latestAnchor">
          <button
            className="jumpLatest row"
            title="Jump to latest"
            onClick={() => {
              const el = list.current;
              if (el) {
                near.current = true;
                el.scrollTop = el.scrollHeight;
              }
              away(null);
            }}
          >
            {waiting > 0 && <span>{waiting} new</span>}
            <ArrowDown size={19} />
          </button>
        </div>
      )}
      {(library ||
        (photo && history.some((m) => m.id === photo && !m.deleted))) && (
        <SharedItems
          history={history}
          peer={peer}
          room={room}
          sources={sources}
          stars={stars}
          initial={photo || undefined}
          close={photo ? () => viewPhoto("") : close}
          back={photo ? () => viewPhoto("") : info}
          jump={jump}
        />
      )}
      <Composer
        room={room}
        peer={peer}
        reply={messageById.get(reply)}
        clearReply={() => toReply("")}
      />
      {appearance && (
        <Appearance
          key={String(view.ready) + defaults.theme + defaults.wall}
          view={view}
          close={close}
        />
      )}
      {item?.deleted && (
        <Dialog title="Message options" close={() => pick("")}>
          <button
            className="option danger"
            onClick={() => {
              pick("");
              setErase(item.id);
            }}
          >
            <Trash2 />
            Delete for me
          </button>
        </Dialog>
      )}
      {item && !item.deleted && (
        <Dialog
          title="Message options"
          close={() => {
            pick("");
            sendTo(false);
          }}
        >
          {!legacy && (
            <div className="reactList">
              {reactions.map((icon) => (
                <button
                  key={icon}
                  aria-label={"React " + icon}
                  aria-pressed={item.mine === icon}
                  onClick={async () => {
                    pick("");
                    try {
                      await room.react(peer, item, icon);
                    } catch (e) {
                      room.notify(errorText(e));
                    }
                  }}
                >
                  {icon}
                </button>
              ))}
            </div>
          )}
          <button
            className="option"
            onClick={() => {
              pick("");
              toReply(item.id);
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLElement>(".composer .messageInput")
                  ?.focus(),
              );
            }}
          >
            <Reply />
            Reply
          </button>
          <button
            className="option"
            onClick={() => {
              const next = stars.includes(item.id)
                ? stars.filter((i) => i !== item.id)
                : [...stars, item.id];
              star(next);
              localStorage.setItem(
                pref(key, "stars"),
                JSON.stringify(next.slice(-500)),
              );
              pick("");
            }}
          >
            <Star />
            {stars.includes(item.id) ? "Unstar" : "Star"} message
          </button>
          {!item.once_only && (
            <button
              className="option"
              onClick={() => {
                const next = pinned === item.id ? null : item.id;
                pin(next);
                if (next) localStorage.setItem(pinKey, next);
                else localStorage.removeItem(pinKey);
                pick("");
              }}
            >
              <Pin />
              {pinned === item.id
                ? "Unpin message"
                : "Pin message on this device"}
            </button>
          )}
          {!item.once_only && (
            <button className="option" onClick={() => sendTo(!forward)}>
              <Forward />
              Forward
            </button>
          )}
          {forward &&
            !item.once_only &&
            room.state.friends
              .filter((f) => f.status === "chat")
              .map((f) => (
                <button
                  key={f.id}
                  className="option"
                  onClick={async () => {
                    pick("");
                    sendTo(false);
                    try {
                      await room.post(
                        f,
                        { text: item.content.text, file: item.content.file },
                        "chat",
                        item.attachment
                          ? await room.media(peer, item)
                          : undefined,
                      );
                      room.notify("Forwarded to " + f.name);
                    } catch (e) {
                      room.notify(errorText(e));
                    }
                  }}
                >
                  To {f.name} · @{f.handle}
                </button>
              ))}
          <details className="settingBox">
            <summary>
              <Info size={16} />
              Message information
            </summary>
            <small>Sent · {formatStamp(item.created)}</small>
            {item.delivered && (
              <small>Delivered · {formatStamp(item.delivered)}</small>
            )}
            {item.seen && <small>Read · {formatStamp(item.seen)}</small>}
          </details>
          {item.mine && (
            <small>You reacted {item.mine} · Tap again to remove</small>
          )}
          {item.theirs && (
            <small>
              {peer.name} reacted {item.theirs}
            </small>
          )}
          {item.content.text && (
            <button
              className="option"
              onClick={async () => {
                pick("");
                try {
                  await navigator.clipboard.writeText(item.content.text);
                  room.notify("Message copied.");
                } catch {
                  room.notify("Clipboard permission needed.");
                }
              }}
            >
              <Copy />
              Copy message
            </button>
          )}
          {item.sender === room.me.id &&
            !legacy &&
            !item.once_only &&
            !item.device_only && (
              <button
                className="option"
                title="Edit message"
                onClick={() => {
                  pick("");
                  toEdit(item.id);
                }}
              >
                <Pencil />
                {item.attachment ? "Edit caption" : "Edit message"}
              </button>
            )}
          <button
            className="option danger"
            onClick={() => {
              pick("");
              sendTo(false);
              setErase(item.id);
            }}
          >
            <Trash2 />
            Delete
          </button>
        </Dialog>
      )}
      {editing && (
        <Dialog title="Edit message" close={() => toEdit("")}>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const text = String(
                new FormData(e.currentTarget).get("text"),
              ).trim();
              if (!text) return;
              try {
                await room.edit(peer, editing, text);
              } catch (e) {
                room.notify(errorText(e));
              } finally {
                toEdit("");
              }
            }}
          >
            <textarea
              className="editBody"
              rows={4}
              aria-label="Edit text"
              name="text"
              defaultValue={editing.content.text}
              maxLength={4000}
              required
              autoFocus
            />
            <button className="primary">Save changes</button>
          </form>
        </Dialog>
      )}
      {removing && (
        <Dialog title="Delete message?" close={() => setErase(null)}>
          <p>Delete for me hides this message on all your devices.</p>
          <button className="option" onClick={() => void remove("erase_me")}>
            <Trash2 />
            Delete for me
          </button>
          {removing.sender === room.me.id && !removing.deleted && (
            <button
              className="option danger"
              onClick={() => void remove("erase")}
            >
              <Trash2 />
              Delete for everyone
            </button>
          )}
          <button className="textButton" onClick={() => setErase(null)}>
            Cancel
          </button>
        </Dialog>
      )}
    </>
  );
}
