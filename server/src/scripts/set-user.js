// Create or update a user (and set their password) without wiping any data.
// Usage:
//   node src/scripts/set-user.js <email> "<Full Name>" <Role> <password>
// Example:
//   node src/scripts/set-user.js info@finaxis.co.in "Finaxis Admin" Admin "MyStrongPass1"
//
// Roles: Admin, CEO, BusinessHead, SalesHead, CreditHead, CreditManager,
//        RM, CA, CreditAnalyst, Ops, Legal, RelationshipManager
import { db } from '../db.js';
import { hashPassword } from '../auth.js';

const [, , email, name, role, password] = process.argv;

if (!email || !name || !role || !password) {
  console.error('Usage: node src/scripts/set-user.js <email> "<Full Name>" <Role> <password>');
  process.exit(1);
}

const hash = hashPassword(password);
const existing = db.prepare('SELECT id FROM users WHERE lower(email)=lower(?)').get(email.trim());

if (existing) {
  db.prepare('UPDATE users SET name=?, role=?, password_hash=?, active=1 WHERE id=?')
    .run(name, role, hash, existing.id);
  console.log(`Updated user #${existing.id}: ${name} <${email}> (${role})`);
} else {
  const info = db.prepare('INSERT INTO users (name, role, department, email, password_hash, active) VALUES (?,?,?,?,?,1)')
    .run(name, role, role === 'Admin' ? 'Management' : role, email.trim(), hash);
  console.log(`Created user #${info.lastInsertRowid}: ${name} <${email}> (${role})`);
}
