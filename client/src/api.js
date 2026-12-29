export const API_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:3001';

const ADMIN_KEY_STORAGE = 'manavoice_admin_key';

export function getAdminKey() {
  try {
    return window.sessionStorage.getItem(ADMIN_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setAdminKey(key) {
  try {
    if (key) {
      window.sessionStorage.setItem(ADMIN_KEY_STORAGE, key);
    } else {
      window.sessionStorage.removeItem(ADMIN_KEY_STORAGE);
    }
  } catch {
    // Storage can be blocked; the key still works for this page load.
  }
}

function adminHeaders() {
  const key = getAdminKey();
  return key ? { 'x-admin-key': key } : {};
}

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
  const res = await fetch(`${API_URL}/api/incidents`, {
    headers: adminHeaders(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to load incidents (${res.status})`);
  }
  return data.incidents || [];
}

export async function markTicketDone(ticketId) {
  const res = await fetch(`${API_URL}/api/tickets/${ticketId}/done`, {
    method: 'POST',
    headers: adminHeaders(),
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
    headers: { 'Content-Type': 'application/json', ...adminHeaders() },
    body: JSON.stringify({ callerId, answer }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Verification failed with status ${res.status}`);
  }
  return data;
}

export async function getLandmarks() {
  const res = await fetch(`${API_URL}/api/landmarks`, {
    headers: adminHeaders(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to load landmarks (${res.status})`);
  }
  return data.landmarks || [];
}

export async function getDepartments() {
  const res = await fetch(`${API_URL}/api/departments`, {
    headers: adminHeaders(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to load departments (${res.status})`);
  }
  return data.departments || [];
}

export async function getSession(callerId) {
  const res = await fetch(`${API_URL}/api/session/${encodeURIComponent(callerId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to load session (${res.status})`);
  }
  return data;
}

export async function assignIncidentLocation({ incidentId, landmarkId }) {
  const res = await fetch(`${API_URL}/api/incidents/${incidentId}/location`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...adminHeaders() },
    body: JSON.stringify({ landmarkId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to assign landmark (${res.status})`);
  }
  return data;
}
