"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Sun,
  Moon,
  AtSign,
  UserRound,
} from "lucide-react";
import { disablePush } from "@/lib/chat/notifications";
import { Logo } from "@/components/Logo";
import { Messenger } from "@/components/Messenger";
import {
  auth,
  accounts,
  otpPattern,
  requestCode,
  verifyCode,
  type Purpose,
  createProfile,
  freshIdentity,
  deleteAccount,
  loadAccount,
  logout,
  restore,
  watchSession,
  local,
  paired,
} from "@/lib/chat/api";
import { errorText, type Account, type Identity } from "@/lib/chat/types";

type Step =
  | "start"
  | "signup"
  | "login"
  | "otp"
  | "forgot"
  | "verify"
  | "profile"
  | "recover"
  | "fresh"
  | "setup"
  | "delete";
const resendSeconds = accounts ? 45 : 60;

export default function Home() {
  const [step, setStep] = useState<Step>("start");
  const [account, setAccount] = useState<Account | null>(null);
  const [me, setMe] = useState<Identity | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const [light, setLight] = useState(false);
  const [email, setEmail] = useState("");
  const [created, setCreated] = useState(false);

  const [purpose, setPurpose] = useState<Purpose>("login");
  const [delivery, setDelivery] = useState<"terminal" | "email">("email");
  const [sent, setSent] = useState(0);
  const [reference, setReference] = useState("");
  const [wait, setWait] = useState(0);
  const [emailProof, setEmailProof] = useState("");
  useEffect(() => {
    if (!["verify", "recover", "fresh"].includes(step) || !sent) return;
    const timer = setInterval(() => {
      const left = Math.max(
        0,
        resendSeconds - Math.floor((Date.now() - sent) / 1000),
      );
      setWait(left);
      if (!left) clearInterval(timer);
    }, 500);
    return () => clearInterval(timer);
  }, [sent, step]);
  const codeOptions = accounts || !local;
  function reset() {
    setEmailProof("");
    setMe(null);
    setCreated(false);
    setAccount(null);
    setStep("login");
    setError("");
    setVisible(false);
  }
  async function enter(user: Account, code?: string) {
    setAccount(user);
    try {
      const profile = await loadAccount(user, code);
      if (!profile && paired) {
        const name = user.email.split("@")[0];
        setMe(await createProfile(user, name, name.toLowerCase()));
      } else if (!profile) setStep("profile");
      else if (!("secret" in profile)) setStep("recover");
      else setMe(profile);
    } catch (e) {
      setStep(code ? "recover" : "setup");
      setError(errorText(e));
    }
  }
  useEffect(() => {
    let active = true;
    const mode = localStorage.getItem("mayfly-light") === "yes";
    document.documentElement.classList.toggle("light", mode);
    restore()
      .then(async (user) => {
        if (!active) return;
        setLight(mode);
        if (user) await enter(user);
        else {
          const params = new URLSearchParams(location.search);
          const callback =
            params.has("code") ||
            params.has("error") ||
            location.hash.includes("error=");
          setStep(callback || params.get("admin") === "1" ? "login" : "signup");
          if (callback) {
            setError(
              "Log in to continue, or return to Create account to request a signup code.",
            );
            history.replaceState(null, "", "/");
          }
        }
      })
      .catch((e) => {
        if (active) {
          setStep("login");
          setError(errorText(e));
        }
      });
    const unsubscribe = watchSession(reset);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);
  function theme() {
    localStorage.setItem("mayfly-light", light ? "no" : "yes");
    document.documentElement.classList.toggle("light", !light);
    setLight(!light);
  }
  function change(next: Step) {
    setError("");
    setVisible(false);
    setStep(next);
  }
  function showVerification(
    mode: Purpose,
    request: { method: "terminal" | "email"; ref?: string },
  ) {
    setDelivery(request.method);
    setReference(request.ref ?? "");
    setWait(resendSeconds);
    setPurpose(mode);
    setSent(Date.now());
    change("verify");
  }
  async function exit() {
    try {
      await disablePush(true).catch(() => {});
      await logout();
    } catch {
      setError("Could not reach the server.");
    } finally {
      reset();
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fields = new FormData(e.currentTarget);
    const field = (k: string) => String(fields.get(k) ?? "");
    setBusy(true);
    setError("");
    try {
      if (
        step === "otp" ||
        step === "forgot" ||
        (accounts && step === "signup") ||
        (step === "verify" &&
          (e.nativeEvent as SubmitEvent).submitter?.getAttribute("name") ===
            "resend")
      ) {
        const mode =
          step === "verify"
            ? purpose
            : step === "forgot"
              ? "reset"
              : step === "signup"
                ? "signup"
                : "login";
        showVerification(mode, await requestCode(email.trim(), mode));
      } else if (step === "verify") {
        const user = await verifyCode(
          email.trim(),
          purpose,
          field("otp").trim(),
          field("password"),
        );
        setEmailProof(purpose === "login" ? user.id : "");
        await enter(user);
      } else if (step === "signup" || step === "login") {
        const result = await auth(
          email.trim(),
          field("password"),
          step === "signup",
        );
        if (result) await enter(result);
        else showVerification("signup", { method: "email" });
      } else if (account && step === "fresh") {
        if (!fields.has("confirm"))
          throw Error("Confirm that you want to start fresh.");
        const person = await freshIdentity(
          account,
          emailProof === account.id ? undefined : field("otp").trim(),
        );
        setCreated(true);
        setMe(person);
      } else if (account && step === "delete") {
        await deleteAccount(account, field("password"));
        reset();
      } else if (account && step === "profile") {
        if (!field("name").trim()) throw Error("Enter a display name.");
        const person = await createProfile(
          account,
          field("name").trim(),
          field("handle").trim().toLowerCase(),
        );
        setCreated(true);
        setMe(person);
      } else if (account) await enter(account, field("code"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const toggle = (
    <button
      type="button"
      className="icon"
      onClick={theme}
      title={light ? "Dark theme" : "Light theme"}
    >
      {light ? <Moon /> : <Sun />}
    </button>
  );
  if (me)
    return (
      <Messenger
        key={me.id}
        me={me}
        created={created}
        toggle={toggle}
        exit={exit}
        reset={reset}
      />
    );
  const signup = step === "signup";
  if (paired)
    return (
      <main className="workspace">
        <section className="empty">
          <Logo className="size-14" />
          <h2>
            {step === "start"
              ? "Connecting your devices…"
              : "Couldn’t join the test"}
          </h2>
          {step !== "start" && (
            <>
              <p role="alert">
                {error ||
                  "Restart the phone test on your laptop and scan the new QR code."}
              </p>
              <button className="primary" onClick={() => location.reload()}>
                Try again
              </button>
            </>
          )}
        </section>
      </main>
    );
  const titles = {
    start: "Opening Cecilia…",
    signup: codeOptions ? "Send signup code" : "Create account",
    otp: "Send login code",
    forgot: "Send reset code",
    verify:
      purpose === "login"
        ? "Verify and log in"
        : purpose === "reset"
          ? "Reset password"
          : accounts
            ? "Create account"
            : "Verify and create account",
    login: "Log in",
    profile: "Choose your name",
    recover: "Unlock your chats",
    fresh: "Verify code and start fresh",
    setup: "Retry setup",
    delete: "Permanently delete my account",
  };
  return (
    <main className="welcome">
      <div className="gate">
        <header>
          <span className="wordmark">
            <Logo className="size-9" />
            Cecilia
          </span>
          <div className="row">
            {local && (
              <span className="testLabel">
                {accounts ? "Device test" : "Local test"}
              </span>
            )}
            {toggle}
          </div>
        </header>
        <h1>
          {signup
            ? "Create account"
            : step === "login"
              ? "Welcome back"
              : step === "recover" || step === "fresh"
                ? "Chat recovery"
                : "Cecilia"}
          <span>.</span>
        </h1>
        <p className="sub">Private chats, voice notes and video calls.</p>
        {step === "start" ? (
          <p role="status">Opening Cecilia…</p>
        ) : (
          <form key={step + sent} onSubmit={submit} className="stack">
            {step === "otp" && <h2>Log in with a code</h2>}
            {step === "forgot" && (
              <>
                <h2>Forgot password?</h2>
                <small>
                  Reset your password using a one-time code. Keep your chat
                  recovery code safe.
                </small>
              </>
            )}
            {step === "verify" && (
              <>
                <h2>
                  {delivery === "terminal"
                    ? "Check laptop PowerShell"
                    : purpose === "signup" || accounts
                      ? "Verify your email"
                      : "Check your inbox"}
                </h2>
                <small role="status">
                  <strong>{email}</strong>
                  <br />
                  {delivery === "terminal"
                    ? "Find the six-digit test code in the laptop terminal. No email is sent."
                    : purpose === "signup"
                      ? "Enter every digit of the latest code from your email. Check Spam if it’s missing. Already registered? Log in instead."
                      : "Only registered addresses receive codes."}
                  {reference && (
                    <>
                      <br />
                      Search Inbox and Spam for <strong>{reference}</strong>.
                      Use this reference to check the result in laptop
                      PowerShell. Enter the six-digit code from the email within
                      five minutes.
                    </>
                  )}
                </small>
                <label>
                  Verification code
                  <span className="field">
                    <KeyRound />
                    <input
                      name="otp"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      pattern={otpPattern}
                      placeholder={
                        accounts ? "6-digit code" : "Enter the full code"
                      }
                      required
                    />
                  </span>
                </label>
              </>
            )}
            {(step === "login" ||
              signup ||
              step === "otp" ||
              step === "forgot") && (
              <>
                <label>
                  Email address
                  <span className="field">
                    <Mail />
                    <input
                      type="email"
                      name="email"
                      autoComplete="email"
                      placeholder={
                        local && !accounts
                          ? "alex@example.test"
                          : "you@example.com"
                      }
                      maxLength={254}
                      required
                      readOnly={busy}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </span>
                </label>
              </>
            )}
            {(step === "login" ||
              (signup && !accounts) ||
              (step === "verify" &&
                (purpose === "reset" ||
                  (accounts && purpose === "signup")))) && (
              <>
                <label>
                  {step === "verify" && purpose === "reset"
                    ? "New password"
                    : "Password"}
                  <span className="field">
                    <KeyRound />
                    <input
                      name="password"
                      type={visible ? "text" : "password"}
                      placeholder={
                        step !== "login"
                          ? "At least 8 characters"
                          : "Your password"
                      }
                      autoComplete={
                        step !== "login" ? "new-password" : "current-password"
                      }
                      minLength={step !== "login" ? 8 : 1}
                      maxLength={256}
                      required
                    />
                    <button
                      type="button"
                      className="icon"
                      title={visible ? "Hide password" : "Show password"}
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff /> : <Eye />}
                    </button>
                  </span>
                </label>
              </>
            )}
            {step === "profile" && (
              <>
                <label>
                  Display name
                  <span className="field">
                    <UserRound />
                    <input
                      name="name"
                      maxLength={48}
                      placeholder="Alex"
                      required
                    />
                  </span>
                </label>
                <label>
                  Username
                  <span className="field">
                    <AtSign />
                    <input
                      name="handle"
                      placeholder="alex_7"
                      required
                      minLength={3}
                      maxLength={24}
                      autoCapitalize="none"
                      pattern="[a-zA-Z0-9_]{3,24}"
                      title="3–24 letters, digits or underscores"
                    />
                  </span>
                </label>
                <small>
                  Friends can find you by your exact username. Your email stays
                  private.
                </small>
              </>
            )}
            {step === "recover" && (
              <>
                <h2>You’re signed in</h2>
                <p>
                  On your original device, open your Cecilia profile and copy
                  the recovery code.
                </p>
                <label>
                  Recovery code
                  <span className="field">
                    <KeyRound />
                    <input
                      name="code"
                      autoComplete="off"
                      required
                      type="password"
                    />
                  </span>
                </label>
                {!local && account && emailProof === account.id && (
                  <button
                    type="button"
                    className="option"
                    onClick={() => change("fresh")}
                  >
                    <Mail />
                    Forgot recovery code? Use verified email
                  </button>
                )}
                {!local && account && emailProof !== account.id && (
                  <button
                    type="button"
                    className="option"
                    disabled={busy || wait > 0}
                    onClick={async () => {
                      if (!account) return;
                      setBusy(true);
                      try {
                        await requestCode(account.email, "login");
                        setSent(Date.now());
                        setWait(resendSeconds);
                        change("fresh");
                      } catch (e) {
                        setError(errorText(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Mail />
                    Forgot recovery code? Email me a code
                    {wait > 0 ? " (" + wait + "s)" : ""}
                  </button>
                )}
                <button
                  className="textButton"
                  type="button"
                  onClick={() => change("delete")}
                >
                  Delete account
                </button>
              </>
            )}
            {step === "fresh" && (
              <>
                <h2>Start fresh with email verification</h2>
                <p>
                  {emailProof === account?.id
                    ? "You verified your email."
                    : "Enter the new code sent to " + account?.email + "."}{" "}
                  Your profile and contacts stay. Your other devices will need
                  to sign in again.
                </p>
                <p>
                  Only your existing recovery code unlocks earlier messages. If
                  you still have a signed-in device, use My account → Recovery
                  code instead.
                </p>
                {emailProof !== account?.id && (
                  <label>
                    Email verification code
                    <span className="field">
                      <KeyRound />
                      <input
                        name="otp"
                        required
                        autoComplete="one-time-code"
                        inputMode="numeric"
                        pattern={otpPattern}
                      />
                    </span>
                  </label>
                )}
                <label className="check">
                  <input type="checkbox" required name="confirm" />I understand
                  that a new chat key cannot read my earlier messages. I’ll save
                  my new recovery code.
                </label>
                <button
                  type="button"
                  className="textButton"
                  onClick={() => {
                    setEmailProof("");
                    change("recover");
                  }}
                >
                  Back to recovery
                </button>
              </>
            )}
            {step === "delete" && (
              <>
                <h2>Delete your account?</h2>
                <p>
                  This permanently removes {account?.email} from Cecilia and
                  erases all its chats and files for both people.
                </p>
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
                <button
                  type="button"
                  className="textButton"
                  onClick={() => change("recover")}
                >
                  Back to recovery
                </button>
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button
              className={step === "delete" ? "primary destructive" : "primary"}
              disabled={busy}
            >
              {busy ? "One moment…" : titles[step]}
              <ArrowRight size={19} />
            </button>
            {step === "login" && codeOptions && (
              <div className="authLinks">
                <button
                  type="button"
                  className="textButton"
                  disabled={busy}
                  onClick={() => change("otp")}
                >
                  Log in with a code
                </button>
                <button
                  type="button"
                  className="textButton"
                  disabled={busy}
                  onClick={() => change("forgot")}
                >
                  Forgot password?
                </button>
              </div>
            )}
            {step === "verify" && (
              <button
                name="resend"
                className="textButton"
                disabled={busy || wait > 0}
                formNoValidate
              >
                {wait ? "Resend code in " + wait + "s" : "Resend code"}
              </button>
            )}
            {step === "verify" && purpose === "signup" && (
              <button
                type="button"
                disabled={busy}
                className="textButton"
                onClick={() => change("login")}
              >
                Log in instead
              </button>
            )}
            {step === "verify" || step === "otp" || step === "forgot" ? (
              <button
                className="textButton"
                type="button"
                disabled={busy}
                onClick={() =>
                  change(
                    step === "verify" && purpose === "signup"
                      ? "signup"
                      : "login",
                  )
                }
              >
                Back
              </button>
            ) : signup || step === "login" ? (
              <p className="flip">
                {signup ? "Already have an account?" : "New to Cecilia?"}{" "}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => change(signup ? "login" : "signup")}
                >
                  {signup ? "Log in" : "Create account"}
                </button>
              </p>
            ) : (
              <button
                type="button"
                disabled={busy}
                className="textButton"
                onClick={exit}
              >
                Log out
              </button>
            )}
          </form>
        )}
      </div>
    </main>
  );
}
