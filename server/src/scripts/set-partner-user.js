// Create or update an EXTERNAL partner-portal user (connector-firm staff).
// Usage:
//   node src/scripts/set-partner-user.js <email> "<Full Name>" "<Partner Name>" <password>
// Example:
//   node src/scripts/set-partner-user.js rep@growth.co.in "Ravi Kumar" "Growth Financial Services" "TempPass1"
//
// The partner must already exist in the `partners` table. The user is given the
// Partner role (which only unlocks the scoped partner portal) and is forced to
// change the password on first login.
import { db } from '../db.js';
import { hashPassword } from '../auth.js';

const [, , email, name, partnerName, password] = process.argv;
if (!email || !name || !partnerName || !password) {
  console.error('Usage: node src/scripts/set-partner-user.js <email> "<Full Name>" "<Partner Name>" <password>');
  process.exit(1);
}

const partner = db.prepare('SELECT id, name FROM partners WHERE lower(name)=lower(?)').get(partnerName.trim());
if (!partner) {
  const all = db.prepare('SELECT name FROM partners').all().map((p) => p.name);
  console.error(`Partner "${partnerName}" not found. Known partners: ${all.join(', ') || '(none)'}`);
  process.exit(1);
}

const hash = hashPassword(password);
const existing = db.prepare('SELECT id FROM users WHERE lower(email)=lower(?)').get(email.trim());
if (existing) {
  db.prepare("UPDATE users SET name=?, role='Partner', roles='Partner', partner_id=?, department=?, password_hash=?, must_change_password=1, active=1 WHERE id=?")
    .run(name, partner.id, partner.name, hash, existing.id);
  console.log(`Updated partner user #${existing.id}: ${name} <${email}> @ ${partner.name}`);
} else {
  const info = db.prepare("INSERT INTO users (name, role, roles, department, email, partner_id, password_hash, must_change_password, active) VALUES (?, 'Partner', 'Partner', ?, ?, ?, ?, 1, 1)")
    .run(name, partner.name, email.trim(), partner.id, hash);
  console.log(`Created partner user #${info.lastInsertRowid}: ${name} <${email}> @ ${partner.name}`);
}
console.log('They will be prompted to set their own password on first login.');
