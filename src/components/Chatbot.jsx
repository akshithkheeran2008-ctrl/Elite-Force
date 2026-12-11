import { useEffect, useRef, useState } from 'react';
import { GripVertical, Maximize2, Minimize2, Send, Sparkles, X } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  answerQuestion,
  chatSuggestionsFor,
  resolveChatContext
} from '../services/chatbot.js';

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
    .slice(0, 200);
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
      className="glass-strong fixed bottom-24 right-4 z-[90] flex h-14 w-14 items-center justify-center rounded-full text-[#7C3AED] shadow-xl hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-[#7C3AED] md:bottom-6 md:right-6"
    >
      {open ? (
        <X className="h-6 w-6 text-[#211922]" aria-hidden="true" />
      ) : (
        <Sparkles className="h-7 w-7" aria-hidden="true" />
      )}
    </button>
  );
}

function ChatPanel({ close, listRef, messages, ask, input, setInput, inputRef, suggestions }) {
  /** @type {import('react').RefObject<HTMLElement | null>} */
  const panelRef = useRef(null);
  /** @type {import('react').RefObject<{ dx: number; dy: number; w: number; h: number; moved: number; startX: number; startY: number } | null>} */
  const dragRef = useRef(null);
  const [pos, setPos] = useState(/** @type {{ x: number; y: number } | null} */ (null));
  const [maximized, setMaximized] = useState(false);

  const onDragStart = (e) => {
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
    const x = Math.min(Math.max(0, e.clientX - d.dx), Math.max(0, window.innerWidth - d.w));
    const y = Math.min(Math.max(0, e.clientY - d.dy), Math.max(0, window.innerHeight - d.h));
    setPos({ x, y });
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
      className={`glass-strong panel-corners chatbot-panel fixed bottom-40 right-4 z-[90] flex flex-col md:bottom-24 md:right-6 ${maximized ? 'h-[88vh] w-[min(96vw,800px)]' : 'h-[55vh] w-[min(92vw,320px)]'}`}
      style={
        pos && !maximized ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined
      }
    >
      <header
        className="flex cursor-move touch-none items-center gap-2 border-b border-[#EFEFEF] px-4 py-3 select-none"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        title="Drag to move · Double-tap / double-click to maximize"
      >
        <GripVertical className="h-5 w-5 shrink-0 text-[rgba(33,25,34,0.6)]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-[#211922]">Elite Force Assistant</h2>
          <p className="text-xs text-[rgba(33,25,34,0.6)]">Drag to move · Double-tap to maximize</p>
        </div>
        <button
          type="button"
          onClick={() => setMaximized((v) => !v)}
          aria-label={maximized ? 'Restore chatbot to small size' : 'Maximize chatbot'}
          title={maximized ? 'Restore to small size' : 'Maximize for a bigger view'}
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[rgba(33,25,34,0.6)] hover:bg-[#EFEFEF] hover:text-[#211922] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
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
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[rgba(33,25,34,0.6)] hover:bg-[#EFEFEF] hover:text-[#211922] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <div
        ref={listRef}
        aria-live="polite"
        aria-label="Chat messages"
        className="flex-1 space-y-3 overflow-y-auto px-4 py-3"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={
              m.role === 'user'
                ? 'ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm px-3 py-2 text-sm text-white'
                : 'mr-auto w-fit max-w-[85%] rounded-2xl rounded-bl-sm bg-[#EFEFEF] px-3 py-2 text-sm text-[#211922]'
            }
            style={
              m.role === 'user'
                ? { background: 'linear-gradient(135deg, #7C3AED, #2563EB)' }
                : undefined
            }
          >
            {m.text}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5 px-4 pb-2">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => ask(s)}
            className="min-h-[44px] rounded-full border border-[#EFEFEF] bg-[#EFEFEF] px-2.5 py-1 text-xs text-[#211922] hover:bg-black/5 focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        className="flex items-center gap-2 border-t border-[#EFEFEF] px-3 py-3"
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
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Elite Force…"
          className="min-h-[44px] flex-1 rounded-xl border border-[#EFEFEF] bg-white px-3 text-sm text-[#211922] placeholder:text-[rgba(33,25,34,0.5)] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
        />
        <button
          type="submit"
          aria-label="Send message"
          className="btn btn-cyan flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
        >
          <Send className="h-5 w-5" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}

/**
 * Floating Elite Force Assistant chatbot. Answers come from the deterministic
 * engine analysis via services/chatbot.js — no external AI service.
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
      ? 'Hello! Ask about your weak subjects, your test scores, what to practise, or your teacher\u2019s feedback.'
      : role === 'parent'
        ? "Hello! Ask about your child's weak subjects, test scores, teacher feedback, or what to practise."
        : 'Hello! Ask about a student, subject, topic, fix plan, or simulation.';
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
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
    if (open && inputRef.current) inputRef.current.focus();
  }, [open]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open]);

  /**
   * @param {string} raw
   */
  const ask = (raw) => {
    const question = sanitize(raw);
    if (!question) return;
    const options = {
      profile,
      assignedIds: app.assignedStudentIds ?? null,
      feedback: app.feedback ?? [],
      context: contextRef.current
    };
    // Resolve the conversation memory from this question before
    // answering, so the answer and the memory agree.
    contextRef.current = resolveChatContext(question, app, app.students, options);
    const answer = answerQuestion(question, app, app.students, options);
    setMessages((prev) => [
      ...prev,
      { id: nextId++, role: 'user', text: question },
      { id: nextId++, role: 'assistant', text: answer }
    ]);
    setInput('');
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
        />
      )}
    </>
  );
}
