import { useEffect, useRef, useState } from 'react';
import { sendTurn } from '../api.js';

function createCallerId() {
  return `caller-${Math.random().toString(36).slice(2, 8)}`;
}

function getInitialCallerId() {
  const saved = window.localStorage.getItem('manavoice_caller_id');
  if (saved) return saved;
  const generated = createCallerId();
  window.localStorage.setItem('manavoice_caller_id', generated);
  return generated;
}

export default function Caller() {
  const [callerId, setCallerId] = useState(getInitialCallerId);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    window.localStorage.setItem('manavoice_caller_id', callerId);
  }, [callerId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  function handleNewCaller() {
    const next = createCallerId();
    setCallerId(next);
    setMessages([]);
    setError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const text = input.trim();
    if (!text || !callerId.trim() || sending) return;

    setError('');
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text }]);
    setSending(true);

    try {
      const data = await sendTurn({ callerId: callerId.trim(), text });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.reply,
          incidentId: data.incidentId,
          safety: data.safety,
        },
      ]);
    } catch (err) {
      setError(err.message || 'Could not reach server. Please try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <label htmlFor="caller-id" className="font-medium text-slate-700">
            Caller ID
          </label>
          <input
            id="caller-id"
            type="text"
            value={callerId}
            onChange={(e) => setCallerId(e.target.value)}
            className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={handleNewCaller}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          New caller
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4 min-h-[360px] max-h-[60vh]">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              Report a power, water, or drain issue in Telugu or Tenglish
            </p>
            <button
              type="button"
              onClick={() => setInput('Gajuwaka lo current ledu')}
              className="mt-3 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
            >
              Try: &ldquo;Gajuwaka lo current ledu&rdquo;
            </button>
          </div>
        )}

        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-slate-900 text-white'
                  : msg.safety
                    ? 'border border-red-300 bg-red-50 text-red-900 font-medium'
                    : 'border border-slate-200 bg-slate-50 text-slate-900'
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.text}</p>
              {msg.incidentId && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                  Incident created: {msg.incidentId}
                </div>
              )}
            </div>
          </div>
        ))}

        {sending && (
          <div className="flex justify-start">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-500">
              Thinking...
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mx-4 mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type your issue in Telugu or Tenglish..."
          disabled={sending}
          className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
        />
        <button
          type="submit"
          disabled={sending || !input.trim() || !callerId.trim()}
          className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40"
        >
          Send
        </button>
      </form>
    </section>
  );
}
