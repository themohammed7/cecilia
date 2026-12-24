import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Image as Photo,
  Link2,
  MessageSquare,
  Headphones,
  Play,
  Search,
  Star,
} from "lucide-react";
import { sizeLabel } from "@/lib/chat/attachments";
import type { Message, Room } from "@/lib/chat/room";
import type { Contact } from "@/lib/chat/types";
import { Dialog } from "./Shared";

// Recognize explicit HTTPS URLs only. No remote previews or background requests.
function linksIn(text: string) {
  const parts: { url: string; start: number }[] = [];
  for (const match of text.matchAll(/\bhttps:\/\/[^\s<>"`]+/gi)) {
    let url = match[0].replace(/[.,!?:;'”’]+$/u, "");
    if (url.endsWith(")") && !url.includes("(")) url = url.slice(0, -1);
    try {
      const parsed = new URL(url);
      if (
        parsed.username ||
        parsed.password ||
        /[\\\u202a-\u202e\u2066-\u2069]/u.test(url)
      )
        continue;
      parts.push({ url, start: match.index });
    } catch {
      /* Invalid URLs remain plain text. */
    }
  }
  return parts;
}

export function LinkedText({ text }: { text: string }) {
  const links = linksIn(text);
  if (!links.length) return text;
  const end = (index: number) =>
    index < 0 ? 0 : links[index].start + links[index].url.length;
  const pieces = links.flatMap(({ url, start: position }, index) => {
    const before = text.slice(end(index - 1), position);
    return [
      before,
      <a
        key={position}
        href={url}
        className="sharedLink"
        rel="noopener noreferrer"
        target="_blank"
      >
        {url}
      </a>,
    ];
  });
  return (
    <>
      {pieces}
      {text.slice(end(links.length - 1))}
    </>
  );
}

const tabs = ["Media", "Links", "Files", "Starred"] as const;
type Props = {
  history: Message[];
  room: Room;
  peer: Contact;
  sources: Map<string, string>;
  stars: string[];
  initial?: string;
  close: () => void;
  back: () => void;
  jump: (id: string) => void;
};
const date = (m: Message) =>
  new Date(m.created).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const visual = (m: Message) =>
  /^(image|video)\//.test(m.content.file?.type || "");
export function SharedItems({
  history,
  room,
  peer,
  sources,
  stars,
  initial,
  close,
  back,
  jump,
}: Props) {
  const [tab, select] = useState<(typeof tabs)[number]>("Media");
  const [query, search] = useState("");
  const [preview, open] = useState(initial);
  const gesture = useRef<[number, number] | null>(null);
  const all = history
    .filter(
      (m) =>
        !m.deleted &&
        !m.once_only &&
        !m.content.once &&
        Date.parse(m.expires) > room.state.now,
    )
    .reverse();
  const matches = all.filter((m) =>
    (m.content.text + " " + (m.content.file?.name ?? ""))
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const media = matches.filter(visual);
  const ready = media.filter((m) => sources.has(m.id));
  const index = ready.findIndex((m) => m.id === preview);
  const focus = ready[index];
  const file = focus?.content.file;
  const byline = (m: Message) =>
    (m.sender === room.me.id ? "You" : peer.name) + " · " + date(m);
  const go = (step: number) => {
    if (ready[index + step]) open(ready[index + step].id);
  };
  const toGrid = () => (initial ? close() : open(undefined));
  if (focus && file) {
    const url = sources.get(focus.id)!;
    return (
      <Dialog
        title={"Media " + (index + 1) + " of " + ready.length}
        close={toGrid}
      >
        <div
          className="mediaStage"
          onTouchStart={(e) => {
            const t = e.touches[0];
            gesture.current =
              e.touches.length === 1 ? [t.clientX, t.clientY] : null;
          }}
          onTouchCancel={() => {
            gesture.current = null;
          }}
          onTouchEnd={(e) => {
            const point = gesture.current;
            gesture.current = null;
            if (
              !point ||
              e.touches.length ||
              e.target instanceof HTMLVideoElement
            )
              return;
            const dx = e.changedTouches[0].clientX - point[0];
            if (
              Math.abs(dx) > 55 &&
              Math.abs(dx) >
                Math.abs(e.changedTouches[0].clientY - point[1]) * 1.5
            )
              go(dx > 0 ? 1 : -1);
          }}
        >
          {file.type.startsWith("video/") ? (
            <video key={url} src={url} controls playsInline />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element -- Already decrypted, local object URL. */
            <img src={url} alt={file.name} />
          )}
        </div>
        <div className="row mediaControl">
          <button
            className="icon"
            title="Previous media"
            disabled={index < 1}
            onClick={() => go(-1)}
          >
            <ChevronLeft />
          </button>
          <div className="grow truncate">
            <strong>{file.name}</strong>
            <small>{byline(focus)}</small>
          </div>
          <button
            className="icon"
            title="Next media"
            disabled={index === ready.length - 1}
            onClick={() => go(1)}
          >
            <ChevronRight />
          </button>
        </div>
        {focus.content.text && <p>{focus.content.text}</p>}
        <div className="row mediaActions">
          {!initial && (
            <button className="icon" title="All media" onClick={toGrid}>
              <ArrowLeft />
            </button>
          )}
          <button className="option grow" onClick={() => jump(focus.id)}>
            <MessageSquare />
            Go to message
          </button>
          <a className="icon" href={url} download={file.name} title="Save file">
            <Download />
          </a>
        </div>
      </Dialog>
    );
  }
  const links =
    tab === "Links"
      ? matches.flatMap((m) =>
          linksIn(m.content.text).map(({ url, start }) => ({ url, m, start })),
        )
      : [];
  const rows =
    tab === "Starred"
      ? matches.filter((m) => stars.includes(m.id))
      : matches.filter((m) => m.content.file && !visual(m));
  const count =
    tab === "Media"
      ? media.length
      : tab === "Links"
        ? links.length
        : rows.length;
  return (
    <Dialog title="Shared items" close={close} back={back}>
      <div className="collection">
        <div
          className="collectionTabs"
          role="group"
          aria-label="Shared item categories"
        >
          {tabs.map((label) => (
            <button
              key={label}
              aria-pressed={label === tab}
              onClick={() => {
                select(label);
                search("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="field">
          <Search />
          <input
            value={query}
            type="search"
            aria-label="Search shared items"
            placeholder={"Search " + tab.toLowerCase()}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="itemList" key={tab}>
          {tab === "Media" ? (
            <div className="tiles">
              {media.map((m) => {
                const src = sources.get(m.id),
                  name = m.content.file!.name;
                return (
                  <button
                    key={m.id}
                    aria-label={(src ? "View " : "Go to ") + name}
                    onClick={() => (src ? open(m.id) : jump(m.id))}
                  >
                    {!src ? (
                      <>
                        <Photo />
                        <span className="truncate">{name}</span>
                        <small>Open in chat</small>
                      </>
                    ) : m.content.file!.type.startsWith("video/") ? (
                      <>
                        <video src={src} preload="metadata" muted playsInline />
                        <Play className="tileBadge" size={24} />
                      </>
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element -- Uses existing private object URLs. */
                      <img loading="lazy" src={src} alt="" />
                    )}
                  </button>
                );
              })}
            </div>
          ) : tab === "Links" ? (
            links.map(({ url, m, start }) => (
              <div className="collectionRow row" key={m.id + "-" + start}>
                <Link2 />
                <a
                  className="truncate grow"
                  href={url}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <strong>
                    {new URL(url).host} <ArrowUpRight size={14} />
                  </strong>
                  <span>{url}</span>
                  <small>{byline(m)}</small>
                </a>
                <button
                  title="Go to message"
                  className="icon"
                  onClick={() => jump(m.id)}
                >
                  <MessageSquare />
                </button>
              </div>
            ))
          ) : (
            rows.map((m) => (
              <button
                className="collectionRow row"
                key={m.id}
                onClick={() => jump(m.id)}
              >
                {tab === "Starred" ? (
                  <Star />
                ) : m.content.file?.type.startsWith("audio/") ? (
                  <Headphones />
                ) : (
                  <FileText />
                )}
                <span className="grow truncate">
                  <strong>
                    {tab === "Starred"
                      ? m.content.text || m.content.file?.name
                      : m.content.file?.name}
                  </strong>
                  <small>
                    {m.content.file
                      ? sizeLabel(m.content.file.size) + " · "
                      : ""}
                    {byline(m)}
                  </small>
                </span>
                <MessageSquare size={18} />
              </button>
            ))
          )}
          {!count && (
            <p className="nothing">
              {query
                ? "No matches"
                : tab === "Starred"
                  ? "Star a message to find it here."
                  : "No " + tab.toLowerCase() + " in the loaded messages."}
            </p>
          )}
        </div>
        <footer className="row">
          <small className="grow">
            {count} {count === 1 ? "item" : "items"} · {peer.name}
          </small>
          {room.state.more && (
            <button className="textButton" onClick={() => room.older()}>
              Load earlier messages
            </button>
          )}
        </footer>
      </div>
    </Dialog>
  );
}
