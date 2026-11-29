/** Mirrors the API catalog in app/permissions.py. */
export type Permission =
  | 'finance.view'
  | 'finance.manage'
  | 'competitions.view'
  | 'competitions.score'
  | 'competitions.manage'
  | 'halaqat.view'
  | 'halaqat.record'
  | 'halaqat.manage'
  | 'students.view'
  | 'students.manage'
  | 'registration.manage'
  | 'reports.view'
  | 'trips.view'
  | 'trips.manage'
  | 'staff.manage'
  | 'settings.manage'
  | 'audit.view'
  | 'data.export';

export const ALL_PERMISSIONS: Permission[] = [
  'finance.view',
  'finance.manage',
  'competitions.view',
  'competitions.score',
  'competitions.manage',
  'halaqat.view',
  'halaqat.record',
  'halaqat.manage',
  'students.view',
  'students.manage',
  'registration.manage',
  'reports.view',
  'trips.view',
  'trips.manage',
  'staff.manage',
  'settings.manage',
  'audit.view',
  'data.export',
];

/** Presets used only when an older API has not sent `permissions` yet. */
const LEGACY_ROLE_PERMISSIONS: Record<string, Permission[]> = {
  admin: ALL_PERMISSIONS,
  super_admin: ALL_PERMISSIONS,
  sheikh: [
    'competitions.score',
    'competitions.view',
    'halaqat.record',
    'halaqat.view',
    'reports.view',
  ],
  auditor: ['finance.view'],
};

export interface RoleSummary {
  id: number;
  name: string;
  system_key: 'admin' | 'sheikh' | 'auditor' | null;
}

export interface TahfizRole extends RoleSummary {
  permissions: string[];
  locked: boolean;
  deletable: boolean;
  member_count?: number;
}

type Holder = {
  role: string;
  global_role?: string;
  permissions?: string[];
  roles?: RoleSummary[];
};

export function permissionsOf(user: Holder | null | undefined): Set<string> {
  if (!user) return new Set();
  if (user.role === 'super_admin' || user.global_role === 'super_admin')
    return new Set(ALL_PERMISSIONS);
  if (Array.isArray(user.permissions)) return new Set(user.permissions);
  return new Set(LEGACY_ROLE_PERMISSIONS[user.role] || []);
}

export const can = (user: Holder | null | undefined, permission: Permission) =>
  permissionsOf(user).has(permission);

export const canAny = (
  user: Holder | null | undefined,
  ...permissions: Permission[]
) => {
  const held = permissionsOf(user);
  return permissions.some(permission => held.has(permission));
};

/** Same rule as the server: you only hand out what you hold; only admins grant admin. */
export function canGrantRole(
  user: Holder | null | undefined,
  role: Pick<TahfizRole, 'permissions' | 'system_key'>,
) {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  // Memberships not linked to roles yet report roles: [] and use the legacy role.
  const holdsAdmin = user.roles?.length
    ? user.roles.some(item => item.system_key === 'admin')
    : user.role === 'admin';
  if (role.system_key === 'admin') return holdsAdmin;
  const held = permissionsOf(user);
  return role.permissions.every(permission => held.has(permission));
}

export function roleNames(member: {
  roles?: { name: string }[];
  role?: string;
}): string {
  if (member.roles && member.roles.length)
    return member.roles.map(role => role.name).join('، ');
  if (member.role === 'admin') return 'مدير';
  if (member.role === 'auditor') return 'مدقق مالي';
  return 'شيخ';
}
