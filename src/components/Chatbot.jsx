import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GripVertical, Maximize2, Minimize2, Send, Sparkles, X } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { chatSuggestionsFor, resolveChatContext, routeChatQuestion } from '../services/chatbot.js';
// aiClient/aiPrompts are imported lazily inside ask() so the AI
// code stays out of the initial bundle for engine-only use.

let nextId = 1;

/**
 * Clean a typed question: strip control characters, trim, cap length.
 * @param {string} raw
 * @returns {string}
 */
function sanitize(raw) {
  return String(raw ?? '')
    .split('')
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim()
    // 1000 so a general question (e.g. writing help with a draft
    // paragraph) fits; the prompt builder caps again server-side.
    .slice(0, 1000);
}

/**
 * Clamp a panel position so the whole panel stays inside the viewport.
 * @param {number} x
 * @param {number} y
 * @param {number} w panel width
 * @param {number} h panel height
 * @returns {{ x: number; y: number }}
 */
function clampPosition(x, y, w, h) {
  return {
    x: Math.min(Math.max(0, x), Math.max(0, window.innerWidth - w)),
    y: Math.min(Math.max(0, y), Math.max(0, window.innerHeight - h))
  };
}

/**
 * Render **bold** spans in an AI reply as <strong>, everything else as
 * plain text. AI answers use markdown bold for step headings; without
 * this the asterisks show literally. Text nodes only — no HTML is
 * ever injected.
 * @param {string} text
 * @returns {import('react').ReactNode}
 */
function renderBold(text) {
  const parts = String(text ?? '').split(/\*\*([^*]+)\*\*/g);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? <strong key={i}>{part}</strong> : part
  );
}

function ChatToggle({ open, toggleRef, onToggle }) {
  return (
    <button
      type="button"
      ref={toggleRef}
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={open ? 'eliteforce-chat-panel' : undefined}
      aria-haspopup="dialog"
      aria-label={
        open ? 'Close Elite Force Assistant chatbot' : 'Open Elite Force Assistant chatbot'
      }
      className="glass-strong fixed bottom-24 right-4 z-[90] flex h-14 w-14 items-center justify-center rounded-full text-neon-orange shadow-xl hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-neon-orange md:bottom-6 md:right-6"
    >
      {open ? (
        <X className="h-6 w-6 text-paper" aria-hidden="true" />
      ) : (
        <Sparkles className="h-7 w-7" aria-hidden="true" />
      )}
    </button>
  );
}

function ChatPanel({
  close,
  listRef,
  messages,
  ask,
  input,
  setInput,
  inputRef,
  suggestions,
  pos,
  setPos,
  pending
}) {
  /** @type {import('react').RefObject<HTMLElement | null>} */
  const panelRef = useRef(null);
  /** @type {import('react').RefObject<{ dx: number; dy: number; w: number; h: number; moved: number; startX: number; startY: number } | null>} */
  const dragRef = useRef(null);
  const [maximized, setMaximized] = useState(false);

  // The dragged position lives in the parent, so it survives closing.
  // Pull it fully back into view whenever the panel (re)opens, is
  // restored from maximized, or the window shrinks under it — it must
  // never reopen or end up half off-screen.
  const clampStoredPosition = useCallback(() => {
    const el = panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // While maximized the stored position belongs to the default size,
    // so clamp against that (mirrors the panel classes below).
    const w = maximized ? Math.min(0.94 * window.innerWidth, 400) : rect.width;
    const h = maximized
      ? Math.min(
          0.8 * window.innerHeight,
          720,
          window.innerHeight - (window.innerWidth >= 768 ? 112 : 176)
        )
      : rect.height;
    setPos((prev) => {
      if (!prev) return prev;
      const clamped = clampPosition(prev.x, prev.y, w, h);
      return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
    });
  }, [maximized, setPos]);

  // Layout effect: clamp before paint on open / restore, no flash of
  // a half off-screen panel.
  useLayoutEffect(clampStoredPosition, [clampStoredPosition]);

  useEffect(() => {
    window.addEventListener('resize', clampStoredPosition);
    return () => window.removeEventListener('resize', clampStoredPosition);
  }, [clampStoredPosition]);

  // Escape closes even when focus has left the panel (e.g. after a drag
  // moved focus to the page body).
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [close]);

  const onDragStart = (e) => {
    // Header buttons (maximize, close) must stay clickable: starting a
    // drag here captures the pointer to the header, which would
    // swallow their click. Only drag from the header surface itself.
    if (e.target.closest('button')) return;
    const el = panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
      w: rect.width,
      h: rect.height,
      moved: 0,
      startX: e.clientX,
      startY: e.clientY
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onDragMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    d.moved = Math.max(d.moved, Math.abs(e.clientX - d.startX) + Math.abs(e.clientY - d.startY));
    // Clamp by the panel's own size so the whole panel (including the
    // input at the bottom) always stays on screen while dragging.
    setPos(clampPosition(e.clientX - d.dx, e.clientY - d.dy, d.w, d.h));
  };

  const lastTapRef = useRef(0);

  const onDragEnd = () => {
    const d = dragRef.current;
    dragRef.current = null;
    // Double-tap / double-click on the header (mouse or touch) toggles maximize.
    // A real drag (moved > 5px) never toggles.
    if (d && d.moved <= 5) {
      const now = Date.now();
      if (now - lastTapRef.current < 350) {
        lastTapRef.current = 0;
        setMaximized((v) => !v);
      } else {
        lastTapRef.current = now;
      }
    }
  };

  return (
    <section
      id="eliteforce-chat-panel"
      ref={panelRef}
      role="dialog"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
      aria-modal="false"
      aria-label="Elite Force Assistant chatbot"
      // Default: min(80dvh, 720px) tall, min(94vw, 400px) wide, anchored
      // bottom-right clear of the toggle (mobile toggle bottom-24 h-14,
      // so panel bottom-40; desktop toggle bottom-6 h-14, panel
      // md:bottom-24). max-h leaves a 16px top margin on short screens
      // (100dvh - bottom offset - 16px) so it never runs off the top.
      // fixed! (important): unlayered .panel-corners { position: relative }
      // in index.css otherwise overrides Tailwind's layered `fixed`
      // utility and the panel renders in-flow at the bottom-left.
      className={`glass-strong panel-corners chatbot-panel fixed! bottom-40 right-4 z-[90] flex max-h-[calc(100dvh-11rem)] flex-col md:bottom-24 md:right-6 md:max-h-[calc(100dvh-7rem)] ${maximized ? 'h-[88dvh] w-[min(94vw,800px)]' : 'h-[min(80dvh,720px)] w-[min(94vw,400px)]'}`}
      style={
        pos && !maximized ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined
      }
    >
      <header
        className="flex shrink-0 cursor-move touch-none items-center gap-2 border-b border-mist px-4 py-3 select-none"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        title="Drag to move · Double-tap / double-click to maximize"
      >
        <GripVertical className="h-5 w-5 shrink-0 text-prussian/60" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-prussian">Elite Force Assistant</h2>
          <p className="text-xs text-prussian/65">Drag to move · Double-tap to maximize</p>
        </div>
        <button
          type="button"
          onClick={() => setMaximized((v) => !v)}
          aria-label={maximized ? 'Restore chatbot to small size' : 'Maximize chatbot'}
          title={maximized ? 'Restore to small size' : 'Maximize for a bigger view'}
          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-prussian/60 hover:bg-mist/40 hover:text-prussian focus:outline-none focus:ring-2 focus:ring-neon-orange"
        >
          {maximized ? (
            <Minimize2 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={close}
          aria-label="Close Elite Force Assistant chatbot"
          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-prussian/60 hover:bg-mist/40 hover:text-prussian focus:outline-none focus:ring-2 focus:ring-neon-orange"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <div
        ref={listRef}
        aria-live="polite"
        aria-label="Chat messages"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={
              m.role === 'user'
                ? 'ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-teal-blue px-3 py-2 text-sm whitespace-pre-wrap text-prussian'
                : 'mr-auto w-fit max-w-[85%] rounded-2xl rounded-bl-sm bg-paper px-3 py-2 text-sm whitespace-pre-wrap text-prussian'
            }
          >
            {/* Only AI replies are labelled; engine replies are
                verified data from the student's own records. */}
            {m.ai && (
              <div className="mb-1 text-[11px] font-semibold tracking-wide text-prussian/60 uppercase">
                AI-generated
              </div>
            )}
            {m.ai ? renderBold(m.text) : m.text}
          </div>
        ))}
        {pending && (
          <div
            role="status"
            className="mr-auto w-fit max-w-[85%] rounded-2xl rounded-bl-sm bg-paper px-3 py-2 text-sm text-prussian/70 italic"
          >
            Thinking…
          </div>
        )}
      </div>

      {/* Chips capped at two rows (scroll for the rest) so wrapped
          chips never eat the conversation area on narrow screens. */}
      <div className="flex max-h-[6.75rem] shrink-0 flex-wrap gap-1.5 overflow-y-auto px-4 pb-2">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            disabled={pending}
            onClick={() => ask(s)}
            className="min-h-[44px] rounded-full border border-teal-blue-deep bg-teal-blue/10 px-2.5 py-1 text-xs text-prussian hover:bg-teal-blue/20 focus:outline-none focus:ring-2 focus:ring-teal-blue-deep disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        className="flex shrink-0 items-center gap-2 border-t border-mist px-3 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <label htmlFor="eliteforce-chat-input" className="sr-only">
          Ask Elite Force Assistant
        </label>
        <input
          id="eliteforce-chat-input"
          ref={inputRef}
          value={input}
          disabled={pending}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask anything…"
          className="min-h-[44px] flex-1 rounded-xl border border-prussian/50 bg-white px-3 text-sm text-prussian placeholder:text-prussian/65 focus:outline-none focus:ring-2 focus:ring-neon-orange disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={pending}
          aria-label="Send message"
          className="btn btn-cyan flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-neon-orange disabled:opacity-50"
        >
          <Send className="h-5 w-5" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}

/**
 * Floating Elite Force Assistant chatbot — hybrid: student-data
 * questions are answered by the deterministic engine analysis via
 * services/chatbot.js (exact numbers, role privacy, unlabelled);
 * clearly-general questions go to the real AI via
 * services/aiClient.js with a zero-student-data prompt and an
 * "AI-generated" label. Unlike the subject-only AI Solver, the
 * chatbot answers any question.
 */
export default function Chatbot() {
  const app = useApp();
  // The signed-in profile, read defensively: unit tests render the
  // chatbot without an AuthProvider, so useAuth() throws there. No
  // provider means no signed-in profile — the chatbot then answers
  // about the whole class, exactly as before.
  /** @type {import('../services/auth.js').Profile | null} */
  let profile = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    profile = useAuth().profile;
  } catch {
    profile = null;
  }
  const role = profile?.role ?? null;
  const suggestions = chatSuggestionsFor(role);
  const greeting =
    role === 'student'
      ? 'Hello! Ask about your weak subjects, your test scores, what to practise, or your teacher\u2019s feedback — or ask any general question, like "explain photosynthesis".'
      : role === 'parent'
        ? "Hello! Ask about your child's weak subjects, test scores, teacher feedback, or what to practise — or ask any general question."
        : 'Hello! Ask about a student, subject, topic, fix plan, or simulation — or ask any general question.';
  const [open, setOpen] = useState(false);
  // Dragged panel position, kept here so closing/reopening the panel
  // restores it (ChatPanel clamps it back into view on open).
  const [panelPos, setPanelPos] = useState(/** @type {{ x: number; y: number } | null} */ (null));
  const [input, setInput] = useState('');
  // True only while awaiting an AI reply: shows the typing
  // indicator and disables the input (engine replies are instant).
  const [pending, setPending] = useState(false);
  const [messages, setMessages] = useState([{ id: 0, role: 'assistant', text: greeting }]);
  // What this conversation already talked about, so a follow-up like
  // "what about his Algebra mistakes?" still means the same student.
  /** @type {import('react').RefObject<import('../services/chatbot.js').ChatContext>} */
  const contextRef = useRef({ studentId: null, subject: null, topic: null });
  /** @type {import('react').RefObject<HTMLDivElement | null>} */
  const listRef = useRef(null);
  /** @type {import('react').RefObject<HTMLInputElement | null>} */
  const inputRef = useRef(null);
  /** @type {import('react').RefObject<HTMLButtonElement | null>} */
  const toggleRef = useRef(null);

  const close = () => {
    setOpen(false);
    if (toggleRef.current) toggleRef.current.focus();
  };

  useEffect(() => {
    // Focus on open, and again when an AI reply lands (the input was
    // disabled while waiting, which drops focus).
    if (open && !pending && inputRef.current) inputRef.current.focus();
  }, [open, pending]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open, pending]);

  /**
   * Hybrid routing (see routeChatQuestion): student-data questions
   * are answered instantly by the deterministic engine; clearly-
   * general questions go to the real AI with a zero-student-data
   * prompt, standalone (no conversation history is sent, and the
   * engine conversation memory is left untouched by general Q&A).
   * @param {string} raw
   */
  const ask = async (raw) => {
    const question = sanitize(raw);
    if (!question || pending) return;
    const options = {
      profile,
      assignedIds: app.assignedStudentIds ?? null,
      feedback: app.feedback ?? [],
      context: contextRef.current
    };
    const routed = routeChatQuestion(question, app, app.students, options);
    setInput('');
    if (routed.route === 'engine') {
      // Resolve the conversation memory from this question before
      // answering, so the answer and the memory agree.
      contextRef.current = resolveChatContext(question, app, app.students, options);
      setMessages((prev) => [
        ...prev,
        { id: nextId++, role: 'user', text: question },
        { id: nextId++, role: 'assistant', text: routed.text }
      ]);
      return;
    }
    setMessages((prev) => [...prev, { id: nextId++, role: 'user', text: question }]);
    setPending(true);
    try {
      const [{ callAi }, { buildChatAssistantPrompt }] = await Promise.all([
        import('../services/aiClient.js'),
        import('../services/aiPrompts.js')
      ]);
      const { prompt } = buildChatAssistantPrompt({ question });
      // 'tutor' is the existing allow-listed AI task (aiClient +
      // api/nvidia); the prompt itself defines the general-assistant
      // role. App-token auth and rate limits apply as for every AI
      // call.
      const result = await callAi({ task: 'tutor', input: prompt });
      if (result.ok) {
        setMessages((prev) => [
          ...prev,
          { id: nextId++, role: 'assistant', text: result.text, ai: true }
        ]);
      } else {
        // Honest in-chat error reusing aiClient's wording (not
        // configured / quota / busy) — never a fake answer, and
        // unlabelled because it is not AI-generated.
        setMessages((prev) => [
          ...prev,
          { id: nextId++, role: 'assistant', text: `Sorry — ${result.error}` }
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId++,
          role: 'assistant',
          text: 'Sorry — the AI service failed. Try again in a moment.'
        }
      ]);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <ChatToggle
        open={open}
        toggleRef={toggleRef}
        onToggle={() => (open ? close() : setOpen(true))}
      />

      {open && (
        <ChatPanel
          close={close}
          listRef={listRef}
          messages={messages}
          ask={ask}
          input={input}
          setInput={setInput}
          inputRef={inputRef}
          suggestions={suggestions}
          pos={panelPos}
          setPos={setPanelPos}
          pending={pending}
        />
      )}
    </>
  );
}
