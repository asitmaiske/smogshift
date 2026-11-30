import { useEffect, useRef, useState } from "react";
import type { ChatContext, ChatProposal, ChatReply, ProjectedScenario } from "./chat";
import { formatTime } from "./planner";
import { localChatReply } from "./chatDemo.mjs";
import { isPresetTwist, scriptedTwist, type PresetTwist } from "./demoTwists.mjs";

type Message = {
  id: number;
  role: "assistant" | "user";
  text: string;
  mode?: "demo" | "gemini";
};

type Preview = {
  reply: string;
  proposal: ChatProposal;
  scenario: ProjectedScenario;
  mode: "demo" | "gemini";
};

const presetTwists: PresetTwist[] = [
  "The milk shop is closed",
  "The scooter is unavailable",
  "I have no extra time after pickup",
];

type AskSmogShiftProps = {
  context: ChatContext;
  projectProposal: (proposal: ChatProposal) => ProjectedScenario;
  onApply: (proposal: ChatProposal) => boolean;
  onUndo: () => void;
  canUndo: boolean;
  isOpen: boolean;
  onClose: () => void;
  onPreview: (highlightedIds: string[], atRiskIds: string[]) => void;
  onClearPreview: () => void;
};

export default function AskSmogShift({
  context,
  projectProposal,
  onApply,
  onUndo,
  canUndo,
  isOpen,
  onClose,
  onPreview,
  onClearPreview,
}: AskSmogShiftProps) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 1,
      role: "assistant",
      text: "Namaste! Ask about a suggestion, your Impact Receipt, or tell me what changed. Your locked plans stay protected.",
      mode: "demo",
    },
  ]);
  const [customText, setCustomText] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [messageId, setMessageId] = useState(2);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) closeButtonRef.current?.focus();
  }, [isOpen]);

  async function sendMessage(message: string, preset?: PresetTwist) {
    const text = message.trim();
    if (!text || busy) return;
    setMessages((current) => [...current, { id: messageId, role: "user", text }]);
    setMessageId((current) => current + 1);
    setCustomText("");
    setBusy(true);
    setError("");
    setPreview(null);
    onClearPreview();
    try {
      let body: ChatReply;
      if (preset && isPresetTwist(preset)) {
        body = scriptedTwist(preset, context);
      } else if (text.toLocaleLowerCase().match(/milk|tomorrow|tonight|receipt|trip|exposure|minutes|impact|aqi|air quality|pollution|smog|why|suggest|walk|schedule|plan/)) {
        body = localChatReply(text, context);
      } else {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text, context }),
        });
        const result = (await response.json().catch(() => ({}))) as Partial<ChatReply> & {
          error?: string;
        };
        if (!response.ok) {
          throw new Error(result.error ?? `Ask SmogShift returned ${response.status}`);
        }
        if (
          (result.mode !== "demo" && result.mode !== "gemini") ||
          typeof result.reply !== "string"
        ) {
          throw new Error("Ask SmogShift returned an unexpected response.");
        }
        body = result as ChatReply;
      }
      setMessages((current) => [
        ...current,
        { id: messageId + 1, role: "assistant", text: body.reply!, mode: body.mode },
      ]);
      setMessageId((current) => current + 1);
      if (body.proposal) {
        onPreview(body.proposal.highlightedIds, body.proposal.atRiskIds);
        setPreview({
          reply: body.reply,
          proposal: body.proposal,
          scenario: projectProposal(body.proposal),
          mode: body.mode,
        });
      }
    } catch (requestError) {
      const explanation =
        requestError instanceof TypeError
          ? "Chat server is unavailable. The timeline is unchanged."
          : requestError instanceof Error
            ? requestError.message
            : "Could not get a reply. The timeline is unchanged.";
      setError(explanation);
    } finally {
      setBusy(false);
    }
  }

  function chooseSurprise() {
    const twist = presetTwists[Math.floor(Math.random() * presetTwists.length)];
    void sendMessage(twist, twist);
  }

  function applyPreview() {
    if (!preview) return;
    if (!onApply(preview.proposal)) return;
    setMessages((current) => [
      ...current,
      {
        id: messageId,
        role: "assistant",
        text: "Applied. The timeline and Impact Receipt now reflect this change. Use Undo to restore the previous plan.",
        mode: preview.mode,
      },
    ]);
    setMessageId((current) => current + 1);
    setPreview(null);
  }

  function undo() {
    onUndo();
    setMessages((current) => [
      ...current,
      {
        id: messageId,
        role: "assistant",
        text: "Undone — your previous timeline and receipt are restored.",
        mode: "demo",
      },
    ]);
    setMessageId((current) => current + 1);
    setPreview(null);
    onClearPreview();
  }

  return (
    <aside id="ask-panel" className="ask-panel" aria-label="Ask SmogShift chat">
      <header className="ask-header">
        <div>
          <div className="eyebrow">YOUR PLAN, IN CONTEXT</div>
          <h3>Ask SmogShift</h3>
        </div>
        <button
          ref={closeButtonRef}
          className="ask-close"
          type="button"
          onClick={onClose}
          aria-label="Close Ask SmogShift chat"
        >
          <span aria-hidden="true">×</span>
          <span className="ask-close-label">Close</span>
        </button>
      </header>

      <div className="ask-context">
        <span className="context-chip">{context.city}</span>
        {context.aqi.status === "available" ? (
          <span className="context-chip">
            AQI {context.aqi.value} · {context.aqi.readingTime}
          </span>
        ) : (
          <span className="context-chip">No local AQI available · routine planning continues</span>
        )}
        <span className="context-chip">{context.lockedCommitments.length} locked commitments</span>
        <span className="context-chip">{context.acceptedSwaps.length} accepted swaps</span>
      </div>

      <div className="ask-messages" role="log" aria-label="Chat conversation" aria-live="polite" aria-relevant="additions text" aria-busy={busy}>
        {messages.map((message) => (
          <div className={`chat-message ${message.role}`} key={message.id}>
            <p>{message.text}</p>
            {message.role === "assistant" && message.mode && (
              <span className="chat-mode">{message.mode === "demo" ? "DEMO MODE" : "GEMINI"}</span>
            )}
          </div>
        ))}
        {busy && <div className="chat-thinking">Looking at your plan…</div>}
      </div>

      {preview && (
        <div className="twist-preview">
          <div className="preview-heading">
            <strong>Before <span>→</span> After</strong>
            {preview.mode === "demo" && <span className="demo-tag">SCRIPTED · DEMO MODE</span>}
          </div>
          {preview.proposal.followUp && (
            <p className="preview-followup">{preview.proposal.followUp}</p>
          )}
          <div className="preview-changes">
            {preview.proposal.highlightedIds.map((id) => {
              const before = preview.scenario.beforeTimeline.find((activity) => activity.id === id);
              const after = preview.scenario.afterTimeline.find((activity) => activity.id === id);
              return (
                <div className="preview-change" key={id}>
                  <span>{before ? `${formatTime(before.start)} ${before.title}` : "Not scheduled"}</span>
                  <b aria-hidden="true">→</b>
                  <span>{after ? `${formatTime(after.start)} ${after.title}` : "Removed"}</span>
                </div>
              );
            })}
          </div>
          {preview.proposal.atRiskIds.length > 0 && (
            <p className="risk-note">Locked plan may be difficult: {preview.proposal.atRiskIds.join(", ")}. It has not been moved.</p>
          )}
          <div className="preview-receipt">
            <span>Projected Impact Receipt</span>
            <strong>
              {preview.scenario.afterReceipt.scooterTripsAvoided} separate scooter trip
              {preview.scenario.afterReceipt.scooterTripsAvoided === 1 ? "" : "s"} avoided
            </strong>
            <small>
              {preview.scenario.afterReceipt.minutesReduced} fewer outdoor minutes during the demo peak
            </small>
          </div>
          <div className="preview-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setPreview(null);
                onClearPreview();
              }}
            >
              Keep current plan
            </button>
            <button type="button" className="primary-button" onClick={applyPreview}>Apply</button>
          </div>
        </div>
      )}

      {error && <p className="chat-error" role="alert">{error}</p>}

      <div className="twist-actions">
        <div className="twist-title">Plot Twist</div>
        <div className="preset-list" role="group" aria-label="Plot Twist options">
          {presetTwists.map((twist) => (
            <button
              type="button"
              key={twist}
              disabled={busy}
              onClick={() => void sendMessage(twist, twist)}
            >
              {twist}
            </button>
          ))}
          <button type="button" disabled={busy} className="surprise-button" onClick={chooseSurprise}>
            ✳ Surprise me
          </button>
        </div>
      </div>

      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void sendMessage(customText);
        }}
      >
        <label className="sr-only" htmlFor="ask-message">Ask about your plan or type a custom twist</label>
        <input
          id="ask-message"
          value={customText}
          onChange={(event) => setCustomText(event.target.value)}
          placeholder="Ask a question or type a twist…"
          maxLength={500}
          disabled={busy}
        />
        <button type="submit" disabled={busy || !customText.trim()}>Send</button>
      </form>

      {canUndo && (
        <button type="button" className="undo-button" onClick={undo}>
          ↶ Undo applied twist
        </button>
      )}
    </aside>
  );
}
