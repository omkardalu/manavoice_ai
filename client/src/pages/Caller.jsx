import { useEffect, useRef, useState } from 'react';
import { getSession, sendTurn, sendVoiceTurn } from '../api.js';

const MAX_RECORD_SECONDS = 28;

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

function pickAudioMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

function extensionForMime(mimeType) {
  if (mimeType.includes('mp4')) return 'm4a';
  if (mimeType.includes('ogg')) return 'ogg';
  return 'webm';
}

export default function Caller() {
  const [callerId, setCallerId] = useState(getInitialCallerId);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [error, setError] = useState('');

  const bottomRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  useEffect(() => {
    window.localStorage.setItem('manavoice_caller_id', callerId);
  }, [callerId]);

  useEffect(() => {
    let active = true;
    if (!callerId.trim()) return undefined;
    getSession(callerId.trim())
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          setMessages(
            data.messages.map((m) => ({ role: m.role, text: m.text }))
          );
        } else {
          setMessages([]);
        }
      })
      .catch(() => {
        // A brand new caller has no server session yet.
      });
    return () => {
      active = false;
    };
  }, [callerId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, recording]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function handleNewCaller() {
    const next = createCallerId();
    setCallerId(next);
    setMessages([]);
    setError('');
  }

  function playAudioDataUrl(audioUrl) {
    if (!audioUrl) return;
    const player = new Audio(audioUrl);
    player.play().catch(() => {
      // Autoplay can be blocked on some browsers; inline controls remain available.
    });
  }

  function stopTracksAndTimer() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function submitVoiceBlob(blob, mimeType) {
    setSending(true);
    setError('');
    try {
      const ext = extensionForMime(mimeType || blob.type || '');
      const data = await sendVoiceTurn({
        callerId: callerId.trim(),
        audioBlob: blob,
        filename: `voice.${ext}`,
      });

      const audioUrl = data.audioBase64
        ? `data:${data.audioMimeType || 'audio/wav'};base64,${data.audioBase64}`
        : null;

      setMessages((prev) => [
        ...prev,
        { role: 'user', text: data.transcript, isVoice: true },
        {
          role: 'assistant',
          text: data.reply,
          incidentId: data.incidentId,
          safety: data.safety,
          audioUrl,
          ttsError: data.ttsError,
        },
      ]);

      if (audioUrl) {
        playAudioDataUrl(audioUrl);
      }
    } catch (err) {
      setError(
        err.message ||
          'Could not process voice recording. Please try again or type below.'
      );
    } finally {
      setSending(false);
    }
  }

  async function handleToggleRecording() {
    if (sending) return;

    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording is not supported in this browser. Please use the text box below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = pickAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        stopTracksAndTimer();
        setRecording(false);
        setRecordSeconds(0);

        const blob = new Blob(chunksRef.current, { type: finalMime });
        if (blob.size < 200) {
          setError('Recording was too short. Please hold/speak a bit longer or type below.');
          return;
        }
        submitVoiceBlob(blob, finalMime);
      };

      recorder.start();
      setRecording(true);
      setRecordSeconds(0);

      let elapsed = 0;
      timerRef.current = setInterval(() => {
        elapsed += 1;
        setRecordSeconds(elapsed);
        if (elapsed >= MAX_RECORD_SECONDS && recorder.state === 'recording') {
          recorder.stop();
        }
      }, 1000);
    } catch (err) {
      stopTracksAndTimer();
      setRecording(false);
      if (err.name === 'NotAllowedError') {
        setError('Microphone permission was denied. Allow mic access in your browser or use the text box.');
      } else {
        setError(err.message || 'Could not start microphone recording. Use the text box as fallback.');
      }
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const text = input.trim();
    if (!text || !callerId.trim() || sending || recording) return;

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
          New call
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4 min-h-[360px] max-h-[60vh]">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              Speak or type a power, water, or drain issue in Telugu or Tenglish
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
              {msg.isVoice && (
                <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-slate-300">
                  Voice transcript
                </p>
              )}
              <p className="whitespace-pre-wrap">{msg.text}</p>
              {msg.audioUrl && (
                <audio
                  controls
                  src={msg.audioUrl}
                  className="mt-2 h-8 w-full max-w-[260px]"
                />
              )}
              {msg.ttsError && (
                <p className="mt-1 text-[11px] text-amber-700">{msg.ttsError}</p>
              )}
              {msg.incidentId && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                  Incident created: {msg.incidentId}
                </div>
              )}
            </div>
          </div>
        ))}

        {recording && (
          <div className="flex justify-end">
            <div className="inline-flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-700">
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-600" />
              Recording ({recordSeconds}s / {MAX_RECORD_SECONDS}s) — tap Stop to send
            </div>
          </div>
        )}

        {sending && (
          <div className="flex justify-start">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-500">
              Processing...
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

      <div className="border-t border-slate-200 bg-white p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleToggleRecording}
            disabled={sending || !callerId.trim()}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-40 ${
              recording
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            <span>{recording ? 'Stop & send voice' : 'Push to talk'}</span>
          </button>
          <span className="text-[11px] text-slate-400">
            Max {MAX_RECORD_SECONDS}s · Telugu/Tenglish
          </span>
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Or type your issue as fallback..."
            disabled={sending || recording}
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
          />
          <button
            type="submit"
            disabled={sending || recording || !input.trim() || !callerId.trim()}
            className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40"
          >
            Send
          </button>
        </form>
      </div>
    </section>
  );
}
