import { pushEnabled, showAlert } from "./notifications";
import { validAttachment } from "./attachments";
import { listen, local, paired, remoteTest, rpc } from "./api";
import { channel, openFile, openNote, seal } from "./crypto";
import { Direct } from "./direct";
import {
  cachedEnvelope,
  keepEnvelope,
  forgetEnvelope,
  localMode,
  sweep,
} from "./vault";
import { Calls, callLog, type Call } from "./calls";
import {
  errorText,
  type Person,
  type Identity,
  type Contact,
  type Inbox,
  type Note,
  type Content,
  type Signal,
  maxFile,
} from "./types";

export const reactions = [
  "👍",
  "❤️",
  "😂",
  "😮",
  "😢",
  "🙏",
  "😍",
  "🥳",
  "🔥",
  "👏",
  "😁",
  "💯",
];
export type Message = Note & {
  content: Content;
  mine?: string;
  theirs?: string;
};
export type Friend = Contact & { preview?: string };
type State = {
  announcement: string;
  stories: boolean;
  pending: number;
  id: string | null;
  friends: Friend[];
  history: Message[];
  more: boolean;
  now: number;
  loading: boolean;
  offline: boolean;
  toast: string;
  call: Call | null;
};
type Cipher = Awaited<ReturnType<typeof channel>>;

export class Room {
  state: State = {
    announcement: "",
    stories: true,
    pending: 0,
    id: null,
    friends: [],
    history: [],
    more: false,
    now: 0,
    loading: true,
    offline: false,
    toast: "",
    call: null,
  };
  private locked = false;
  get canPreview() {
    return this.active && !this.locked;
  }
  setLocked(value: boolean) {
    this.locked = value;
  }
  drafts = new Map<string, string>();
  private queue: {
    peer: string;
    id: string;
    kind: string;
    body: string;
    file?: string;
    once: boolean;
  }[] = [];
  private subscribers = new Set<() => void>();
  private keys = new Map<string, Promise<Cipher>>();
  private clear = new Map<string, Message>();
  private handled = new Set<string>();
  private ringingOffer?: string;
  private offset = 0;
  private fetching = false;
  private again = false;
  private active = false;
  private openPair = paired;
  private typedAt = 0;
  private lastContact = Date.now();
  private limit = 60;
  private toastTimer?: ReturnType<typeof setTimeout>;
  readonly direct = new Direct((p, s) => this.post(p, s, "signal"));
  readonly calls = new Calls(
    (p, s) => this.post(p, s, "signal"),
    (call) => {
      if (this.ringingOffer && call?.phase !== "Incoming call") {
        const id = this.ringingOffer;
        this.ringingOffer = undefined;
        void rpc("ack", { id }).catch(() => {});
      }
      this.patch({ call, ...(call ? { toast: "" } : {}) });
    },
    (msg) => this.notify(msg),
    async (peer) => (await this.cipher(peer)).key,
    () => this.me.id,
  );
  constructor(
    readonly me: Identity,
    private signedOut: () => void,
  ) {}
  subscribe = (fn: () => void) => {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  };
  read = () => this.state;
  private patch(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.subscribers.forEach((fn) => fn());
  }
  notify = (toast: string) => {
    clearTimeout(this.toastTimer);
    this.patch({ toast });
    this.toastTimer = setTimeout(() => this.patch({ toast: "" }), 5000);
  };
  connect() {
    this.active = true;
    const tidy = () => {
      void sweep(this.me.id).catch(() => {});
    };
    tidy();
    const cleanup = setInterval(tidy, 300000);
    const unsubscribe = listen(this.me.id, this.refresh);
    const loop = setInterval(
      () => {
        if (!document.hidden || this.calls.current || this.queue.length)
          this.refresh();
      },
      local ? 1150 : 20000,
    );
    const timer = setInterval(() => {
      if (
        remoteTest &&
        this.calls.current &&
        Date.now() - this.lastContact > 15000
      ) {
        this.calls.end("The test server is no longer reachable.", false);
      }
      const now = Date.now() + this.offset;
      for (const [id, m] of this.clear)
        if (Date.parse(m.expires) <= now) this.clear.delete(id);
      const history = this.state.history.filter(
        (m) => Date.parse(m.expires) > now,
      );
      const expired = this.state.friends.some(
        (c) => c.last && Date.parse(c.last.expires) <= now,
      );
      if (expired) this.refresh();
      this.patch({
        now,
        ...(history.length === this.state.history.length ? {} : { history }),
      });
    }, 1000);
    window.addEventListener("online", this.refresh);
    const hang = (event: PageTransitionEvent) => {
      if (!event.persisted) this.calls.end();
    };
    window.addEventListener("pagehide", hang);
    document.addEventListener("visibilitychange", this.refresh);
    this.refresh();
    return () => {
      this.active = false;
      window.removeEventListener("online", this.refresh);
      this.queue = [];
      unsubscribe?.();
      clearInterval(loop);
      clearInterval(cleanup);
      this.direct.cancel(false);
      clearInterval(timer);
      clearTimeout(this.toastTimer);
      window.removeEventListener("pagehide", hang);
      document.removeEventListener("visibilitychange", this.refresh);
      this.calls.end();
      this.clear.clear();
      this.keys.clear();
    };
  }
  select(id: string | null) {
    if (id === this.state.id) return;
    this.limit = 60;
    this.patch({ id, history: [], more: false, loading: !!id });
    this.refresh();
  }
  older() {
    this.limit += 60;
    this.refresh();
  }
  async action(action: string, args: object) {
    await rpc(action, args);
    this.refresh();
  }
  cipher(peer: Person) {
    const tag = "mayfly-pin:" + this.me.id + ":" + peer.id;
    const pinned = localStorage.getItem(tag);
    if (pinned && pinned !== peer.pub)
      throw Error(
        "Contact key changed. Do not send until you verify their identity.",
      );
    if (!pinned) localStorage.setItem(tag, peer.pub);
    if (!this.keys.has(peer.id)) this.keys.set(peer.id, channel(this.me, peer));
    return this.keys.get(peer.id)!;
  }
  keyChanged(peer: Person) {
    const pin = localStorage.getItem(
      "mayfly-pin:" + this.me.id + ":" + peer.id,
    );
    return !!pin && pin !== peer.pub;
  }
  reviewKey(peer: Person) {
    return this.keyChanged(peer) ? channel(this.me, peer) : this.cipher(peer);
  }
  acceptKey(peer: Person) {
    localStorage.setItem("mayfly-pin:" + this.me.id + ":" + peer.id, peer.pub);
    this.keys.delete(peer.id);
    this.clear.clear();
    this.refresh();
  }
  private messageKey(peer: Contact, n: Note) {
    const old = n.sender === peer.id ? n.sender_old_pub : n.target_old_pub;
    const key = peer.id + ":" + old;
    if (!old) return this.cipher(peer);
    if (!this.keys.has(key))
      this.keys.set(key, channel(this.me, { ...peer, pub: old }));
    return this.keys.get(key)!;
  }
  async post(
    peer: Contact,
    data: Content | Signal,
    kind: "chat" | "signal",
    blob?: Blob,
  ) {
    const { key } = await this.cipher(peer);
    const header = {
      id: crypto.randomUUID(),
      sender: this.me.id,
      target: peer.id,
      kind,
    };
    if (blob && blob.size > maxFile)
      throw Error("The attachment limit is 12 MB.");
    const envelope = await seal(key, header, data, blob);
    let staged = false;
    if (
      kind === "chat" &&
      localMode(this.me.id) &&
      !("once" in data && data.once)
    ) {
      try {
        await keepEnvelope(
          this.me.id,
          peer.id,
          header.id,
          envelope,
          peer.hours ? Date.now() + peer.hours * 3600000 : 253402214400000,
        );
        staged = true;
      } catch {
        throw Error(
          "Cannot save on this device. Free space or disable device delivery.",
        );
      }
    }
    const args = {
      staged,
      peer: peer.id,
      id: header.id,
      kind,
      ...envelope,
      ...(kind === "signal" && "type" in data && data.type === "offer"
        ? { alert: data.video ? "video" : "voice" }
        : {}),
      once: "once" in data && !!data.once,
    };
    if (kind === "chat" && (!navigator.onLine || this.state.offline)) {
      if (this.queue.length >= 15)
        throw Error("Reconnect before adding more messages.");
      this.queue.push(args);
      this.patch({ pending: this.queue.length });
      this.notify("Queued in this tab until you reconnect. Keep it open.");
      return;
    }
    try {
      await this.action("send", args);
    } catch (e) {
      if (staged && !(e instanceof TypeError))
        void forgetEnvelope(this.me.id, peer.id, header.id).catch(() => {});
      throw e;
    }
  }
  typing(peer: Contact, activity = "typing") {
    if (Date.now() - this.typedAt < 3000) return;
    this.typedAt = Date.now();
    void rpc("typing", { peer: peer.id, activity }).catch(() => {});
  }
  async react(peer: Contact, message: Message, emoji: string) {
    const { key } = await this.cipher(peer);
    const body =
      message.mine === emoji
        ? null
        : (
            await seal(
              key,
              {
                id: message.id,
                sender: this.me.id,
                target: peer.id,
                kind: "reaction",
              },
              emoji,
            )
          ).body;
    await this.action("react", { peer: peer.id, id: message.id, body });
  }
  async edit(peer: Contact, message: Message, text: string) {
    const { key } = await this.cipher(peer);
    const { body } = await seal(key, message, {
      ...message.content,
      text,
    });
    await this.action("edit", {
      id: message.id,
      body,
      caption: message.attachment,
    });
    void forgetEnvelope(this.me.id, peer.id, message.id).catch(() => {});
  }
  async pages(peer: Contact) {
    const notes: Note[] = [];
    let first: Note | undefined;
    for (;;) {
      const result: Inbox = await rpc<Inbox>("inbox", {
        peer: peer.id,
        active: false,
        limit: 500,
        before: first?.created,
        before_id: first?.id,
      });
      if (!result.messages.length || result.messages[0].id === first?.id) break;
      notes.unshift(...result.messages);
      if (result.messages.length < 500) break;
      first = result.messages[0];
    }
    return notes.filter(
      (n) =>
        !n.deleted &&
        !n.once_only &&
        Date.parse(n.expires) > Date.now() + this.offset,
    );
  }
  async purge(peer: string) {
    if (this.direct.state?.peer.id === peer) this.direct.cancel();
    if (this.calls.current?.peer.id === peer) this.calls.end("", false);
    this.queue = this.queue.filter((n) => n.peer !== peer);
    this.drafts.delete("draft:" + this.me.id + ":" + peer);
    for (const [id, n] of this.clear)
      if (n.target === peer || n.sender === peer) this.clear.delete(id);
    for (const key of [
      "draft:" + this.me.id + ":" + peer,
      "cecilia:" + this.me.id + ":" + peer + ":stars",
      "pinnedNote:" + this.me.id + ":" + peer,
    ])
      localStorage.removeItem(key);
    localStorage.setItem(
      "calls:" + this.me.id,
      JSON.stringify(callLog(this.me.id).filter((v) => v.peer !== peer)),
    );
    this.patch({
      pending: this.queue.length,
      ...(this.state.id === peer ? { history: [] } : {}),
    });
    await sweep(this.me.id, peer).catch(() =>
      this.notify("Check device storage. Local cleanup was interrupted."),
    );
  }
  private async retain(peer: Contact, n: Note, file?: string) {
    if (
      !n.staged ||
      n.device_only ||
      n.once_only ||
      n.deleted ||
      !localMode(this.me.id) ||
      n.attachment !== !!file
    )
      return;
    try {
      await keepEnvelope(
        this.me.id,
        peer.id,
        n.id,
        { body: n.body, file },
        Date.parse(n.expires),
      );
      if (n.target === this.me.id)
        await rpc("saved_local", { peer: peer.id, id: n.id, body: n.body });
    } catch {
      this.notify(
        "Could not confirm device storage. Your chat stays in normal delivery.",
      );
    }
  }
  async encryptedFile(peer: Contact, n: Message) {
    const saved =
      !n.once_only && n.staged
        ? await cachedEnvelope(this.me.id, peer.id, n.id)
        : null;
    if (saved?.file && saved.body === n.body) return saved.file;
    if (n.device_only)
      throw Error("File stored on another device. Restore a backup.");
    return rpc<string>("file", { id: n.id, open: n.once_only });
  }
  async media(peer: Contact, n: Message) {
    const file = n.content.file;
    if (!file || !validAttachment(file)) throw Error("Unsupported media.");
    const { key } = await this.messageKey(peer, n);
    const encrypted = await this.encryptedFile(peer, n);
    const data = await openFile(key, n, encrypted);
    if (data.byteLength !== file.size) throw Error("File size did not match.");
    await this.retain(peer, n, encrypted);
    return new Blob([data], { type: file.type });
  }
  async unpack(p: Contact, n: Note, exporting = false): Promise<Message> {
    if (n.deleted) {
      this.clear.delete(n.id);
      if (n.staged) void forgetEnvelope(this.me.id, p.id, n.id).catch(() => {});
      return {
        ...n,
        content: {
          text:
            n.sender === this.me.id
              ? "You deleted this message"
              : "This message was deleted",
        },
      };
    }
    if (n.sender === this.me.id ? n.sender_old_pub : n.target_old_pub)
      return { ...n, content: { text: "Encrypted before your key reset" } };
    if (n.device_only) {
      const saved = await cachedEnvelope(this.me.id, p.id, n.id);
      if (!saved)
        return {
          ...n,
          content: { text: "Stored on another device. Restore a backup." },
        };
      n = { ...n, body: saved.body };
    }
    const cached = this.clear.get(n.id);
    if (
      cached &&
      cached.body === n.body &&
      cached.sender === n.sender &&
      cached.target === n.target &&
      cached.sender_reaction === n.sender_reaction &&
      cached.target_reaction === n.target_reaction
    )
      return {
        ...n,
        content: cached.content,
        mine: cached.mine,
        theirs: cached.theirs,
      };
    try {
      const { key } = await this.messageKey(p, n);
      const content = await openNote<Content>(key, n);
      if (
        typeof content.text !== "string" ||
        (content.file && !validAttachment(content.file))
      )
        throw Error();
      const m: Message = { ...n, content };
      for (const sender of [n.sender, n.target]) {
        const body =
          sender === n.sender ? n.sender_reaction : n.target_reaction;
        if (!body) continue;
        const own = sender === this.me.id;
        const emoji = await openNote<string>(key, {
          id: n.id,
          sender,
          target: own ? p.id : this.me.id,
          body,
          kind: "reaction",
        }).catch(() => "");
        if (reactions.includes(emoji)) m[own ? "mine" : "theirs"] = emoji;
      }
      if (!exporting) {
        this.clear.set(n.id, m);
        if (!n.attachment) await this.retain(p, n);
      }
      return m;
    } catch {
      return { ...n, content: { text: "Unable to verify this message." } };
    }
  }
  refresh = () => {
    if (!this.active) return;
    if (this.fetching) {
      this.again = true;
      return;
    }
    this.fetching = true;
    void this.sync()
      .catch((e) => {
        if (
          this.active &&
          ["Sign in again.", "Your account has been suspended."].includes(
            errorText(e),
          )
        ) {
          this.signedOut();
          return;
        }
        if (!this.state.offline) this.notify(errorText(e));
        this.patch({ loading: false, offline: true });
      })
      .finally(() => {
        this.fetching = false;
        if (this.again) {
          this.again = false;
          this.refresh();
        }
      });
  };
  private async sync() {
    const { id } = this.state;
    const limit = this.limit;
    const inbox = await rpc<Inbox>("inbox", {
      peer: id,
      limit,
      active: !this.locked && document.visibilityState === "visible",
    });
    if (inbox.selfKey && inbox.selfKey !== this.me.pub) {
      this.queue = [];
      this.signedOut();
      return;
    }
    this.lastContact = Date.now();
    if (!this.active || id !== this.state.id) return;
    if (this.queue.length) {
      try {
        await rpc("send", this.queue[0]);
      } catch (e) {
        if (!navigator.onLine || e instanceof TypeError) throw e;
        this.notify("Queued message could not be sent. " + errorText(e));
      }
      this.queue.shift();
      this.patch({ pending: this.queue.length });
      this.again = true;
    }
    const now = Date.parse(inbox.now);
    this.offset = now - Date.now();
    const friends = await Promise.all(
      inbox.contacts.map(async (p) => {
        const last = p.last ? await this.unpack(p, p.last) : null;
        return {
          ...p,
          name:
            localStorage.getItem("nickname:" + this.me.id + ":" + p.id) ||
            p.name,
          preview:
            (last?.once_only ? (last.opened ? "Opened" : "View once") : "") ||
            last?.content.text ||
            (last?.content.file?.sticker
              ? "Sticker"
              : last?.content.file?.name),
        };
      }),
    );
    if (
      this.direct.state &&
      !friends.some(
        (p) => p.id === this.direct.state?.peer.id && p.status === "chat",
      )
    )
      this.direct.cancel(false);
    const current = friends.find((p) => p.id === id && p.status === "chat");
    if (this.openPair && !id && friends[0]?.status === "chat") {
      this.openPair = false;
      this.patch({ friends });
      this.select(friends[0].id);
      return;
    }
    const history = current
      ? await Promise.all(inbox.messages.map((n) => this.unpack(current, n)))
      : [];
    if (!this.active || id !== this.state.id) return;
    const retained = new Set([
      ...history.map((m) => m.id),
      ...friends.map((p) => p.last?.id),
    ]);
    for (const key of this.clear.keys())
      if (!retained.has(key)) this.clear.delete(key);
    const total = friends.reduce((n, f) => n + f.unread, 0);
    if (
      "setAppBadge" in navigator &&
      total !== this.state.friends.reduce((n, f) => n + f.unread, 0)
    )
      void (
        total ? navigator.setAppBadge(total) : navigator.clearAppBadge()
      ).catch(() => {});
    if (
      !this.state.loading &&
      document.hidden &&
      !pushEnabled(this.me.id) &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      for (const f of friends)
        if (
          f.unread &&
          f.last?.id !==
            this.state.friends.find((old) => old.id === f.id)?.last?.id &&
          !localStorage.getItem("muted:" + this.me.id + ":" + f.id)
        ) {
          const show =
            !this.locked &&
            localStorage.getItem("preview:" + this.me.id) &&
            !localStorage.getItem("cecilia:" + this.me.id + ":pin");
          void showAlert(
            show
              ? f.name + " · " + (f.preview ?? "Message")
              : "New private message",
            f.id,
          );
        }
    }
    this.patch({
      friends,
      history,
      announcement: inbox.announcement,
      stories: inbox.stories,
      now,
      loading: false,
      offline: false,
      id: current?.id ?? null,
      more: history.length === limit && limit < 500,
    });
    if (
      this.calls.current &&
      !friends.some(
        (p) => p.id === this.calls.current?.peer.id && p.status === "chat",
      )
    )
      this.calls.end("Contact unavailable.", false);
    if (
      !this.locked &&
      current?.unread &&
      history.length &&
      document.visibilityState === "visible"
    ) {
      await rpc("seen", { peer: id, through: history.at(-1)!.created });
    }
    const pending = new Set(inbox.signals.map((n) => n.id));
    if (this.ringingOffer && !pending.has(this.ringingOffer)) {
      this.ringingOffer = undefined;
      if (this.calls.current?.phase === "Incoming call")
        this.calls.end("", false);
    }
    for (const key of this.handled)
      if (!pending.has(key)) this.handled.delete(key);
    for (const n of inbox.signals) {
      const peer = friends.find(
        (p) => p.id === n.sender && p.status === "chat",
      );
      if (peer && !this.handled.has(n.id)) {
        this.handled.add(n.id);
        try {
          const { key } = await this.cipher(peer);
          const s = await openNote<Signal>(key, n);
          if (this.active) {
            if (s.type.startsWith("direct-")) {
              if (!this.locked) await this.direct.signal(peer, s);
            } else
              await this.calls.signal(peer, s, now - Date.parse(n.created));
            // Keep the encrypted offer available while ringing. A sleeping
            // tab must not consume it before a phone opens the push alert.
            if (
              !local &&
              s.type === "offer" &&
              this.calls.current?.id === s.call &&
              this.calls.current.phase === "Incoming call"
            )
              this.ringingOffer = n.id;
          }
        } catch {
          this.notify("Could not verify call request.");
        }
      }
      if (n.id !== this.ringingOffer) await rpc("ack", { id: n.id });
    }
  }
}
