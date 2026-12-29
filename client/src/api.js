export const API_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:3001';

export async function getHealth() {
  const res = await fetch(`${API_URL}/api/health`);
  if (!res.ok) {
    throw new Error(`Health check failed with status ${res.status}`);
  }
  return res.json();
}
