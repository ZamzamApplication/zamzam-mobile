import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import type { OfflineEngine } from '../offline/engine';
import { useEngine } from '../hooks';
import { useResource } from '../resources';
import { can, canAny } from '../types';
import { roleNames, type TahfizRole } from '../permissions';
import { RolePicker, defaultRoleIds } from './RolePicker';
import type {
  UserInfo,
  SheikhInfo,
  StudentCategory,
  StudentCustomField,
  StudentCustomFieldType,
} from '../domain-types';
import {
  Button,
  Card,
  Field,
  Notice,
  Select,
  Sheet,
  Toggle,
  Txt,
  s,
} from '../ui';
import { FeaturePage, useAction, useDraft } from './feature-ui';
export const confirmAction = (
  title: string,
  message: string,
  run: () => void,
  destructive = false,
) =>
  Alert.alert(title, message, [
    { text: 'إلغاء', style: 'cancel' },
    {
      text: 'تأكيد',
      style: destructive ? 'destructive' : 'default',
      onPress: run,
    },
  ]);
export function AdministrationScreen({
  engine,
  onBack,
  onInvitations,
  onRegistration,
  onPeople,
  onAudit,
}: {
  engine: OfflineEngine;
  onBack: () => void;
  onInvitations: () => void;
  onRegistration: () => void;
  onPeople: () => void;
  onAudit: () => void;
}) {
  const { data, online } = useEngine(engine),
    allowed = canAny(
      data.user,
      'staff.manage',
      'students.manage',
      'registration.manage',
      'audit.view',
    );
  const [tab, setTab] = useState(
      can(data.user, 'staff.manage') ? 'users' : 'categories',
    ),
    [query, setQuery] = useState('');
  const staff = can(data.user, 'staff.manage'),
    students = can(data.user, 'students.manage');
  const users = useResource<UserInfo[]>(engine, staff ? '/users' : null),
    roles = useResource<TahfizRole[]>(engine, staff ? '/roles' : null),
    sheikhs = useResource<SheikhInfo[]>(
      engine,
      staff || students ? '/sheikhs' : null,
    ),
    categories = useResource<StudentCategory[]>(
      engine,
      students ? '/student-categories' : null,
    ),
    fields = useResource<{ fields: StudentCustomField[]; can_create: boolean }>(
      engine,
      students ? '/student-custom-fields?include_inactive=true' : null,
    );
  const [user, setUser] = useState<UserInfo | 'new' | null>(null),
    [field, setField] = useState<StudentCustomField | 'new' | null>(null),
    [category, setCategory] = useState<StudentCategory | 'new' | null>(null),
    [name, setName] = useState('');
  const action = useAction(),
    reload = () => {
      users.reload();
      roles.reload();
      sheikhs.reload();
      categories.reload();
      fields.reload();
    };
  return (
    <FeaturePage
      engine={engine}
      title="الإدارة"
      onBack={onBack}
      loading={users.loading || fields.loading}
      error={
        users.error ||
        sheikhs.error ||
        categories.error ||
        fields.error ||
        action.error
      }
      reload={reload}
    >
      {!allowed ? (
        <Notice message="هذه الصفحة متاحة لمسؤولي التحفيظ فقط." />
      ) : (
        <>
          <View style={s.row}>
            {can(data.user, 'students.view') && (
              <Button
                style={{ flex: 1 }}
                secondary
                title="الشيوخ والطلاب"
                testID="admin-people"
                onPress={onPeople}
              />
            )}
            {staff && (
              <Button
                style={{ flex: 1 }}
                secondary
                title="دعوة مستخدم"
                onPress={onInvitations}
              />
            )}
          </View>
          {can(data.user, 'registration.manage') && (
            <Button
              secondary
              title="تسجيل الطلاب والطلبات العامة"
              onPress={onRegistration}
              testID="admin-student-registration"
            />
          )}
          {can(data.user, 'audit.view') && (
            <Button
              secondary
              title="سجل العمليات"
              onPress={onAudit}
              testID="admin-audit"
            />
          )}
          <Select
            label="القسم"
            value={tab}
            onChange={setTab}
            options={[
              ...(staff ? [{ value: 'users', label: 'المستخدمين' }] : []),
              ...(students
                ? [
                    { value: 'categories', label: 'تصنيفات الطلاب' },
                    { value: 'fields', label: 'الحقول المخصصة' },
                  ]
                : []),
            ]}
            testID="admin-section"
          />
          <Field label="بحث" value={query} onChangeText={setQuery} />
          {tab === 'users' && staff && (
            <>
              <Button
                title="إضافة مستخدم"
                onPress={() => setUser('new')}
                testID="admin-add-user"
              />
              {users.value
                ?.filter(u => u.username.includes(query))
                .map(u => (
                  <Card key={u.id}>
                    <View style={s.row}>
                      <Txt bold style={{ flex: 1 }}>
                        {u.username}
                      </Txt>
                      <Txt muted>{roleNames(u)}</Txt>
                    </View>
                    {u.sheikh_id && (
                      <Txt muted>
                        الشيخ:{' '}
                        {sheikhs.value?.find(sh => sh.id === u.sheikh_id)
                          ?.name || u.sheikh_id}
                      </Txt>
                    )}
                    <View style={s.row}>
                      <Button
                        small
                        secondary
                        title="تعديل"
                        onPress={() => setUser(u)}
                        testID={`admin-user-${u.id}`}
                      />
                      <Button
                        small
                        secondary
                        title="إلغاء الوصول"
                        disabled={
                          !online || u.id === data.user.id || action.busy
                        }
                        onPress={() =>
                          confirmAction(
                            'إلغاء وصول المستخدم',
                            `${u.username} · سيُلغى وصوله إلى هذا التحفيظ.`,
                            () => {
                              void action.run(async () => {
                                await engine.publish(
                                  `/users/${u.id}`,
                                  undefined,
                                  'DELETE',
                                );
                                reload();
                              });
                            },
                            true,
                          )
                        }
                      />
                    </View>
                  </Card>
                ))}
            </>
          )}
          {tab === 'categories' && students && (
            <>
              <Button
                title="إضافة تصنيف"
                onPress={() => {
                  setName('');
                  setCategory('new');
                }}
                testID="admin-add-category"
              />
              {categories.value
                ?.filter(c => c.name.includes(query))
                .map(c => (
                  <Card key={c.id}>
                    <Txt bold>{c.name}</Txt>
                    <View style={s.row}>
                      <Button
                        small
                        secondary
                        title="تعديل التصنيف"
                        onPress={() => {
                          setName(c.name);
                          setCategory(c);
                        }}
                      />
                      <Button
                        small
                        secondary
                        title="حذف التصنيف"
                        disabled={!online || action.busy}
                        onPress={() =>
                          confirmAction(
                            'حذف التصنيف',
                            `${c.name} · يُزال التصنيف من الطلاب دون حذفهم.`,
                            () => {
                              void action.run(async () => {
                                await engine.publish(
                                  `/student-categories/${c.id}`,
                                  undefined,
                                  'DELETE',
                                );
                                reload();
                              });
                            },
                            true,
                          )
                        }
                      />
                    </View>
                  </Card>
                ))}
            </>
          )}
          {tab === 'fields' && students && (
            <>
              <Button
                title="إضافة حقل مخصص"
                onPress={() => setField('new')}
                testID="admin-add-field"
              />
              {fields.value?.fields
                .filter(f => f.name.includes(query))
                .map(f => (
                  <Card key={f.id}>
                    <Txt bold>{f.name}</Txt>
                    <Txt muted>
                      {f.field_type} · {f.is_required ? 'إلزامي' : 'اختياري'} ·{' '}
                      {f.is_active ? 'مفعل' : 'معطل'}
                    </Txt>
                    <Button
                      secondary
                      small
                      title="تعديل الحقل"
                      onPress={() => setField(f)}
                    />
                  </Card>
                ))}
            </>
          )}
          <Sheet
            visible={!!user}
            title={user === 'new' ? 'إضافة مستخدم جديد' : 'تعديل المستخدم'}
            onClose={() => setUser(null)}
          >
            {user && (
              <UserEditor
                key={typeof user === 'string' ? 'new' : user.id}
                engine={engine}
                user={user === 'new' ? undefined : user}
                sheikhs={sheikhs.value || []}
                roles={roles.value}
                onSaved={() => {
                  setUser(null);
                  reload();
                }}
              />
            )}
          </Sheet>
          <Sheet
            visible={!!category}
            title={category === 'new' ? 'إضافة تصنيف' : 'تعديل التصنيف'}
            onClose={() => setCategory(null)}
          >
            <Field
              label="اسم التصنيف"
              value={name}
              onChangeText={setName}
              testID="category-name"
            />
            <Button
              title="حفظ"
              disabled={!online || !name.trim()}
              busy={action.busy}
              onPress={() => {
                void action.run(async () => {
                  await engine.publish(
                    category === 'new'
                      ? '/student-categories'
                      : `/student-categories/${
                          (category as StudentCategory).id
                        }`,
                    { name: name.trim() },
                    category === 'new' ? 'POST' : 'PUT',
                  );
                  setCategory(null);
                  reload();
                });
              }}
              testID="category-save"
            />
            {action.error && <Notice error message={action.error} />}
          </Sheet>
          <Sheet
            visible={!!field}
            title={field === 'new' ? 'إضافة حقل مخصص' : 'تعديل الحقل'}
            onClose={() => setField(null)}
          >
            {field && (
              <CustomFieldEditor
                key={typeof field === 'string' ? 'new' : field.id}
                engine={engine}
                field={field === 'new' ? undefined : field}
                onSaved={() => {
                  setField(null);
                  reload();
                }}
              />
            )}
          </Sheet>
        </>
      )}
    </FeaturePage>
  );
}
function UserEditor({
  engine,
  user,
  sheikhs,
  roles,
  onSaved,
}: {
  engine: OfflineEngine;
  user?: UserInfo;
  sheikhs: SheikhInfo[];
  roles: TahfizRole[] | undefined;
  onSaved: () => void;
}) {
  const { data, online } = useEngine(engine),
    action = useAction(),
    [password, setPassword] = useState('');
  const initialRoleIds = user?.roles?.length
    ? user.roles.map(role => role.id)
    : user
    ? roles?.filter(role => role.system_key === user.role).map(r => r.id) || []
    : defaultRoleIds(roles, data.user);
  const draft = useDraft(engine, `admin-user:${user?.id || 'new'}`, {
    username: user?.username || '',
    role_ids: initialRoleIds,
    sheikh_id: user?.sheikh_id ? String(user.sheikh_id) : '',
  });
  const v = draft.value;
  // Drafts saved before roles loaded start empty; fall back to the member's roles.
  const roleIds = v.role_ids?.length ? v.role_ids : initialRoleIds;
  const isSelf = user?.id === data.user.id;
  return (
    <>
      <Field
        label="اسم المستخدم"
        value={v.username}
        onChangeText={username => draft.change({ username })}
        autoCapitalize="none"
        testID="user-name"
      />
      <Field
        label={user ? 'كلمة المرور الجديدة (اختياري)' : 'كلمة المرور'}
        secureTextEntry
        value={password}
        onChangeText={setPassword}
        testID="user-password"
      />
      <RolePicker
        roles={roles}
        user={data.user}
        value={roleIds}
        onChange={role_ids => draft.change({ role_ids })}
        disabled={isSelf}
      />
      {isSelf && <Txt muted>لا يمكنك تغيير أدوارك بنفسك.</Txt>}
      <Select
        label="الشيخ المرتبط (اختياري)"
        value={v.sheikh_id}
        onChange={sheikh_id => draft.change({ sheikh_id })}
        options={[
          { value: '', label: 'دون ارتباط' },
          ...sheikhs.map(sh => ({ value: String(sh.id), label: sh.name })),
        ]}
      />
      <Notice message="الأدوار تحدد صلاحيات المستخدم، والعضو المرتبط بشيخ يرى طلاب هذا الشيخ فقط ما لم يملك «عرض الطلاب». كلمة المرور الجديدة تسجّل خروجه من أجهزته، ولا تُحفظ في المسودات." />
      <Button
        title={user ? 'حفظ' : 'إضافة'}
        disabled={!online}
        busy={action.busy}
        onPress={() => {
          void action.run(async () => {
            if (v.username.trim().length < 3 || v.username.trim().length > 50)
              throw new Error('اسم المستخدم من 3 إلى 50 حرفاً.');
            if (
              (!user || password) &&
              (password.length < 8 || password.length > 200)
            )
              throw new Error('كلمة المرور من 8 إلى 200 حرف.');
            if (!roleIds.length)
              throw new Error('اختر دورًا واحدًا على الأقل.');
            const rolesChanged =
              [...roleIds].sort().join(',') !==
              [...initialRoleIds].sort().join(',');
            await engine.publish(
              user ? `/users/${user.id}` : '/users',
              {
                username: v.username.trim(),
                ...(!user || rolesChanged ? { role_ids: roleIds } : {}),
                sheikh_id: v.sheikh_id ? Number(v.sheikh_id) : null,
                ...(password ? { password } : {}),
              },
              user ? 'PUT' : 'POST',
            );
            setPassword('');
            await draft.clear();
            onSaved();
          });
        }}
        testID="user-save"
      />
      {(action.error || draft.error) && (
        <Notice error message={action.error || draft.error} />
      )}
    </>
  );
}
export function CustomFieldEditor({
  engine,
  field,
  onSaved,
}: {
  engine: OfflineEngine;
  field?: StudentCustomField;
  onSaved: () => void;
}) {
  const { online } = useEngine(engine),
    action = useAction(),
    draft = useDraft(engine, `admin-field:${field?.id || 'new'}`, {
      name: field?.name || '',
      field_type: field?.field_type || 'text',
      options: (field?.options || []).join('\n'),
      is_required: field?.is_required || false,
      is_active: field?.is_active ?? true,
    });
  const v = draft.value;
  return (
    <>
      <Field
        label="اسم الحقل"
        value={v.name}
        onChangeText={name => draft.change({ name })}
        testID="custom-field-name"
      />
      <Select
        label="نوع الحقل"
        value={v.field_type}
        onChange={field_type =>
          draft.change({ field_type: field_type as StudentCustomFieldType })
        }
        options={[
          { value: 'text', label: 'نص' },
          { value: 'number', label: 'رقم' },
          { value: 'date', label: 'تاريخ' },
          { value: 'checkbox', label: 'نعم / لا' },
          { value: 'select', label: 'قائمة اختيار' },
        ]}
      />
      {v.field_type === 'select' && (
        <Field
          label="الخيارات (خيار في كل سطر)"
          value={v.options}
          onChangeText={options => draft.change({ options })}
          multiline
        />
      )}
      <Toggle
        title="حقل إلزامي"
        value={v.is_required}
        onChange={is_required => draft.change({ is_required })}
      />
      {field && (
        <Toggle
          title="تفعيل الحقل"
          value={v.is_active}
          onChange={is_active => draft.change({ is_active })}
        />
      )}
      <Button
        title="حفظ الحقل"
        disabled={!online || !v.name.trim()}
        busy={action.busy}
        onPress={() => {
          void action.run(async () => {
            const options =
              v.field_type === 'select'
                ? [
                    ...new Set(
                      v.options
                        .split('\n')
                        .map(o => o.trim())
                        .filter(Boolean),
                    ),
                  ]
                : [];
            if (v.field_type === 'select' && !options.length)
              throw new Error('أضف خياراً واحداً على الأقل.');
            await engine.publish(
              field
                ? `/student-custom-fields/${field.id}`
                : '/student-custom-fields',
              {
                name: v.name.trim(),
                field_type: v.field_type,
                options,
                is_required: v.is_required,
                ...(field ? { is_active: v.is_active } : {}),
              },
              field ? 'PUT' : 'POST',
            );
            await draft.clear();
            onSaved();
          });
        }}
        testID="custom-field-save"
      />
      {(action.error || draft.error) && (
        <Notice error message={action.error || draft.error} />
      )}
    </>
  );
}
