import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import {
  API_URL,
  assignIncidentLocation,
  getAdminKey,
  getDepartments,
  getIncidents,
  getLandmarks,
  markTicketDone,
  setAdminKey,
  verifyIncident,
} from '../api.js';

const PRIORITY_STYLES = {
  critical: 'bg-red-100 text-red-800 border-red-200',
  high: 'bg-amber-100 text-amber-800 border-amber-200',
  normal: 'bg-slate-100 text-slate-700 border-slate-200',
};

const STATUS_STYLES = {
  open: 'bg-blue-50 text-blue-700 border-blue-200',
  awaiting_verification: 'bg-purple-50 text-purple-700 border-purple-200',
  verified: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  reopened: 'bg-rose-50 text-rose-700 border-rose-200',
};

const TICKET_STATUS_STYLES = {
  ready: 'bg-emerald-100 text-emerald-800',
  locked: 'bg-slate-200 text-slate-600',
  done: 'bg-blue-100 text-blue-800',
};

const VERDICT_STYLES = {
  yes: 'bg-emerald-100 text-emerald-800',
  no: 'bg-red-100 text-red-800',
  unclear: 'bg-amber-100 text-amber-800',
};

const TYPE_LABELS = {
  live_wire_water: 'Live wire in water',
  fallen_pole: 'Fallen pole',
  power_outage: 'Power outage',
  water_leak: 'Water leak',
  blocked_drain: 'Blocked drain',
  gas_leak: 'Gas leak',
  fire: 'Fire',
  fallen_tree: 'Fallen tree',
  flooding: 'Flooding',
  canal_breach: 'Canal breach',
  road_damage: 'Road damage',
  garbage: 'Garbage',
  dead_animal: 'Dead animal',
  other: 'Other',
};

const SITUATION_LABELS = {
  liveWire: 'Live wire',
  electricityNearWater: 'Electricity near water',
  fallenPole: 'Fallen pole',
  fallenTree: 'Fallen tree',
  pipeBurst: 'Pipe burst',
  flooding: 'Flooding',
  blockedDrain: 'Blocked drain',
  powerOut: 'Power out',
  sparking: 'Sparking',
  fire: 'Fire',
  gasLeak: 'Gas leak',
  canalBreach: 'Canal breach',
  roadDamage: 'Road damage',
  garbage: 'Garbage',
  deadAnimal: 'Dead animal',
  injured: 'Injured',
  trapped: 'Trapped',
};

export default function Dashboard() {
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [busyTicketId, setBusyTicketId] = useState(null);
  const [openCallbackId, setOpenCallbackId] = useState(null);
  const [answers, setAnswers] = useState({});
  const [busyVerifyKey, setBusyVerifyKey] = useState(null);
  const [error, setError] = useState('');
  const [adminKeyInput, setAdminKeyInput] = useState(getAdminKey);
  const [appliedAdminKey, setAppliedAdminKey] = useState(getAdminKey);
  const [landmarks, setLandmarks] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [assignSelections, setAssignSelections] = useState({});
  const [busyAssignId, setBusyAssignId] = useState(null);

  const loadIncidents = useCallback(async () => {
    try {
      const list = await getIncidents();
      setIncidents(list);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load incidents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadIncidents();

    const token = getAdminKey();
    const socket = io(API_URL, {
      reconnection: true,
      auth: token ? { token } : {},
    });

    socket.on('connect', () => {
      setConnected(true);
      loadIncidents();
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('incident:updated', () => {
      loadIncidents();
    });

    return () => {
      socket.disconnect();
    };
  }, [loadIncidents, appliedAdminKey]);

  function commitAdminKey() {
    const next = adminKeyInput.trim();
    if (next === appliedAdminKey) return;
    setAdminKey(next);
    setAppliedAdminKey(next);
    loadIncidents();
  }

  useEffect(() => {
    let active = true;
    getLandmarks()
      .then((list) => {
        if (active) setLandmarks(list);
      })
      .catch(() => {
        // Landmarks are only needed for assigning needs_review incidents.
      });
    getDepartments()
      .then((list) => {
        if (active) setDepartments(list);
      })
      .catch(() => {
        // Department names fall back to raw ids.
      });
    return () => {
      active = false;
    };
  }, [appliedAdminKey]);

  async function handleAssign(incidentId) {
    const landmarkId = assignSelections[incidentId];
    if (!landmarkId) return;

    setBusyAssignId(incidentId);
    setError('');
    try {
      await assignIncidentLocation({ incidentId, landmarkId });
      setAssignSelections((prev) => ({ ...prev, [incidentId]: '' }));
      await loadIncidents();
    } catch (err) {
      setError(err.message || 'Could not assign landmark.');
    } finally {
      setBusyAssignId(null);
    }
  }

  async function handleDone(ticketId) {
    setBusyTicketId(ticketId);
    setError('');
    try {
      await markTicketDone(ticketId);
      await loadIncidents();
    } catch (err) {
      setError(err.message || 'Could not complete ticket.');
    } finally {
      setBusyTicketId(null);
    }
  }

  async function handleVerify(incidentId, callerId, overrideAnswer) {
    const key = `${incidentId}:${callerId}`;
    const answer =
      typeof overrideAnswer === 'string'
        ? overrideAnswer
        : answers[key] ?? '';

    setBusyVerifyKey(key);
    setError('');
    try {
      await verifyIncident({ incidentId, callerId, answer });
      setAnswers((prev) => ({ ...prev, [key]: '' }));
      await loadIncidents();
    } catch (err) {
      setError(err.message || 'Could not submit verification.');
    } finally {
      setBusyVerifyKey(null);
    }
  }

  const deptById = Object.fromEntries(departments.map((d) => [d.id, d]));
  const queueByDept = {};
  for (const inc of incidents) {
    for (const ticket of inc.tickets || []) {
      if (ticket.status === 'ready') {
        if (!queueByDept[ticket.department]) queueByDept[ticket.department] = [];
        queueByDept[ticket.department].push({ inc, ticket });
      }
    }
  }

  return (
    <section className="mx-auto w-full max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Operations Dashboard
          </h2>
          <p className="text-xs text-slate-500">
            Critical incidents appear first. Mock ETAs &amp; zone IDs are clearly labelled.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
            <span
              className={`h-2 w-2 rounded-full ${
                connected ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
            />
            {connected ? 'Live' : 'Reconnecting...'}
          </span>
          <button
            type="button"
            onClick={loadIncidents}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Refresh
          </button>
          <input
            type="password"
            value={adminKeyInput}
            onChange={(e) => setAdminKeyInput(e.target.value)}
            onBlur={commitAdminKey}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitAdminKey();
            }}
            placeholder="Admin key"
            aria-label="Admin key"
            className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
        Demo data: all feeder IDs (MOCK-FDR-*), wards, water zones and ETAs are
        mock values. Reports are logged for department teams; no real
        department is contacted.
      </div>

      {Object.keys(queueByDept).length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-900">
            Department queues (ready work)
          </h3>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {Object.entries(queueByDept).map(([dept, items]) => (
              <div
                key={dept}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3"
              >
                <p className="text-xs font-semibold text-slate-800">
                  {deptById[dept]?.name || dept}
                </p>
                {deptById[dept]?.helpline && (
                  <p className="text-[11px] text-slate-500">
                    Helpline: {deptById[dept].helpline}
                  </p>
                )}
                <ul className="mt-1.5 space-y-1">
                  {items.map(({ inc, ticket }) => (
                    <li key={ticket._id} className="text-xs text-slate-700">
                      <span className="font-medium">{ticket.action}</span> —{' '}
                      {inc.landmarkText || 'Unknown location'}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading incidents...
        </div>
      )}

      {!loading && incidents.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No incidents reported yet. Send a report from the Caller tab to see it appear live.
        </div>
      )}

      <div className="space-y-3">
        {incidents.map((incident) => {
          const awaiting = incident.status === 'awaiting_verification';
          const callbackOpen = openCallbackId === incident._id && awaiting;
          const verificationsByCaller = new Map(
            (incident.verifications || []).map((v) => [v.callerId, v])
          );

          return (
            <article
              key={incident._id}
              className={`rounded-2xl border bg-white p-4 shadow-sm ${
                incident.priority === 'critical'
                  ? 'border-red-300'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">
                      {incident.landmarkText || 'Unknown landmark'}
                    </h3>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      {TYPE_LABELS[incident.type] || incident.type}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Households:{' '}
                    <strong className="text-slate-800">{incident.households}</strong>
                    {incident.etaMinutes != null && (
                      <>
                        {' · '}Mock ETA:{' '}
                        <strong className="text-slate-800">
                          {incident.etaMinutes} min
                        </strong>
                      </>
                    )}
                    {incident.feederId && (
                      <>
                        {' · '}
                        <span>{incident.feederId}</span>
                      </>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Reporters ({(incident.reporters || []).length}):{' '}
                    <span className="text-slate-700">
                      {(incident.reporters || []).join(', ') || 'none'}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase ${
                      PRIORITY_STYLES[incident.priority] || PRIORITY_STYLES.normal
                    }`}
                  >
                    {incident.priority}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                      STATUS_STYLES[incident.status] || STATUS_STYLES.open
                    }`}
                  >
                    {incident.status.replace('_', ' ')}
                  </span>
                  {incident.locationStatus === 'needs_review' && (
                    <span className="rounded-full border border-orange-300 bg-orange-100 px-2.5 py-0.5 text-xs font-semibold text-orange-900">
                      needs review
                    </span>
                  )}
                  {incident.locationStatus === 'geocoded' && (
                    <span className="rounded-full border border-sky-300 bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-800">
                      geocoded
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!awaiting}
                    onClick={() =>
                      setOpenCallbackId(callbackOpen ? null : incident._id)
                    }
                    className="rounded-lg bg-purple-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-purple-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    Mark Fixed
                  </button>
                </div>
              </div>

              {incident.locationStatus === 'needs_review' && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 p-3">
                  <span className="text-xs font-medium text-orange-900">
                    Location needs review — assign a landmark:
                  </span>
                  <select
                    value={assignSelections[incident._id] || ''}
                    onChange={(e) =>
                      setAssignSelections((prev) => ({
                        ...prev,
                        [incident._id]: e.target.value,
                      }))
                    }
                    disabled={busyAssignId === incident._id}
                    className="min-w-[200px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-orange-500 focus:outline-none"
                  >
                    <option value="">Select landmark...</option>
                    {landmarks.map((lm) => (
                      <option key={lm._id} value={lm._id}>
                        {lm.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={
                      !assignSelections[incident._id] || busyAssignId === incident._id
                    }
                    onClick={() => handleAssign(incident._id)}
                    className="rounded-lg bg-orange-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    {busyAssignId === incident._id ? 'Assigning...' : 'Assign landmark'}
                  </button>
                </div>
              )}

              {callbackOpen && (
                <div className="mt-4 space-y-2 rounded-xl border border-purple-200 bg-purple-50 p-3">
                  <p className="text-xs font-semibold text-purple-900">
                    Caller Verification Callbacks (in-browser simulation)
                  </p>
                  <p className="text-[11px] text-purple-700">
                    Any &ldquo;no&rdquo; reopens the incident, raises priority one level, and resets tickets. Silence never verifies.
                  </p>

                  {(incident.reporters || []).map((reporterId) => {
                    const key = `${incident._id}:${reporterId}`;
                    const recorded = verificationsByCaller.get(reporterId);
                    const isBusy = busyVerifyKey === key;

                    return (
                      <div
                        key={reporterId}
                        className="flex flex-col gap-2 rounded-lg border border-purple-200 bg-white p-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-800">
                            Callback to {reporterId}
                          </span>
                          {recorded && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                VERDICT_STYLES[recorded.verdict] ||
                                VERDICT_STYLES.unclear
                              }`}
                            >
                              {recorded.verdict}
                              {recorded.answer ? `: "${recorded.answer}"` : ' (no answer)'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={answers[key] ?? ''}
                            onChange={(e) =>
                              setAnswers((prev) => ({
                                ...prev,
                                [key]: e.target.value,
                              }))
                            }
                            placeholder='Type reply (e.g. "Avunu, vachindi" or "Ledu, inka raledu")'
                            disabled={isBusy}
                            className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-purple-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleVerify(incident._id, reporterId)}
                            className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                          >
                            {isBusy ? 'Sending...' : 'Submit'}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleVerify(
                                incident._id,
                                reporterId,
                                'Avunu, current vachindi'
                              )
                            }
                            className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100"
                          >
                            Quick: Yes
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleVerify(
                                incident._id,
                                reporterId,
                                'Ledu, inka raledu'
                              )
                            }
                            className="rounded border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-100"
                          >
                            Quick: No
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleVerify(incident._id, reporterId, '')
                            }
                            className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                          >
                            Quick: Silence
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {incident.situation && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">
                    Situation record
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {Object.entries(SITUATION_LABELS).map(([key, label]) => {
                      const value = incident.situation[key] || 'unknown';
                      if (value === 'unknown') return null;
                      return (
                        <span
                          key={key}
                          className={`rounded-full px-2 py-0.5 text-[11px] ${
                            value === 'yes'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {label}: {value}
                        </span>
                      );
                    })}
                  </div>
                  {incident.situation.notes && (
                    <p className="mt-1.5 text-xs text-slate-600">
                      Notes: {incident.situation.notes}
                    </p>
                  )}
                </div>
              )}

              {incident.triageAnswers && incident.triageAnswers.length > 0 && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">
                    Triage answers
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {incident.triageAnswers.map((entry, idx) => (
                      <li
                        key={`${entry.fact}-${idx}`}
                        className="text-xs text-slate-700"
                      >
                        <span className="text-slate-500">{entry.question}</span>{' '}
                        <span className="font-medium">{entry.answer}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {incident.verifications && incident.verifications.length > 0 && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">
                    Verification history
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {incident.verifications.map((v, i) => (
                      <li
                        key={`${v.callerId}-${v.round ?? 0}-${i}`}
                        className="flex flex-wrap items-center gap-2 text-xs text-slate-700"
                      >
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            VERDICT_STYLES[v.verdict] || VERDICT_STYLES.unclear
                          }`}
                        >
                          {v.verdict}
                        </span>
                        <span className="font-medium">{v.callerId}</span>
                        {v.answer ? (
                          <span className="text-slate-500">&ldquo;{v.answer}&rdquo;</span>
                        ) : (
                          <span className="text-slate-400">(no answer)</span>
                        )}
                        <span className="text-[11px] text-slate-400">
                          round {(v.round ?? 0) + 1}
                          {v.respondedAt
                            ? ` · ${new Date(v.respondedAt).toLocaleTimeString()}`
                            : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {incident.tickets && incident.tickets.length > 0 && (
                <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
                  <p className="text-xs font-medium text-slate-500">
                    Child tickets by department
                  </p>
                  {[...new Map(
                    incident.tickets.map((ticket) => [
                      ticket.department,
                      incident.tickets.filter(
                        (t) => t.department === ticket.department
                      ),
                    ])
                  ).entries()].map(([dept, deptTickets]) => {
                    const ticketById = new Map(
                      incident.tickets.map((t) => [String(t._id), t])
                    );
                    return (
                      <div
                        key={dept}
                        className="rounded-xl border border-slate-200 bg-white p-2.5"
                      >
                        <p className="text-xs font-semibold text-slate-800">
                          {deptById[dept]?.name || dept}
                        </p>
                        <div className="mt-2 space-y-2">
                          {deptTickets.map((ticket) => {
                            const isReady = ticket.status === 'ready';
                            const isBusy = busyTicketId === ticket._id;
                            const waitingFor = (ticket.dependsOn || [])
                              .map((id) => ticketById.get(String(id)))
                              .filter((dep) => dep && dep.status !== 'done');

                            return (
                              <div
                                key={ticket._id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                              >
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
                                    {ticket.step}
                                  </span>
                                  <span className="font-medium text-slate-800">
                                    {ticket.action}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                      TICKET_STATUS_STYLES[ticket.status] ||
                                      TICKET_STATUS_STYLES.locked
                                    }`}
                                  >
                                    {ticket.status}
                                  </span>
                                  {ticket.status === 'locked' &&
                                    waitingFor.length > 0 && (
                                      <span className="text-[11px] text-amber-700">
                                        waiting for:{' '}
                                        {waitingFor
                                          .map((dep) => dep.action)
                                          .join(', ')}
                                      </span>
                                    )}
                                </div>

                                <button
                                  type="button"
                                  disabled={!isReady || isBusy}
                                  onClick={() => handleDone(ticket._id)}
                                  className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                                >
                                  {isBusy
                                    ? 'Saving...'
                                    : ticket.status === 'done'
                                      ? 'Done'
                                      : 'Mark done'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
