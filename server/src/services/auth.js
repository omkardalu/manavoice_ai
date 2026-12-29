import crypto from 'node:crypto';

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function requireAdmin(adminKey) {
  return (req, res, next) => {
    if (!adminKey) {
      return next();
    }
    const provided = req.get('x-admin-key') || '';
    if (!safeEqual(provided, adminKey)) {
      return res.status(401).json({ error: 'Admin key is required.' });
    }
    return next();
  };
}
