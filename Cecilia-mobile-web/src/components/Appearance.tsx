import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { get, del } from "idb-keyval";
import { ImagePlus, Check, RotateCcw } from "lucide-react";
import { rpc } from "@/lib/chat/api";
import { sealAppearance, openAppearance } from "@/lib/chat/crypto";
import { photoTypes, preparePhoto } from "@/lib/chat/photos";
import { walls, wallpaper } from "@/lib/chat/wallpapers";
import { errorText, type Identity } from "@/lib/chat/types";
import { Dialog } from "./Shared";

const colors = {
  Indigo: ["#4655b5", "#ffc247"],
  Lagoon: ["#08685e", "#70e2bc"],
  Rose: ["#a03561", "#ff9fb6"],
  Plum: ["#783cb0", "#c6abff"],
  Ocean: ["#1765a6", "#84cbff"],
  Cocoa: ["#885136", "#efb795"],
};
export type Style = {
  theme: keyof typeof colors;
  wall: (typeof walls)[number] | "Photo";
  photo?: string;
  dim?: number;
  blur?: number;
};
const standard: Style = { theme: "Lagoon", wall: "Doodles" };
function valid(value: unknown): value is Style {
  const v = value as Style;
  return (
    !!v &&
    Object.hasOwn(colors, v.theme) &&
    (v.wall === "Photo"
      ? typeof v.photo === "string" &&
        /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(v.photo)
      : walls.some((w) => w === v.wall)) &&
    (v.blur === undefined ||
      (Number.isInteger(v.blur) && v.blur >= 0 && v.blur <= 16)) &&
    (v.dim === undefined ||
      (Number.isInteger(v.dim) && v.dim >= 0 && v.dim <= 85))
  );
}
export function useAppearance(me: Identity, peer?: string, base = standard) {
  const [custom, change] = useState<Style | null>(null);
  const [ready, finish] = useState(false);
  const [issue, report] = useState("");
  const scope = peer ?? me.id;
  const oldKey = "mayfly-look:" + me.id + ":" + scope;
  useEffect(() => {
    let alive = true;
    async function read() {
      const box = await rpc<string | null>("style", { peer: scope });
      if (box) {
        const restored = await openAppearance(me, scope, box);
        if (!valid(restored)) throw Error();
        return restored;
      }
      if (!peer) return null;
      const old = await get<Omit<Style, "photo"> & { photo?: Blob }>(
        oldKey,
      ).catch(() => null);
      if (!old) return null;
      const migrated = {
        ...old,
        photo: old.photo ? await preparePhoto(old.photo) : undefined,
      };
      return valid(migrated) ? migrated : null;
    }
    read()
      .then((v) => {
        if (alive) change(v);
      })
      .catch(() => {
        if (alive)
          report(
            "Couldn’t load saved settings. Saving here will replace them.",
          );
      })
      .finally(() => {
        if (alive) finish(true);
      });
    return () => {
      alive = false;
    };
  }, [me, scope, peer, oldKey]);
  const look = custom ?? base;
  const css = useMemo(
    () =>
      ({
        ...wallpaper(look.wall, look.photo, false, look.dim),
        "--bubble": colors[look.theme][0],
        "--wall-blur": (look.blur ?? 0) + "px",
      }) as CSSProperties,
    [look],
  );
  const appStyle = {
    "--lamp": colors[look.theme][1],
    "--highlight": colors[look.theme][1],
    "--tone": colors[look.theme][0],
  } as CSSProperties;
  async function save(value: Style | null) {
    const box = value ? await sealAppearance(me, scope, value) : null;
    await rpc("save_style", { peer: scope, box });
    if (peer) await del(oldKey).catch(() => {});
    report("");
    change(value);
  }
  return { look, ready, issue, peer, css, appStyle, save };
}
type Props = { view: ReturnType<typeof useAppearance>; close: () => void };
export function Appearance({ view, close }: Props) {
  const [value, update] = useState(view.look);
  const [error, setError] = useState("");
  const [busy, wait] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  async function choose(file?: File) {
    if (!file) return;
    wait(true);
    setError("");
    try {
      const photo = await preparePhoto(file);
      update({ ...value, wall: "Photo", photo });
      preview.current?.scrollIntoView({ block: "nearest" });
    } catch (e) {
      setError(errorText(e));
    } finally {
      wait(false);
    }
  }
  async function save(v: Style | null) {
    wait(true);
    setError("");
    try {
      await view.save(v);
      close();
    } catch (e) {
      setError(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog
      title={view.peer ? "Chat appearance" : "Themes and wallpapers"}
      close={() => {
        if (!busy) close();
      }}
    >
      {view.ready ? (
        <div className="themeStudio">
          <small>
            {view.peer
              ? "Only you see this theme in this conversation."
              : "Defaults for all chats without a personal theme."}
          </small>
          <div
            ref={preview}
            className={"miniChat wall" + value.wall}
            style={
              {
                ...wallpaper(value.wall, value.photo, false, value.dim),
                "--wall-blur": (value.blur ?? 0) + "px",
              } as CSSProperties
            }
          >
            <div className="bubble theirs">
              <p>Free to talk?</p>
            </div>
            <div
              className="bubble mine"
              style={{ background: colors[value.theme][0] }}
            >
              <p>Calling you now</p>
            </div>
          </div>
          <header>
            <strong>Chat color</strong>
            <small>{value.theme}</small>
          </header>
          <div className="swatches">
            {Object.entries(colors).map(([key, [bg]]) => (
              <button
                type="button"
                key={key}
                title={key}
                aria-pressed={key === value.theme}
                style={{ background: bg }}
                onClick={() =>
                  update({ ...value, theme: key as Style["theme"] })
                }
              >
                {key === value.theme && <Check size={19} />}
              </button>
            ))}
          </div>
          <header>
            <strong>Wallpaper</strong>
            <input
              hidden
              type="file"
              ref={input}
              aria-label="Wallpaper image"
              accept={photoTypes}
              onChange={(e) => {
                void choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              disabled={busy}
              type="button"
              className="pickPhoto"
              onClick={() => input.current?.click()}
            >
              <ImagePlus size={17} />
              Choose a photo
            </button>
          </header>
          {value.wall === "Photo" && (
            <label className="row">
              Dim photo
              <input
                aria-label="Dim photo"
                className="grow"
                type="range"
                min="0"
                max="85"
                value={value.dim ?? 30}
                onChange={(e) =>
                  update({ ...value, dim: Number(e.target.value) })
                }
              />
            </label>
          )}
          {value.wall === "Photo" && (
            <label className="row">
              Blur photo
              <input
                className="grow"
                type="range"
                min="0"
                max="16"
                value={value.blur ?? 0}
                onChange={(e) =>
                  update({ ...value, blur: Number(e.target.value) })
                }
              />
            </label>
          )}
          <div className="wallList">
            {walls.map((w) => (
              <button
                type="button"
                key={w}
                className={"wall" + w}
                style={wallpaper(w, undefined, true)}
                aria-pressed={w === value.wall}
                onClick={() => update({ theme: value.theme, wall: w })}
              >
                <span>{w}</span>
              </button>
            ))}
          </div>
          {(error || view.issue) && (
            <p role="alert" className="error">
              {error || view.issue}
            </p>
          )}
          <div className="themeActions">
            <button
              className="primary"
              disabled={busy}
              onClick={() => void save(value)}
            >
              {busy ? "One moment…" : "Save appearance"}
            </button>
            <button
              className="textButton row"
              disabled={busy}
              onClick={() => void save(null)}
            >
              <RotateCcw size={15} />
              {view.peer ? "Use account theme" : "Restore default"}
            </button>
          </div>
        </div>
      ) : (
        <small>Loading your theme…</small>
      )}
    </Dialog>
  );
}
