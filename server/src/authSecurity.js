import { scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import bcrypt from 'bcryptjs';

const scrypt = promisify(scryptCallback);

export function hasAnyRole(assignedRoles, requiredRoles) {
  return Array.isArray(assignedRoles) && requiredRoles.some((role) => assignedRoles.includes(role));
}

export function createRoleGuard(onDenied, message = 'Anda tidak memiliki akses ke sumber daya ini.') {
  return (...requiredRoles) => (req, res, next) => {
    if (hasAnyRole(req.user?.roles, requiredRoles)) return next();
    Promise.resolve()
      .then(() => onDenied(req, requiredRoles))
      .catch(() => {})
      .finally(() => res.status(403).json({ message }));
  };
}

export async function verifyPassword(password, hash) {
  if (typeof hash !== 'string') return false;
  if (/^\$2[aby]\$/.test(hash)) return bcrypt.compare(String(password), hash);
  const parts = hash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'base64');
    const expected = Buffer.from(parts[2], 'base64');
    if (!salt.length || !expected.length || expected.length > 128) return false;
    const actual = await scrypt(String(password), salt, expected.length, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
