import { useEffect, useRef, useState } from 'react';
import { GripVertical, Maximize2, Minimize2, Send, Sparkles, X } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { answerQuestion, CHAT_SUGGESTIONS } from '../services/chatbot.js';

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
      className="fixed bottom-24 right-4 z-[90] flex h-14 w-14 items-center justify-center rounded-full border border-slate-200 bg-white text-indigo-600 shadow-xl shadow-slate-900/20 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 md:bottom-6 md:right-6"
    >
      {open ? (
        <X className="h-6 w-6 text-slate-700" aria-hidden="true" />
      ) : (
        <Sparkles className="h-7 w-7" aria-hidden="true" />
      )}
    </button>
  );
}

function ChatPanel({ close, listRef, messages, ask, input, setInput, inputRef }) {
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
      className={`panel panel-corners chatbot-panel fixed bottom-40 right-4 z-[90] flex flex-col md:bottom-24 md:right-6 ${maximized ? 'h-[88vh] w-[min(96vw,800px)]' : 'h-[55vh] w-[min(92vw,320px)]'}`}
      style={
        pos && !maximized ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined
      }
    >
      <header
        className="flex cursor-move touch-none items-center gap-2 border-b border-slate-200 px-4 py-3 select-none"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        title="Drag to move · Double-tap / double-click to maximize"
      >
        <GripVertical className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-slate-900">Elite Force Assistant</h2>
          <p className="text-xs text-slate-500">Drag to move · Double-tap to maximize</p>
        </div>
        <button
          type="button"
          onClick={() => setMaximized((v) => !v)}
          aria-label={maximized ? 'Restore chatbot to small size' : 'Maximize chatbot'}
          title={maximized ? 'Restore to small size' : 'Maximize for a bigger view'}
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                ? 'ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-blue-600 px-3 py-2 text-sm text-white'
                : 'mr-auto w-fit max-w-[85%] rounded-2xl rounded-bl-sm bg-gray-200 px-3 py-2 text-sm text-gray-900'
            }
          >
            {m.text}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5 px-4 pb-2">
        {CHAT_SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => ask(s)}
            className="min-h-[44px] rounded-full border border-cyan-600/30 px-2.5 py-1 text-xs text-cyan-700 hover:bg-cyan-50 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        className="flex items-center gap-2 border-t border-slate-200 px-3 py-3"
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
          className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500"
        />
        <button
          type="submit"
          aria-label="Send message"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-indigo-200 bg-white text-indigo-600 shadow-sm hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([
    {
      id: 0,
      role: 'assistant',
      text: 'Hello! Ask about a student, subject, topic, fix plan, or simulation.'
    }
  ]);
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
    const answer = answerQuestion(question, app);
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
        />
      )}
    </>
  );
}
