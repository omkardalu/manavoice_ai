import { useEffect, useState } from 'react';
import { getHealth } from './api.js';

export default function App() {
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    getHealth()
      .then((data) => {
        if (active) {
          setHealth(data);
          setError('');
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message || 'Unable to reach server');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const serverOk = health?.status === 'ok';

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm border border-slate-200">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          ManaVoice AI
        </h1>
        <p className="mt-1 text-sm text-slate-500">System health check</p>

        <div className="mt-6 space-y-3">
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 border border-slate-200">
            <span className="text-sm font-medium text-slate-700">Server</span>
            {error ? (
              <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700">
                Error
              </span>
            ) : health ? (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  serverOk
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                {health.status}
              </span>
            ) : (
              <span className="text-xs text-slate-400">Checking...</span>
            )}
          </div>
        </div>

        {error && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 border border-red-200">
            {error}
          </p>
        )}

        {health && (
          <pre className="mt-4 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
            {JSON.stringify(health, null, 2)}
          </pre>
        )}
      </div>
    </main>
  );
}
