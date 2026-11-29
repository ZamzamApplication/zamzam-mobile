import React from 'react';
import { View } from 'react-native';
import { canGrantRole, type TahfizRole } from '../permissions';
import type { User } from '../types';
import { Toggle, Txt } from '../ui';

/** Pre-select a built-in role only when the current user may grant it. */
export function defaultRoleIds(
  roles: TahfizRole[] | undefined,
  user: User,
  systemKey: 'admin' | 'sheikh' | 'auditor' = 'sheikh',
) {
  const match = roles?.find(role => role.system_key === systemKey);
  return match && canGrantRole(user, match) ? [match.id] : [];
}

/** Multi-select of the tahfiz's named roles for members and invitations. */
export function RolePicker({
  roles,
  user,
  value,
  onChange,
  disabled,
}: {
  roles: TahfizRole[] | undefined;
  user: User;
  value: number[];
  onChange: (next: number[]) => void;
  disabled?: boolean;
}) {
  if (!roles) return <Txt muted>جاري تحميل الأدوار…</Txt>;
  return (
    <View style={{ gap: 6 }}>
      <Txt bold>الأدوار</Txt>
      {roles.map(role => {
        const grantable = canGrantRole(user, role);
        const checked = value.includes(role.id);
        return (
          <Toggle
            key={role.id}
            title={role.name}
            detail={grantable ? undefined : 'يتطلب صلاحيات لا تملكها'}
            value={checked}
            disabled={disabled || (!grantable && !checked)}
            onChange={next =>
              onChange(
                next
                  ? [...value, role.id]
                  : value.filter(item => item !== role.id),
              )
            }
          />
        );
      })}
      <Txt muted style={{ fontSize: 12 }}>
        تُنشأ الأدوار وتُعدّل صلاحياتها من لوحة الويب (الإدارة ← الأدوار).
      </Txt>
    </View>
  );
}
