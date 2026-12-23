import { useEffect, useState } from "react";
import { ImagePlus, CirclePlus, Trash2, Camera } from "lucide-react";
import { Avatar, Dialog, formatTime } from "./Shared";
import { Capture } from "./Capture";
import { rpc } from "@/lib/chat/api";
import {
  errorText,
  type Contact,
  type Person,
  allowedMedia,
} from "@/lib/chat/types";
import { storyKey, seal, openNote, openFile } from "@/lib/chat/crypto";
import { normalizeAttachment } from "@/lib/chat/attachments";
import type { Room } from "@/lib/chat/room";
import { readList, pref } from "./Settings";

type Story = {
  id: string;
  owner: string;
  created: string;
  seen: string | null;
  views: string[] | null;
};
type StoryData = { text: string; color: number; type?: string };
type Opened = StoryData & { src?: string; person: Person; story: Story };
const colors = ["#374999", "#146a62", "#963d68", "#83452b", "#3e3454"];
const frame = (id: string, sender: string) => ({
  id,
  sender,
  target: sender,
  kind: "story" as const,
});
const wrapper = (id: string, sender: string, target: string) => ({
  id,
  sender,
  target,
  kind: "audience" as const,
});

export function Updates({
  room,
  friends,
  openChat,
}: {
  room: Room;
  friends: Contact[];
  openChat: (id: string) => void;
}) {
  const me = room.me;
  const contacts = friends.filter((f) => f.status === "chat");
  const [list, show] = useState<Story[]>([]);
  const [compose, edit] = useState(false);
  const [audience, setAudience] = useState<string[]>([]);
  const [file, attach] = useState<File>();
  const [color, tint] = useState(0);
  const [busy, wait] = useState(false);
  const [msg, note] = useState("");
  const [current, view] = useState<Opened>();
  const [capture, camera] = useState(false);
  const [muted, mute] = useState(() => readList(me.id, "mutedUpdates"));
  const [version, reload] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () =>
      rpc<Story[]>("stories")
        .then((result) => {
          if (live) show(result);
        })
        .catch((e) => {
          if (live) note(errorText(e));
        });
    void load();
    const timer = setInterval(load, 7000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [version]);
  const url = current?.src;
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  const shown =
    current &&
    list.some((s) => s.id === current.story.id) &&
    Date.parse(current.story.created) + 86400000 > room.state.now
      ? current
      : undefined;
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    note("");
    try {
      await fn();
      reload((n) => n + 1);
    } catch (e) {
      note(errorText(e));
    } finally {
      wait(false);
    }
  }
  function pick(f?: File) {
    if (!f) return;
    try {
      const valid = normalizeAttachment(f);
      if (!/^(image|video)\//.test(valid.type))
        throw Error("Select a photo or video.");
      attach(valid);
      note("");
    } catch (e) {
      note(errorText(e));
    }
  }
  async function post(text: string) {
    if (!text && !file) throw Error("Write something or add a photo or video.");
    const id = crypto.randomUUID(),
      { code, key } = await storyKey();
    const recipients = [me, ...contacts.filter((f) => audience.includes(f.id))];
    if (recipients.length < 2) throw Error("Choose who can see this update.");
    const boxes = Object.fromEntries(
      await Promise.all(
        recipients.map(async (person) => [
          person.id,
          (
            await seal(
              (await room.cipher(person)).key,
              wrapper(id, me.id, person.id),
              code,
            )
          ).body,
        ]),
      ),
    );
    const data = await seal(
      key,
      frame(id, me.id),
      { text, color, type: file?.type },
      file,
    );
    await room.action("story_post", { id, ...data, boxes });
    attach(undefined);
    edit(false);
  }
  async function open(story: Story, person: Person) {
    const { id, owner } = story;
    const response = await rpc<{ body: string; file?: string; box: string }>(
      "story_open",
      { id },
    );
    const code = await openNote<string>((await room.cipher(person)).key, {
      ...wrapper(id, owner, me.id),
      body: response.box,
    });
    const { key } = await storyKey(code);
    const data = await openNote<StoryData>(key, {
      ...frame(id, owner),
      body: response.body,
    });
    if (
      typeof data.text !== "string" ||
      !Number.isInteger(data.color) ||
      data.color < 0 ||
      data.color >= colors.length
    )
      throw Error("Invalid update.");
    if (
      response.file &&
      (!data.type ||
        !allowedMedia.test(data.type) ||
        !/^(video|image)\//.test(data.type))
    )
      throw Error("Unsupported media.");
    const src = response.file
      ? URL.createObjectURL(
          new Blob([await openFile(key, frame(id, owner), response.file)], {
            type: data.type,
          }),
        )
      : undefined;
    view({ ...data, src, person, story });
  }
  function status(s: Story) {
    const person =
      s.owner === me.id ? me : contacts.find((c) => c.id === s.owner);
    if (!person) return null;
    return (
      <button
        key={s.id}
        disabled={busy}
        className={"contact row storyEntry " + (s.seen ? "" : "fresh")}
        onClick={() => run(() => open(s, person))}
      >
        <Avatar person={person} />
        <div className="grow">
          <strong>{person === me ? "My update" : person.name}</strong>
          <small>
            {formatTime(s.created)}
            {person === me ? " · " + (s.views?.length ?? 0) + " views" : ""}
          </small>
        </div>
      </button>
    );
  }
  const feedback = msg && <small role="alert">{msg}</small>;
  const owner = shown?.person.id === me.id;
  const target = contacts.find((f) => f.id === shown?.story.owner);
  async function reply(text: string) {
    if (target && text) {
      await room.post(
        target,
        { text: "Replied to your update · " + text },
        "chat",
      );
      openChat(target.id);
    }
  }
  return (
    <>
      <button
        className="contact row postUpdate"
        onClick={() => {
          attach(undefined);
          setAudience([]);
          edit(true);
          note("");
        }}
      >
        <CirclePlus />
        <div>
          <strong>Add status</strong>
          <small>Share with people you choose</small>
        </div>
      </button>
      <small className="sectionLabel">Recent updates</small>
      {!list.length && <p className="sideEmpty">No updates yet</p>}
      {list.filter((s) => !muted.includes(s.owner)).map(status)}
      {list.some((s) => muted.includes(s.owner)) && (
        <details className="settingBox">
          <summary>Muted</summary>
          {list.filter((s) => muted.includes(s.owner)).map(status)}
        </details>
      )}
      {!compose && !shown && feedback}
      {compose && (
        <Dialog
          title="New status"
          close={() => {
            if (!busy) edit(false);
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const text = String(
                new FormData(e.currentTarget).get("text"),
              ).trim();
              void run(() => post(text));
            }}
          >
            <textarea
              maxLength={600}
              className="storyText"
              name="text"
              placeholder="Share a moment…"
              style={{ background: colors[color] }}
            />
            <div className="row">
              {colors.map((bg, i) => (
                <button
                  type="button"
                  key={bg}
                  className="colorDot"
                  aria-pressed={color === i}
                  aria-label={"Background " + (i + 1)}
                  style={{ background: bg }}
                  onClick={() => tint(i)}
                />
              ))}
            </div>
            <div className="row">
              <label className="pickPhoto">
                <ImagePlus />
                Photo or video
                <input
                  className="sr-only"
                  type="file"
                  accept="image/*,video/*"
                  onChange={(e) => pick(e.target.files?.[0])}
                />
              </label>
              <button
                type="button"
                className="icon"
                title="Open camera"
                onClick={() => camera(true)}
              >
                <Camera />
              </button>
            </div>
            {file && (
              <button
                type="button"
                className="textButton"
                onClick={() => attach(undefined)}
              >
                Remove {file.name}
              </button>
            )}
            <strong>Share only with · {audience.length}</strong>
            <small>
              Updates disappear after one day. You can see who viewed them.
            </small>
            {!contacts.length ? (
              <small>Start a private chat to add a contact.</small>
            ) : (
              <label className="check">
                <input
                  type="checkbox"
                  checked={audience.length === contacts.length}
                  onChange={(e) =>
                    setAudience(
                      e.target.checked ? contacts.map((c) => c.id) : [],
                    )
                  }
                />
                All listed contacts
              </label>
            )}
            {contacts.map((f) => (
              <label key={f.id} className="check">
                <input
                  type="checkbox"
                  checked={audience.includes(f.id)}
                  onChange={(e) =>
                    setAudience(
                      e.target.checked
                        ? [...audience, f.id]
                        : audience.filter((id) => id !== f.id),
                    )
                  }
                />
                {f.name} · @{f.handle}
              </label>
            ))}
            {feedback}
            <button className="primary" disabled={busy || !audience.length}>
              Post status
            </button>
          </form>
          {capture && (
            <Capture
              owner={me.id}
              done={(f) => {
                camera(false);
                pick(f);
              }}
            />
          )}
        </Dialog>
      )}
      {shown && (
        <Dialog
          title={shown.person.name + " · " + formatTime(shown.story.created)}
          close={() => view(undefined)}
        >
          <div
            className="storyText"
            style={{ background: colors[shown.color] }}
          >
            {shown.src &&
              (shown.type?.startsWith("video/") ? (
                <video src={shown.src} playsInline controls />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- temporary decrypted status
                <img src={shown.src} alt="Status" />
              ))}
            {shown.text}
          </div>
          {owner ? (
            <>
              <small>
                Viewed by{" "}
                {shown.story.views?.map((h) => "@" + h).join(", ") ||
                  "nobody yet"}
              </small>
              <button
                className="option danger"
                onClick={() =>
                  run(async () => {
                    await room.action("story_delete", { id: shown.story.id });
                    view(undefined);
                  })
                }
              >
                <Trash2 />
                Delete status
              </button>
            </>
          ) : (
            <>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = String(
                    new FormData(e.currentTarget).get("reply"),
                  ).trim();
                  void run(() => reply(text));
                }}
              >
                <span className="field grow">
                  <input
                    name="reply"
                    placeholder="Reply privately"
                    maxLength={1000}
                    required
                  />
                </span>
                <button className="textButton" disabled={busy}>
                  Send
                </button>
              </form>
              <div className="row">
                {["❤️", "😂", "🔥", "👏"].map((icon) => (
                  <button
                    key={icon}
                    className="icon"
                    onClick={() => run(() => reply(icon))}
                  >
                    {icon}
                  </button>
                ))}
              </div>
              <button
                className="textButton"
                onClick={() => {
                  const other = shown.person.id;
                  const next = muted.includes(other)
                    ? muted.filter((v) => v !== other)
                    : [...muted, other];
                  mute(next);
                  localStorage.setItem(
                    pref(me.id, "mutedUpdates"),
                    JSON.stringify(next),
                  );
                  view(undefined);
                }}
              >
                {muted.includes(shown.person.id) ? "Unmute" : "Mute"} updates
              </button>
            </>
          )}
          {feedback}
        </Dialog>
      )}
    </>
  );
}
