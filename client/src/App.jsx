import { useEffect, useState } from 'react';
import { getHealth } from './api.js';
import Caller from './pages/Caller.jsx';
import Dashboard from './pages/Dashboard.jsx';

function getInitialTab() {
  return window.location.hash === '#dashboard' ? 'dashboard' : 'caller';
}

function StatusPill({ name, ok, label, loading }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
      <span
        className={`h-2 w-2 rounded-full ${
          loading ? 'bg-slate-300' : ok ? 'bg-emerald-500' : 'bg-red-500'
        }`}
      />
      <span>{name}:</span>
      <span
        className={
          ok ? 'text-emerald-700' : loading ? 'text-slate-400' : 'text-red-700'
        }
      >
        {loading ? '...' : label}
      </span>
    </span>
  );
}

export default function App() {
  const [tab, setTab] = useState(getInitialTab);
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const onHashChange = () => setTab(getInitialTab());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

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

  function selectTab(next) {
    setTab(next);
    window.location.hash = next === 'dashboard' ? '#dashboard' : '#caller';
  }

  const loading = !health && !error;
  const serverOk = health?.status === 'ok';
  const dbOk = health?.database === 'connected';

  return (
    <main className="flex min-h-screen flex-col bg-slate-50 p-4 sm:p-6">
      <header className="mx-auto mb-4 flex w-full max-w-4xl flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            ManaVoice AI
          </h1>
          <p className="text-xs text-slate-500">Civic utility triage assistant</p>
        </div>

        <nav className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          <button
            type="button"
            onClick={() => selectTab('caller')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === 'caller'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Caller
          </button>
          <button
            type="button"
            onClick={() => selectTab('dashboard')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === 'dashboard'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Dashboard
          </button>
        </nav>

        <div className="flex items-center gap-2">
          <StatusPill
            name="Server"
            loading={loading}
            ok={!error && serverOk}
            label={error ? 'Error' : serverOk ? 'OK' : health?.status || 'Error'}
          />
          <StatusPill
            name="Database"
            loading={loading}
            ok={!error && dbOk}
            label={error ? 'Error' : dbOk ? 'OK' : health?.database || 'Error'}
          />
        </div>
      </header>

      {tab === 'dashboard' ? <Dashboard /> : <Caller />}
    </main>
  );
}
