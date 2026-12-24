export type Account = { id: string; email: string };
export type Person = {
  id: string;
  name: string;
  handle: string;
  pub: string;
  about: string;
  photo?: string | null;
};
export type Privacy = Partial<
  Record<
    | "email"
    | "number"
    | "hidePhoto"
    | "hideAbout"
    | "hideOnline"
    | "hideSeen"
    | "noReads",
    boolean
  >
>;
export type Profile = Person & {
  phone?: string | null;
  privacy?: Privacy;
  backup: string;
  admin: boolean;
  canActivate?: boolean;
};
export type Contact = Person & {
  status: "request" | "sent" | "chat";
  hours: number;
  proposed: number | null;
  proposal: string | null;
  proposer: string | null;
  online: boolean;
  activeAt: string | null;
  activity?: string;
  unread: number;
  typing: string | null;
  last: Note | null;
};
export type Identity = Profile &
  Account & { secret: CryptoKey; recovery: string };
export type Note = {
  deleted?: boolean;
  staged?: boolean;
  device_only?: boolean;
  sender_old_pub?: string | null;
  target_old_pub?: string | null;
  id: string;
  sender: string;
  target: string;
  body: string;
  attachment: boolean;
  kind: "chat" | "signal";
  created: string;
  expires: string;
  sender_reaction: string | null;
  target_reaction: string | null;
  edited: string | null;
  seen: string | null;
  delivered: string | null;
  opened: string | null;
  once_only: boolean;
};
export type Content = {
  text: string;
  reply?: string;
  once?: boolean;
  file?: { name: string; type: string; size: number; sticker?: boolean };
};
export type Inbox = {
  selfKey?: string;
  announcement: string;
  stories: boolean;
  now: string;
  contacts: Contact[];
  signals: Note[];
  messages: Note[];
};
export type Signal = {
  call: string;
  type:
    | "offer"
    | "answer"
    | "end"
    | "busy"
    | "relay"
    | "direct-offer"
    | "direct-answer"
    | "direct-end";
  name?: string;
  size?: number;
  video: boolean;
  sdp?: string;
};
export const maxFile = 12 * 1024 * 1024;
export const allowedMedia =
  /^(image\/(png|jpeg|webp|gif|avif)|video\/(mp4|webm|quicktime)|audio\/(webm|mp4|ogg|mpeg|wav|flac|aac))$/;
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong. Try again.";
