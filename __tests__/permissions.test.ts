import {
  can,
  canAny,
  canGrantRole,
  permissionsOf,
  roleNames,
} from '../src/permissions';

describe('permissions', () => {
  it('uses the permissions sent by the API', () => {
    const user = { role: 'sheikh', permissions: ['finance.view'] };
    expect(can(user, 'finance.view')).toBe(true);
    expect(can(user, 'halaqat.record')).toBe(false);
    expect(canAny(user, 'staff.manage', 'finance.view')).toBe(true);
  });

  it('falls back to legacy roles for older API responses', () => {
    expect(can({ role: 'admin' }, 'data.export')).toBe(true);
    expect(can({ role: 'sheikh' }, 'halaqat.record')).toBe(true);
    expect([...permissionsOf({ role: 'auditor' })]).toEqual(['finance.view']);
    expect(can({ role: 'super_admin', permissions: [] }, 'staff.manage')).toBe(
      true,
    );
  });

  it('only lets members grant roles within their own permissions', () => {
    const staff = {
      role: 'sheikh',
      permissions: ['staff.manage', 'students.view'],
      roles: [{ id: 5, name: 'مشرف', system_key: null }],
    };
    expect(
      canGrantRole(staff, { system_key: null, permissions: ['students.view'] }),
    ).toBe(true);
    expect(
      canGrantRole(staff, {
        system_key: 'sheikh',
        permissions: ['halaqat.view'],
      }),
    ).toBe(false);
    expect(canGrantRole(staff, { system_key: 'admin', permissions: [] })).toBe(
      false,
    );
    const admin = {
      role: 'admin',
      roles: [{ id: 1, name: 'مدير', system_key: 'admin' as const }],
    };
    expect(canGrantRole(admin, { system_key: 'admin', permissions: [] })).toBe(
      true,
    );
  });

  it('treats members without role links as their legacy role', () => {
    expect(
      canGrantRole(
        { role: 'admin', roles: [] },
        { system_key: 'admin', permissions: [] },
      ),
    ).toBe(true);
  });

  it('names roles', () => {
    expect(roleNames({ roles: [{ name: 'شيخ' }, { name: 'محاسب' }] })).toBe(
      'شيخ، محاسب',
    );
    expect(roleNames({ role: 'auditor' })).toBe('مدقق مالي');
  });
});
