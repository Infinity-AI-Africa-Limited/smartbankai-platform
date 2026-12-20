import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  Mic,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import {
  formatMoney,
  type InsightCard,
  type IntentResult,
} from "@shared/banking";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../server/routers";
import { useBrowserOnline } from "@/hooks/useBrowserOnline";
import { customerReadErrorMessage } from "@shared/customer-availability";

export type Bootstrap = inferRouterOutputs<AppRouter>["banking"]["bootstrap"];
export function ErrorNotice({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <div className="sb-error" role="alert">
      <p>{message}</p>
      {retry && (
        <button onClick={retry}>
          Refresh status <ArrowRight size={14} />
        </button>
      )}
    </div>
  );
}
export function Insight({ card }: { card: InsightCard }) {
  return (
    <article className="sb-insight sb-panel">
      <div className="sb-card-kicker">
        <Sparkles size={14} /> EXPLANATION · NO ACTION TAKEN
      </div>
      <h2>{card.title}</h2>
      <p>{card.summary}</p>
      <dl className="sb-evidence-list">
        {card.evidence.map(e => (
          <div key={e.label}>
            <dt>{e.label}</dt>
            <dd>{e.value}</dd>
          </div>
        ))}
      </dl>
      <div className="sb-next">
        <ShieldCheck size={17} />
        <p>{card.nextAction}</p>
      </div>
      <small>
        {card.source}
        <br />
        {card.limitations}
      </small>
    </article>
  );
}

type Speech = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: {
        results: ArrayLike<
          ArrayLike<{ transcript: string }> & { isFinal: boolean }
        >;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Speech;
  webkitSpeechRecognition?: new () => Speech;
};
function VoiceDraft({
  draft,
  setDraft,
  disabled,
}: {
  draft: string;
  setDraft: (text: string) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const recognition = useRef<Speech | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const before = useRef("");
  const constructor =
    typeof window === "undefined"
      ? undefined
      : ((window as SpeechWindow).SpeechRecognition ??
        (window as SpeechWindow).webkitSpeechRecognition);
  const stop = () => {
    recognition.current?.stop();
    if (timer.current) clearTimeout(timer.current);
    setRecording(false);
  };
  const cancelCapture = () => {
    const speech = recognition.current;
    recognition.current = null;
    if (speech) {
      speech.onresult = null;
      speech.onerror = null;
      speech.onend = null;
      speech.abort();
    }
    if (timer.current) clearTimeout(timer.current);
    setRecording(false);
  };
  useEffect(
    () => () => {
      const speech = recognition.current;
      recognition.current = null;
      if (speech) {
        speech.onresult = null;
        speech.onerror = null;
        speech.onend = null;
        speech.abort();
      }
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  const start = () => {
    if (!constructor || recording || recognition.current) return;
    setError("");
    const speech = new constructor();
    recognition.current = speech;
    speech.lang = "en-NG";
    speech.continuous = false;
    speech.interimResults = true;
    speech.onresult = event => {
      if (recognition.current !== speech) return;
      let text = "";
      for (let i = 0; i < event.results.length; i++)
        text += event.results[i][0].transcript;
      setDraft(text.slice(0, 500));
    };
    speech.onerror = event => {
      if (recognition.current !== speech) return;
      recognition.current = null;
      if (timer.current) clearTimeout(timer.current);
      setRecording(false);
      setError(
        event.error === "not-allowed"
          ? "Microphone permission was not granted. You can type instead."
          : "Speech could not be captured. Please try typing."
      );
    };
    speech.onend = () => {
      if (recognition.current !== speech) return;
      recognition.current = null;
      if (timer.current) clearTimeout(timer.current);
      setRecording(false);
    };
    try {
      speech.start();
      setRecording(true);
      timer.current = setTimeout(stop, 15_000);
    } catch {
      cancelCapture();
      setError("Voice capture is unavailable. Please type your request.");
    }
  };
  return (
    <>
      <button
        type="button"
        className="sb-icon-button sb-mic"
        aria-label="Voice input options"
        disabled={disabled}
        onClick={() => {
          before.current = draft;
          setError("");
          setOpen(true);
        }}
      >
        <Mic size={19} />
      </button>
      <Dialog
        open={open}
        onOpenChange={value => {
          if (!value) {
            cancelCapture();
            setDraft(before.current);
          }
          setOpen(value);
        }}
      >
        <DialogContent className="sb-voice-dialog">
          <DialogTitle>Speak, then check your words</DialogTitle>
          <DialogDescription>
            {constructor
              ? "Your browser's speech provider may process your audio. Do not say a PIN, OTP or account number. Voice is optional; no recording starts until you hold the button."
              : "Voice capture is not supported in this browser. Typed requests have exactly the same capabilities."}
          </DialogDescription>
          {constructor && (
            <>
              <button
                type="button"
                className={`sb-button ${recording ? "sb-recording" : ""}`}
                onPointerDown={e => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  start();
                }}
                onPointerUp={stop}
                onPointerCancel={stop}
                onLostPointerCapture={stop}
                onBlur={stop}
                onKeyDown={e => {
                  if ([" ", "Enter"].includes(e.key) && !e.repeat) {
                    e.preventDefault();
                    start();
                  }
                }}
                onKeyUp={e => {
                  if ([" ", "Enter"].includes(e.key)) {
                    e.preventDefault();
                    stop();
                  }
                }}
              >
                {recording ? "Listening — release to stop" : "Hold to speak"}
                <Mic size={18} />
              </button>
              <p className="sb-voice-transcript" aria-live="polite">
                {draft || "Your editable transcript will appear here."}
              </p>
              <small>
                Recording stops after 15 seconds. Nothing is submitted
                automatically.
              </small>
              {error && <ErrorNotice message={error} />}
              <div className="sb-actions">
                <button
                  className="sb-button secondary"
                  onClick={() => {
                    cancelCapture();
                    setDraft(before.current);
                    setOpen(false);
                  }}
                >
                  Discard
                </button>
                <button
                  className="sb-button"
                  onClick={() => {
                    cancelCapture();
                    setOpen(false);
                  }}
                >
                  Use text draft <Check size={16} />
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
export function AskComposer({
  onResult,
  initial = "",
  disabled = false,
  onPendingChange,
}: {
  onResult: (result: IntentResult, original: string) => void;
  initial?: string;
  disabled?: boolean;
  onPendingChange?: (pending: boolean) => void;
}) {
  const online = useBrowserOnline();
  const [draft, setDraft] = useState(initial.slice(0, 500));
  const textarea = useRef<HTMLTextAreaElement>(null);
  const captionId = useId();
  const intent = trpc.banking.intent.useMutation({
    networkMode: "always",
    retry: false,
  });
  useEffect(() => {
    onPendingChange?.(intent.isPending);
  }, [intent.isPending, onPendingChange]);
  useEffect(() => () => onPendingChange?.(false), [onPendingChange]);
  const submit = (text: string) => {
    if (!text.trim() || disabled || !online || intent.isPending) return;
    intent.mutate(
      { message: text.trim() },
      {
        onSuccess: result => {
          onResult(result, text);
          setDraft("");
        },
      }
    );
  };
  return (
    <div className="sb-composer-block">
      <form
        className="sb-composer"
        onSubmit={e => {
          e.preventDefault();
          submit(draft);
        }}
      >
        <Sparkles size={22} className="sb-mint" />
        <textarea
          ref={textarea}
          aria-label="Ask SmartBank"
          aria-describedby={captionId}
          placeholder="What would you like to do with your money?"
          value={draft}
          maxLength={500}
          rows={2}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              submit(draft);
            }
          }}
          disabled={disabled || intent.isPending}
        />
        <VoiceDraft
          draft={draft}
          setDraft={setDraft}
          disabled={disabled || intent.isPending}
        />
        <button
          className="sb-submit"
          aria-label={
            intent.isPending ? "Preparing your response" : "Ask SmartBank"
          }
          disabled={!online || disabled || intent.isPending || !draft.trim()}
        >
          {intent.isPending ? (
            <span className="sb-spinner" />
          ) : (
            <ArrowUp size={21} />
          )}
        </button>
      </form>
      <div className="sb-composer-caption" id={captionId}>
        <ShieldCheck size={12} /> A conversation can prepare a task. It cannot
        approve or send money.
      </div>
      <p className="sb-composer-progress" role="status" aria-live="polite">
        {intent.isPending
          ? "Preparing your response. No payment is being sent."
          : "Type or speak. Check the draft, then ask."}
      </p>
      {!online && (
        <p className="sb-offline-inline" role="status">
          You can type a draft while offline. Reconnect before asking SmartBank.
          Nothing is submitted automatically.
        </p>
      )}
      {intent.error && (
        <ErrorNotice
          message={customerReadErrorMessage(
            "assistant",
            online,
            intent.error.data?.code
          )}
        />
      )}
      <div className="sb-suggestions">
        {[
          "Send ₦25,000 to Ada",
          "Explain my spending",
          "Bills due this week",
        ].map(text => (
          <button
            key={text}
            type="button"
            disabled={disabled || intent.isPending}
            onClick={() => {
              setDraft(text);
              textarea.current?.focus();
            }}
          >
            {text}
            <ChevronRight size={13} />
          </button>
        ))}
      </div>
    </div>
  );
}
export function TransferForm({
  data,
  result,
  onPrepared,
  disabled = false,
  onPendingChange,
}: {
  data: Bootstrap;
  result?: IntentResult["transfer"];
  onPrepared: (id: string) => void;
  disabled?: boolean;
  onPendingChange?: (pending: boolean) => void;
}) {
  const online = useBrowserOnline();
  const [amount, setAmount] = useState(result?.amount ?? "");
  const [beneficiary, setBeneficiary] = useState(
    result?.candidates.length === 1 ? result.candidates[0].id : ""
  );
  const [source, setSource] = useState(data.accounts[0]?.id ?? "");
  const [narration, setNarration] = useState(result?.narration ?? "");
  const [timingConfirmed, setTimingConfirmed] = useState(
    !result?.unsupportedTiming
  );
  const keys = useRef(new Map<string, string>());
  const prepare = trpc.banking.prepare.useMutation({
    networkMode: "always",
    retry: false,
  });
  useEffect(() => {
    onPendingChange?.(prepare.isPending);
  }, [prepare.isPending, onPendingChange]);
  useEffect(() => () => onPendingChange?.(false), [onPendingChange]);
  const [validation, setValidation] = useState("");
  const candidates = result?.candidates.length
    ? result.candidates
    : data.beneficiaries;
  return (
    <form
      className="sb-panel sb-transfer-form"
      onSubmit={e => {
        e.preventDefault();
        if (!online || disabled || prepare.isPending || data.mode !== "sandbox")
          return;
        if (
          !beneficiary ||
          !/^\d+(\.\d{1,2})?$/.test(amount) ||
          Number(amount) <= 0 ||
          !timingConfirmed
        ) {
          setValidation(
            "Choose a beneficiary, enter a valid amount, and confirm immediate timing."
          );
          return;
        }
        setValidation("");
        const details = {
          sourceAccountId: source,
          beneficiaryId: beneficiary,
          amount,
          narration,
        };
        const fingerprint = JSON.stringify(details);
        if (!keys.current.has(fingerprint))
          keys.current.set(fingerprint, crypto.randomUUID());
        prepare.mutate(
          {
            ...details,
            idempotencyKey: keys.current.get(fingerprint)!,
          },
          {
            // Observer callback does not navigate after this task is unmounted.
            onSuccess: state => onPrepared(state.id),
          }
        );
      }}
    >
      <div className="sb-card-kicker">01 / PREPARE</div>
      <h2>{result ? "Let's get the details right" : "Prepare a transfer"}</h2>
      <p>
        Choose who, how much and from where. You will review everything before
        authorisation.
      </p>
      <ol className="sb-transfer-progress" aria-label="Transfer progress">
        <li aria-current="step">
          <span>1</span> Prepare
        </li>
        <li>
          <span>2</span> Review & authorise
        </li>
        <li>
          <span>3</span> Check result
        </li>
      </ol>
      {result && result.candidates.length !== 1 && (
        <p className="sb-recipient-clarification" role="status">
          {result.candidates.length > 1
            ? "More than one saved recipient matches. Choose the right person using their full name, bank and account ending."
            : "We could not match that name. Choose a saved recipient below; no new recipient has been verified."}
        </p>
      )}
      <fieldset
        className="sb-draft-fields"
        disabled={disabled || prepare.isPending}
      >
        <fieldset>
          <legend>Send to</legend>
          <div className="sb-beneficiaries">
            {candidates.map(b => (
              <label
                key={b.id}
                className={beneficiary === b.id ? "selected" : ""}
              >
                <input
                  type="radio"
                  name="beneficiary"
                  value={b.id}
                  checked={beneficiary === b.id}
                  onChange={() => setBeneficiary(b.id)}
                />
                <span className="sb-beneficiary-avatar">{b.initials}</span>
                <span>
                  <strong>{b.name}</strong>
                  <small>
                    {b.bank} · {b.maskedAccount}
                  </small>
                </span>
                {beneficiary === b.id && <Check size={17} />}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="sb-field">
          Amount in Naira
          <div className="sb-amount-field">
            <span>₦</span>
            <input
              aria-label="Amount in Naira"
              placeholder="0.00"
              inputMode="decimal"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              required
              maxLength={13}
            />
            <span>NGN</span>
          </div>
        </label>
        <label className="sb-field">
          From account
          <select value={source} onChange={e => setSource(e.target.value)}>
            {data.accounts.map(a => (
              <option key={a.id} value={a.id}>
                {a.name} {a.maskedAccount} · {formatMoney(a.balanceMinor)}
              </option>
            ))}
          </select>
        </label>
        <label className="sb-field">
          What's it for? <span className="sb-muted">(optional)</span>
          <input
            value={narration}
            maxLength={120}
            onChange={e => setNarration(e.target.value)}
            placeholder="e.g. Rent"
          />
        </label>
        {result?.unsupportedTiming && (
          <label className="sb-checkbox">
            <input
              type="checkbox"
              checked={timingConfirmed}
              onChange={e => setTimingConfirmed(e.target.checked)}
            />
            I understand scheduling is unavailable. Prepare an immediate
            transfer instead.
          </label>
        )}
      </fieldset>
      <div className="sb-form-note">
        <ShieldCheck size={16} />
        <span>
          Immediate transfer · sandbox fee ₦52.50
          <br />
          Limit ₦500,000 per transfer. No real money moves.
        </span>
      </div>
      {!online && (
        <p className="sb-offline-inline" role="status">
          Your draft stays on this screen. Reconnect before creating a review;
          it will not be submitted automatically.
        </p>
      )}
      {(validation || prepare.error) && (
        <ErrorNotice
          message={
            validation ||
            (prepare.error?.data?.code === "UNAUTHORIZED"
              ? "Your session may have expired. Sign in again, then check your existing Activity before creating another review."
              : "We could not verify whether the review was created. Check your existing Activity before trying again; no payment has been sent from this form.")
          }
        />
      )}
      <button
        className="sb-button sb-full"
        disabled={
          !online || disabled || prepare.isPending || data.mode !== "sandbox"
        }
      >
        {prepare.isPending ? "Saving your review…" : "Create transfer review"}
        <ArrowRight size={17} />
      </button>
    </form>
  );
}
