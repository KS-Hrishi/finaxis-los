// Role-based access control.
//
// A user holds MANY roles (small firms wear several hats), stored as a CSV.
// Every check below asks: does ANY of your roles permit this?
//
// Two layers:
//  1. Global permissions (create case, delete, manage users, approve, reject).
//  2. Per-case "advance" — you may advance a stage if you hold that stage's owning
//     role, or a supervisor role (so work never bottlenecks on one person).
//
// This mirrors the ownership matrix in the design doc.

export const ROLES = [
  'Admin', 'CEO', 'BusinessHead', 'SalesHead', 'CreditHead', 'CreditManager',
  'CreditAnalyst', 'RM', 'CA', 'Ops', 'Legal', 'RelationshipManager',
];

// External connector-firm users. Deliberately NOT in ROLES, so it can never
// satisfy an internal permission check and can't be assigned via the normal
// role picker — partner users are created through a dedicated path.
export const PARTNER_ROLE = 'Partner';
export const isPartner = (roles) => parseRoles(roles).includes(PARTNER_ROLE);
export const isStaff = (roles) => { const r = parseRoles(roles); return r.length > 0 && !r.includes(PARTNER_ROLE); };

// Management roles that can approve, reject, and push any stage along.
const SUPERVISORS = new Set(['Admin', 'CEO', 'BusinessHead', 'CreditHead', 'CreditManager']);
// Roles allowed to originate a new case/lead.
const CREATORS = new Set(['Admin', 'CEO', 'BusinessHead', 'SalesHead', 'CreditHead', 'CreditManager', 'RM', 'Ops']);

// Accepts a CSV string, an array, or undefined — always yields a clean array.
export function parseRoles(roles) {
  if (Array.isArray(roles)) return roles.filter(Boolean);
  if (typeof roles === 'string') return roles.split(',').map((r) => r.trim()).filter(Boolean);
  return [];
}
export const serializeRoles = (arr) => parseRoles(arr).join(',');
export const validRoles = (arr) => parseRoles(arr).every((r) => ROLES.includes(r));

const any = (roles, pred) => parseRoles(roles).some(pred);

export const can = {
  approve: (roles) => any(roles, (r) => SUPERVISORS.has(r)),
  reject: (roles) => any(roles, (r) => SUPERVISORS.has(r)),
  delete: (roles) => any(roles, (r) => r === 'Admin'),
  create: (roles) => any(roles, (r) => CREATORS.has(r)),
  edit: (roles) => parseRoles(roles).length > 0, // any authenticated user
  manageUsers: (roles) => any(roles, (r) => r === 'Admin'),
  // advancing a stage: hold the stage's owning role, or be a supervisor/admin
  advance: (roles, stageOwnerRole) =>
    any(roles, (r) => r === 'Admin' || SUPERVISORS.has(r) || r === stageOwnerRole),
};

// Global permission flags sent to the client so it can show/hide UI.
export function globalPerms(roles) {
  return {
    createCase: can.create(roles),
    deleteAny: can.delete(roles),
    manageUsers: can.manageUsers(roles),
    approve: can.approve(roles),
    reject: can.reject(roles),
  };
}

// Per-case action capabilities for a given user.
export function caseCaps(roles, stageOwnerRole, caseRow) {
  const active = !caseRow.outcome;
  // A disbursed case is no longer in the "active" pipeline, but it must still be
  // advanceable through the post-disbursement stages (Case Closed → Handover →
  // Follow-up). Only a REJECTED case is truly terminal and can't move.
  const advanceable = caseRow.outcome !== 'rejected';
  return {
    advance: advanceable && can.advance(roles, stageOwnerRole),
    approve: active && can.approve(roles),
    reject: active && can.reject(roles),
    delete: can.delete(roles),
    edit: can.edit(roles),
  };
}

// Express middleware factory for role-only checks.
export function requirePerm(permFn) {
  return (req, res, next) => {
    if (!req.user || !permFn(req.user.roles)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

// Only external partner users may pass. (partner_id itself is resolved from the DB
// inside each endpoint — never trusted from the token.)
export function requirePartner(req, res, next) {
  if (!req.user || !isPartner(req.user.roles)) {
    return res.status(403).json({ error: 'Partner access required.' });
  }
  next();
}
