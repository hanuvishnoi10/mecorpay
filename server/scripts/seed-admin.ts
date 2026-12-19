import dotenv from 'dotenv';
import { db, initializeDatabase } from '../db.js';
import { hashPassword } from '../security.js';

dotenv.config();
initializeDatabase();

const emailArg = process.argv[2] || process.env.ADMIN_EMAIL;
const passwordArg = process.argv[3] || process.env.ADMIN_PASSWORD;
const nameArg = process.argv[4] || process.env.ADMIN_NAME || 'Super Admin';

if (!emailArg || !passwordArg) {
  console.error('Usage: npm run seed:admin -- <email> <password> [fullName]');
  console.error('Or set ADMIN_EMAIL and ADMIN_PASSWORD in .env');
  process.exit(1);
}

if (passwordArg.length < 10) {
  console.error('Admin password must be at least 10 characters long.');
  process.exit(1);
}

const normalizedEmail = emailArg.trim().toLowerCase();
const hash = hashPassword(passwordArg);

const existing = db.prepare('SELECT id FROM admin_users WHERE email = ?').get(normalizedEmail) as { id: number } | undefined;
if (existing) {
  db.prepare(`
    UPDATE admin_users
    SET full_name = ?, password_hash = ?, role = 'super_admin', status = 'active', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
  `).run(nameArg.trim(), hash, existing.id);
  console.log(`Updated existing super_admin account: ${normalizedEmail}`);
} else {
  db.prepare(`
    INSERT INTO admin_users (email, full_name, password_hash, role, status)
    VALUES (?, ?, ?, 'super_admin', 'active')
  `).run(normalizedEmail, nameArg.trim(), hash);
  console.log(`Created super_admin account: ${normalizedEmail}`);
}
