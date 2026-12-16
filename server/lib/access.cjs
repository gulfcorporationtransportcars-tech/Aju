'use strict';
/**
 * Who may write which key. Mirrors `src/core/auth/roles.ts` (role -> department); `access.test.ts` checks the two
 * stay identical. Keys are the app's store keys (`darwas:v1:<store>`) and cold keys (`darwas:v1:archive:<name>`).
 */

const ROLE_WORKSPACE = {
  super_admin: 'group',
  logistics_manager: 'logistics',
  dispatcher: 'logistics',
  fleet_supervisor: 'logistics',
  logistics_accountant: 'logistics',
  construction_manager: 'construction',
  sales_officer: 'construction',
  procurement_officer: 'construction',
  storekeeper: 'construction',
  site_engineer: 'construction',
  quantity_surveyor: 'construction',
  restaurant_manager: 'restaurant',
  cashier: 'restaurant',
  waiter: 'restaurant',
  chef: 'restaurant',
  barista: 'restaurant',
};

const MANAGER_ROLES = new Set(['super_admin', 'logistics_manager', 'construction_manager', 'restaurant_manager']);
const WORKSPACES = ['group', 'logistics', 'construction', 'restaurant'];
/** Departments whose staff sign in with a PIN pad (`pinLogin` in src/core/sectors.ts). */
const PIN_LOGIN_WORKSPACES = new Set(['restaurant']);

const KEY_PREFIX = 'darwas:v1:';
const COLD_PREFIX = 'darwas:v1:archive:';
const REVISION_PREFIX = 'darwas:v1:rev:';

/**
 * The department a store belongs to:
 *  - `logistics`, `logistics-*` -> logistics; `construction`, `construction-*` -> construction;
 *    `restaurant`, `restaurant-*` -> restaurant;
 *  - `ledger`, `audit`, `numbering`, `ui-*` and the audit archives (`archive:audit-*`) -> `shared`: every department
 *    posts to the group ledger and the audit trail and issues document numbers;
 *  - anything else -> `group` (the owner only).
 */
function workspaceOfKey(key) {
  if (typeof key !== 'string' || !key.startsWith(KEY_PREFIX)) return null;
  let name = key.slice(KEY_PREFIX.length);
  if (key.startsWith(COLD_PREFIX)) {
    name = key.slice(COLD_PREFIX.length);
    return /^audit-/.test(name) ? 'shared' : 'group';
  }
  const base = name.split(/[-:]/)[0];
  if (base === 'logistics' || base === 'construction' || base === 'restaurant') return base;
  if (name === 'ledger' || name === 'audit' || name === 'numbering' || /^ui-/.test(name)) return 'shared';
  return 'group';
}

/** A key the app may read and write through /api/kv (never a revision row, which the server keeps itself). */
function isClientKey(key) {
  return typeof key === 'string' && key.startsWith(KEY_PREFIX) && !key.startsWith(REVISION_PREFIX) && key.length <= 300;
}

function canAccessWorkspace(user, workspace) {
  if (!user || !user.active) return false;
  if (user.role === 'super_admin') return true;
  return workspace !== 'group' && ROLE_WORKSPACE[user.role] === workspace;
}

function canWriteKey(user, key) {
  if (!user || !user.active || !isClientKey(key)) return false;
  const workspace = workspaceOfKey(key);
  if (workspace === 'shared') return true;
  return canAccessWorkspace(user, workspace);
}

module.exports = {
  ROLE_WORKSPACE,
  MANAGER_ROLES,
  WORKSPACES,
  PIN_LOGIN_WORKSPACES,
  KEY_PREFIX,
  COLD_PREFIX,
  REVISION_PREFIX,
  workspaceOfKey,
  isClientKey,
  canAccessWorkspace,
  canWriteKey,
};
