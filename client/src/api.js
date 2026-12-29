export const API_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:3001';

export async function getHealth() {
  const res = await fetch(`${API_URL}/api/health`);
  if (!res.ok) {
    throw new Error(`Health check failed with status ${res.status}`);
  }
  return res.json();
}

export async function sendTurn({ callerId, text }) {
  const res = await fetch(`${API_URL}/api/turn`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callerId, text }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
}

export async function getIncidents() {
  const res = await fetch(`${API_URL}/api/incidents`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to load incidents (${res.status})`);
  }
  return data.incidents || [];
}

export async function markTicketDone(ticketId) {
  const res = await fetch(`${API_URL}/api/tickets/${ticketId}/done`, {
    method: 'POST',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to update ticket (${res.status})`);
  }
  return data;
}

export async function sendVoiceTurn({ callerId, audioBlob, filename = 'voice.webm' }) {
  const form = new FormData();
  form.append('callerId', callerId);
  form.append('audio', audioBlob, filename);

  const res = await fetch(`${API_URL}/api/voice/turn`, {
    method: 'POST',
    body: form,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Voice request failed with status ${res.status}`);
  }
  return data;
}

export async function verifyIncident({ incidentId, callerId, answer }) {
  const res = await fetch(`${API_URL}/api/incidents/${incidentId}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callerId, answer }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Verification failed with status ${res.status}`);
  }
  return data;
}
