// One-off: load the real FinAxis team, deactivate the leftover demo accounts.
//
//   node src/scripts/load-employees.js            # dry run — shows what would change
//   node src/scripts/load-employees.js --apply    # actually write
//
// Existing user IDs are reused where the person already exists, so demo cases
// assigned to them keep their links. Passwords are generated, never hard-coded.
import { db } from '../db.js';
import { hashPassword } from '../auth.js';
import { serializeRoles, validRoles } from '../permissions.js';
import { randomBytes } from 'node:crypto';

const APPLY = process.argv.includes('--apply');

const TEAM = [
  { name: 'Anurag Tripathi', email: 'anurag@finaxis.co.in', department: 'Management',
    roles: ['CEO', 'BusinessHead', 'CreditHead', 'CreditManager', 'RM', 'RelationshipManager'] },
  { name: 'Ashish Yadav', email: 'ashish.yadav@finaxis.co.in', department: 'Underwriting',
    roles: ['CA', 'CreditAnalyst', 'Ops', 'RM'] },
  { name: 'Tejasvi Kelgane', email: 'tejasvi.kelgane@finaxis.co.in', department: 'Operations',
    roles: ['Ops', 'RM'] },
  { name: 'Hrishikesh', email: 'it@finaxis.co.in', department: 'IT', roles: ['Admin'] },
];

// readable but strong: 4 words-ish blocks, ~14 chars
const genPassword = () => randomBytes(9).toString('base64url').replace(/[-_]/g, '') + '@' + randomBytes(2).toString('hex');

const findUser = (email) => db.prepare('SELECT * FROM users WHERE lower(email)=lower(?)').get(email);
const findByName = (name) => db.prepare('SELECT * FROM users WHERE lower(name)=lower(?)').get(name);

const creds = [];
const keepIds = [];

for (const p of TEAM) {
  if (!validRoles(p.roles)) throw new Error(`Invalid roles for ${p.name}: ${p.roles.join(',')}`);
  const existing = findUser(p.email) || findByName(p.name);
  const password = genPassword();
  const rolesCsv = serializeRoles(p.roles);

  if (existing) {
    keepIds.push(existing.id);
    console.log(`UPDATE #${existing.id}  ${p.name.padEnd(18)} ${p.email.padEnd(32)} [${rolesCsv}]`);
    if (APPLY) {
      db.prepare('UPDATE users SET name=?, email=?, role=?, roles=?, department=?, password_hash=?, active=1, must_change_password=1 WHERE id=?')
        .run(p.name, p.email, p.roles[0], rolesCsv, p.department, hashPassword(password), existing.id);
    }
  } else {
    console.log(`CREATE      ${p.name.padEnd(18)} ${p.email.padEnd(32)} [${rolesCsv}]`);
    if (APPLY) {
      const info = db.prepare('INSERT INTO users (name,email,role,roles,department,password_hash,active,must_change_password) VALUES (?,?,?,?,?,?,1,1)')
        .run(p.name, p.email, p.roles[0], rolesCsv, p.department, hashPassword(password));
      keepIds.push(Number(info.lastInsertRowid));
    }
  }
  creds.push({ name: p.name, email: p.email, password });
}

// everyone else = leftover demo accounts → deactivate (not delete: cases reference them)
const others = db.prepare(`SELECT id,name,email FROM users WHERE active=1 AND id NOT IN (${keepIds.map(() => '?').join(',') || '0'})`).all(...keepIds);
for (const o of others) {
  console.log(`DEACTIVATE #${o.id} ${o.name} <${o.email}>`);
  if (APPLY) db.prepare('UPDATE users SET active=0 WHERE id=?').run(o.id);
}

console.log('\n' + '='.repeat(72));
if (!APPLY) {
  console.log('DRY RUN — nothing written. Re-run with --apply to commit.');
} else {
  console.log('APPLIED. Share these one-time passwords with each person:\n');
  for (const c of creds) console.log(`  ${c.name.padEnd(18)} ${c.email.padEnd(32)} ${c.password}`);
  console.log('\nDemo accounts deactivated. Demo cases still reference them (names still render).');
}
console.log('='.repeat(72));
