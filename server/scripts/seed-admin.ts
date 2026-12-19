import dotenv from 'dotenv';
import { execute, initializeDatabase, nowIso, pool, queryOne } from '../db.js';
import { hashPassword } from '../security.js';

dotenv.config();

async function main() {
  await initializeDatabase();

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
  const ts = nowIso();

  const existing = await queryOne<{ id: number }>(
    'SELECT id FROM admin_users WHERE LOWER(email) = LOWER($1)',
    [normalizedEmail],
  );
  if (existing) {
    await execute(
      `UPDATE admin_users
       SET full_name = $1, password_hash = $2, role = 'super_admin', status = 'active', updated_at = $3
       WHERE id = $4`,
      [nameArg.trim(), hash, ts, existing.id],
    );
    console.log(`Updated existing super_admin account: ${normalizedEmail}`);
  } else {
    await execute(
      `INSERT INTO admin_users (email, full_name, password_hash, role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'super_admin', 'active', $4, $4)`,
      [normalizedEmail, nameArg.trim(), hash, ts],
    );
    console.log(`Created super_admin account: ${normalizedEmail}`);
  }

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
