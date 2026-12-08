import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
  Eye,
} from 'lucide-react';
import { pickLang } from '../i18n/translations';
import {
  AppLanguage,
  PermissionAccessCheck,
  PermissionAccessLevel,
  PermissionCheckStatus,
  ProjectWorkspace,
} from '../types/flowguard';

interface RoleMatrixViewProps {
  project: ProjectWorkspace;
  lang: AppLanguage;
  onUpdateProject: (updated: ProjectWorkspace) => void;
  onNotify?: (message: string) => void;
}

const EMPTY_FORM = {
  role: '',
  module: '',
  submodule: '',
  document: '',
  accessLevel: 'view' as PermissionAccessLevel,
  status: 'not_checked' as PermissionCheckStatus,
  note: '',
};

const ACCESS_LABELS: Record<PermissionAccessLevel, { en: string; bn: string }> = {
  full: { en: 'Full Access', bn: 'পূর্ণ অ্যাক্সেস' },
  create: { en: 'Create', bn: 'তৈরি করতে পারবে' },
  view: { en: 'View', bn: 'দেখতে পারবে' },
  edit: { en: 'Edit', bn: 'এডিট করতে পারবে' },
  delete: { en: 'Delete', bn: 'মুছে দিতে পারবে' },
  read_only: { en: 'Read Only', bn: 'শুধু পড়তে পারবে' },
  no_access: { en: 'No Access', bn: 'অ্যাক্সেস নেই' },
};

const STATUS_LABELS: Record<PermissionCheckStatus, { en: string; bn: string }> = {
  not_checked: { en: 'Not Checked', bn: 'চেক করা হয়নি' },
  passed: { en: 'Passed', bn: 'পাস' },
  failed: { en: 'Failed', bn: 'ফেইল' },
  needs_review: { en: 'Needs Review', bn: 'পুনরায় দেখা দরকার' },
};

function csvEscape(value: string): string {
  if (/^[=+\-@]/.test(value)) value = `'${value}`;
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function parseCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"' && quoted && line[i + 1] === '"') {
      current += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values;
}

function isAccessLevel(value: string): value is PermissionAccessLevel {
  return Object.prototype.hasOwnProperty.call(ACCESS_LABELS, value);
}

function isCheckStatus(value: string): value is PermissionCheckStatus {
  return Object.prototype.hasOwnProperty.call(STATUS_LABELS, value);
}

export const RoleMatrixView: React.FC<RoleMatrixViewProps> = ({
  project,
  lang,
  onUpdateProject,
  onNotify,
}) => {
  const checks = project.permissionAccessChecks || [];
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [moduleFilter, setModuleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | PermissionCheckStatus>('All');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [roleName, setRoleName] = useState('');
  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [editedRoleName, setEditedRoleName] = useState('');
  const importRef = useRef<HTMLInputElement>(null);

  const roles = useMemo(() => {
    const values = new Set(project.customRoles || []);
    checks.forEach((item) => values.add(item.role));
    return Array.from(values).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [project.customRoles, checks]);

  const modules = useMemo(
    () => Array.from(new Set(checks.map((item) => item.module).filter(Boolean))).sort(),
    [checks]
  );

  const filteredChecks = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return checks.filter((item) => {
      if (roleFilter !== 'All' && item.role !== roleFilter) return false;
      if (moduleFilter !== 'All' && item.module !== moduleFilter) return false;
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (!needle) return true;
      return [
        item.role,
        item.module,
        item.submodule,
        item.document,
        item.note,
        ACCESS_LABELS[item.accessLevel]?.en,
      ].some((value) => value?.toLocaleLowerCase().includes(needle));
    });
  }, [checks, search, roleFilter, moduleFilter, statusFilter]);

  const viewedCheck = viewId ? checks.find((item) => item.id === viewId) : undefined;

  const saveChecks = (next: PermissionAccessCheck[]) => {
    onUpdateProject({ ...project, permissionAccessChecks: next });
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      role: roleFilter !== 'All' ? roleFilter : roles[0] || '',
      module: moduleFilter !== 'All' ? moduleFilter : '',
    });
    setShowForm(true);
  };

  const openEdit = (item: PermissionAccessCheck) => {
    setEditingId(item.id);
    setForm({
      role: item.role,
      module: item.module,
      submodule: item.submodule,
      document: item.document,
      accessLevel: item.accessLevel,
      status: item.status,
      note: item.note,
    });
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const submitForm = (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.role.trim() || !form.module.trim() || !form.submodule.trim()) return;

    const now = new Date().toISOString();
    const cleanRole = form.role.trim();
    const nextCheck: PermissionAccessCheck = {
      id: editingId || `pac_${Date.now()}`,
      role: cleanRole,
      module: form.module.trim(),
      submodule: form.submodule.trim(),
      document: form.document.trim(),
      accessLevel: form.accessLevel,
      status: form.status,
      note: form.note.trim(),
      updatedAt: now,
    };

    const nextChecks = editingId
      ? checks.map((item) => (item.id === editingId ? nextCheck : item))
      : [nextCheck, ...checks];
    const nextRoles = Array.from(new Set([...(project.customRoles || []), cleanRole]));

    onUpdateProject({
      ...project,
      customRoles: nextRoles,
      permissionAccessChecks: nextChecks,
    });
    closeForm();
    onNotify?.(
      editingId
        ? pickLang(lang, 'Access record updated.', 'অ্যাক্সেস রেকর্ড আপডেট হয়েছে।')
        : pickLang(lang, 'Access record created.', 'অ্যাক্সেস রেকর্ড তৈরি হয়েছে।')
    );
  };

  const deleteCheck = (item: PermissionAccessCheck) => {
    if (!window.confirm(
      pickLang(
        lang,
        `Delete the access record for "${item.role} - ${item.submodule}"?`,
        `"${item.role} - ${item.submodule}" রেকর্ডটি মুছবেন?`
      )
    )) return;
    saveChecks(checks.filter((check) => check.id !== item.id));
    if (viewId === item.id) setViewId(null);
  };

  const addRole = (event: React.FormEvent) => {
    event.preventDefault();
    const name = roleName.trim();
    if (!name) return;
    const nextRoles = Array.from(new Set([...(project.customRoles || []), name]));
    onUpdateProject({ ...project, customRoles: nextRoles });
    setRoleName('');
    onNotify?.(pickLang(lang, `Added role "${name}".`, `রোল "${name}" যোগ হয়েছে।`));
  };

  const renameRole = (oldName: string) => {
    const name = editedRoleName.trim();
    if (!name || name === oldName) {
      setEditingRole(null);
      return;
    }
    const nextRoles = Array.from(
      new Set((project.customRoles || []).map((role) => (role === oldName ? name : role)))
    );
    const nextChecks = checks.map((item) =>
      item.role === oldName ? { ...item, role: name, updatedAt: new Date().toISOString() } : item
    );
    onUpdateProject({
      ...project,
      customRoles: nextRoles,
      permissionAccessChecks: nextChecks,
    });
    setEditingRole(null);
  };

  const deleteRole = (role: string) => {
    if (!window.confirm(
      pickLang(
        lang,
        `Delete role "${role}" and all of its access records?`,
        `"${role}" রোল এবং এর সব অ্যাক্সেস রেকর্ড মুছবেন?`
      )
    )) return;
    onUpdateProject({
      ...project,
      customRoles: (project.customRoles || []).filter((item) => item !== role),
      permissionAccessChecks: checks.filter((item) => item.role !== role),
    });
    if (roleFilter === role) setRoleFilter('All');
  };

  const exportCsv = () => {
    const headers = [
      'Role',
      'Module',
      'Submodule',
      'Document',
      'Access Level',
      'Check Status',
      'Note',
      'Updated At',
    ];
    const rows = checks.map((item) => [
      item.role,
      item.module,
      item.submodule,
      item.document,
      item.accessLevel,
      item.status,
      item.note,
      item.updatedAt,
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((value) => csvEscape(String(value))).join(','))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `role-access-register-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importCsv = async (file?: File) => {
    if (!file) return;
    try {
      const lines = (await file.text()).replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
      if (lines.length < 2) throw new Error('CSV has no access records.');
      const headers = parseCsvLine(lines[0]).map((value) => value.trim().toLowerCase());
      const index = (name: string) => headers.indexOf(name);
      const find = (row: string[], name: string) => {
        const position = index(name);
        return position >= 0 ? (row[position] || '').trim() : '';
      };
      const imported: PermissionAccessCheck[] = [];
      const importedRoles = new Set(project.customRoles || []);

      for (let i = 1; i < lines.length; i += 1) {
        const row = parseCsvLine(lines[i]);
        const role = find(row, 'role');
        const module = find(row, 'module');
        const submodule = find(row, 'submodule');
        if (!role || !module || !submodule) continue;
        const access = find(row, 'access level').toLowerCase().replace(/\s+/g, '_');
        const status = find(row, 'check status').toLowerCase().replace(/\s+/g, '_');
        importedRoles.add(role);
        imported.push({
          id: `pac_import_${Date.now()}_${i}`,
          role,
          module,
          submodule,
          document: find(row, 'document'),
          accessLevel: isAccessLevel(access) ? access : 'view',
          status: isCheckStatus(status) ? status : 'not_checked',
          note: find(row, 'note'),
          updatedAt: find(row, 'updated at') || new Date().toISOString(),
        });
      }

      if (imported.length === 0) throw new Error('No valid rows found. Required columns: Role, Module, Submodule.');
      onUpdateProject({
        ...project,
        customRoles: Array.from(importedRoles),
        permissionAccessChecks: [...imported, ...checks],
      });
      onNotify?.(
        pickLang(
          lang,
          `Imported ${imported.length} access record(s).`,
          `${imported.length}টি অ্যাক্সেস রেকর্ড ইমপোর্ট হয়েছে।`
        )
      );
    } catch (error) {
      onNotify?.(error instanceof Error ? error.message : 'Could not import CSV.');
    } finally {
      if (importRef.current) importRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-emerald-200/80 bg-white p-4 shadow-xs dark:border-emerald-900/60 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {pickLang(lang, 'Role Access Register', 'রোল অ্যাক্সেস রেজিস্টার')}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  'Create roles and track module, submodule, document and access-check evidence.',
                  'রোল তৈরি করুন এবং মডিউল, সাব-মডিউল, ডকুমেন্ট ও অ্যাক্সেস চেক নথিভুক্ত করুন।'
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">
              <Download className="h-3.5 w-3.5" />
              {pickLang(lang, 'Export Excel/CSV', 'Excel/CSV এক্সপোর্ট')}
            </button>
            <button type="button" onClick={() => importRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">
              <Upload className="h-3.5 w-3.5" />
              {pickLang(lang, 'Import CSV', 'CSV ইমপোর্ট')}
            </button>
            <input ref={importRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(event) => void importCsv(event.target.files?.[0])} />
            <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
              <Plus className="h-3.5 w-3.5" />
              {pickLang(lang, 'Add Access Record', 'অ্যাক্সেস রেকর্ড যোগ')}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <form onSubmit={addRole} className="flex items-center gap-2">
            <input value={roleName} onChange={(event) => setRoleName(event.target.value)} placeholder={pickLang(lang, 'New role name', 'নতুন রোলের নাম')} className="w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-950" />
            <button type="submit" className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900">
              {pickLang(lang, 'Add Role', 'রোল যোগ')}
            </button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {roles.map((role) => (
              editingRole === role ? (
                <span key={role} className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 px-2 py-1">
                  <input value={editedRoleName} onChange={(event) => setEditedRoleName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') renameRole(role); if (event.key === 'Escape') setEditingRole(null); }} autoFocus className="w-28 bg-transparent text-xs outline-none" />
                  <button type="button" onClick={() => renameRole(role)} className="text-emerald-600"><Pencil className="h-3 w-3" /></button>
                  <button type="button" onClick={() => setEditingRole(null)} className="text-slate-400"><X className="h-3 w-3" /></button>
                </span>
              ) : (
                <span key={role} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950">
                  <button type="button" onClick={() => setRoleFilter(roleFilter === role ? 'All' : role)} className="font-semibold">
                    {role}
                  </button>
                  <button type="button" onClick={() => { setEditingRole(role); setEditedRoleName(role); }} className="text-slate-400 hover:text-blue-600" title="Rename role"><Pencil className="h-3 w-3" /></button>
                  <button type="button" onClick={() => deleteRole(role)} className="text-slate-400 hover:text-rose-600" title="Delete role"><Trash2 className="h-3 w-3" /></button>
                </span>
              )
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: pickLang(lang, 'Records', 'রেকর্ড'), value: checks.length },
          { label: pickLang(lang, 'Roles', 'রোল'), value: roles.length },
          { label: pickLang(lang, 'Passed', 'পাস'), value: checks.filter((item) => item.status === 'passed').length },
          { label: pickLang(lang, 'Failed', 'ফেইল'), value: checks.filter((item) => item.status === 'failed').length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{stat.value}</p>
            <p className="text-[11px] text-slate-500">{stat.label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-2 lg:grid-cols-5">
        <label className="relative lg:col-span-2">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={pickLang(lang, 'Search role, module, document...', 'রোল, মডিউল, ডকুমেন্ট খুঁজুন...')} className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none dark:border-slate-700 dark:bg-slate-950" />
        </label>
        <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
          <option value="All">{pickLang(lang, 'All Roles', 'সব রোল')}</option>
          {roles.map((role) => <option key={role} value={role}>{role}</option>)}
        </select>
        <select value={moduleFilter} onChange={(event) => setModuleFilter(event.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
          <option value="All">{pickLang(lang, 'All Modules', 'সব মডিউল')}</option>
          {modules.map((module) => <option key={module} value={module}>{module}</option>)}
        </select>
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'All' | PermissionCheckStatus)} className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
          <option value="All">{pickLang(lang, 'All Status', 'সব স্ট্যাটাস')}</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{pickLang(lang, label.en, label.bn)}</option>)}
        </select>
      </div>

      {showForm && (
        <form onSubmit={submitForm} className="rounded-xl border border-emerald-200 bg-white p-4 shadow-xs dark:border-emerald-900 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold">{editingId ? pickLang(lang, 'Edit Access Record', 'অ্যাক্সেস রেকর্ড এডিট') : pickLang(lang, 'Create Access Record', 'নতুন অ্যাক্সেস রেকর্ড')}</h3>
            <button type="button" onClick={closeForm} className="text-slate-400"><X className="h-4 w-4" /></button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <input list="role-options" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })} required placeholder={pickLang(lang, 'Role', 'রোল')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            <datalist id="role-options">{roles.map((role) => <option key={role} value={role} />)}</datalist>
            <input value={form.module} onChange={(event) => setForm({ ...form, module: event.target.value })} required placeholder={pickLang(lang, 'Module', 'মডিউল')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            <input value={form.submodule} onChange={(event) => setForm({ ...form, submodule: event.target.value })} required placeholder={pickLang(lang, 'Submodule / Feature', 'সাব-মডিউল / ফিচার')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            <input value={form.document} onChange={(event) => setForm({ ...form, document: event.target.value })} placeholder={pickLang(lang, 'Document / Requirement', 'ডকুমেন্ট / রিকোয়ারমেন্ট')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            <select value={form.accessLevel} onChange={(event) => setForm({ ...form, accessLevel: event.target.value as PermissionAccessLevel })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
              {Object.entries(ACCESS_LABELS).map(([value, label]) => <option key={value} value={value}>{pickLang(lang, label.en, label.bn)}</option>)}
            </select>
            <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as PermissionCheckStatus })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
              {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{pickLang(lang, label.en, label.bn)}</option>)}
            </select>
            <textarea value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} rows={3} placeholder={pickLang(lang, 'Testing note / evidence', 'টেস্ট নোট / প্রমাণ')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2 lg:col-span-3 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={closeForm} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">{pickLang(lang, 'Cancel', 'বাতিল')}</button>
            <button type="submit" className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">{editingId ? pickLang(lang, 'Save Changes', 'পরিবর্তন সেভ') : pickLang(lang, 'Create Record', 'রেকর্ড তৈরি')}</button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-emerald-50/50 text-xs text-slate-500 dark:border-slate-800 dark:bg-emerald-950/20 dark:text-slate-400">
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Module</th>
                <th className="px-4 py-3">Submodule</th>
                <th className="px-4 py-3">Document</th>
                <th className="px-4 py-3">Access</th>
                <th className="px-4 py-3">Check</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs dark:divide-slate-800">
              {filteredChecks.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-semibold">{item.role}</td>
                  <td className="px-4 py-3">{item.module}</td>
                  <td className="px-4 py-3">{item.submodule}</td>
                  <td className="max-w-56 truncate px-4 py-3 text-slate-500">{item.document || '—'}</td>
                  <td className="px-4 py-3">{pickLang(lang, ACCESS_LABELS[item.accessLevel].en, ACCESS_LABELS[item.accessLevel].bn)}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-1 font-semibold ${item.status === 'passed' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : item.status === 'failed' ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' : item.status === 'needs_review' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                      {pickLang(lang, STATUS_LABELS[item.status].en, STATUS_LABELS[item.status].bn)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => setViewId(item.id)} className="rounded p-1.5 text-slate-400 hover:text-blue-600" title="View"><Eye className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => openEdit(item)} className="rounded p-1.5 text-slate-400 hover:text-emerald-600" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => deleteCheck(item)} className="rounded p-1.5 text-slate-400 hover:text-rose-600" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                  </td>
                </tr>
              ))}
              {filteredChecks.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    <FileSpreadsheet className="mx-auto mb-2 h-6 w-6" />
                    {pickLang(lang, 'No access records found.', 'কোনো অ্যাক্সেস রেকর্ড পাওয়া যায়নি।')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {viewedCheck && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold">{viewedCheck.role} · {viewedCheck.submodule}</h3>
                <p className="mt-1 text-xs text-slate-500">{viewedCheck.module}</p>
              </div>
              <button type="button" onClick={() => setViewId(null)} className="text-slate-400"><X className="h-4 w-4" /></button>
            </div>
            <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-[11px] text-slate-500">Document</dt><dd>{viewedCheck.document || '—'}</dd></div>
              <div><dt className="text-[11px] text-slate-500">Access</dt><dd>{pickLang(lang, ACCESS_LABELS[viewedCheck.accessLevel].en, ACCESS_LABELS[viewedCheck.accessLevel].bn)}</dd></div>
              <div><dt className="text-[11px] text-slate-500">Check Status</dt><dd>{pickLang(lang, STATUS_LABELS[viewedCheck.status].en, STATUS_LABELS[viewedCheck.status].bn)}</dd></div>
              <div><dt className="text-[11px] text-slate-500">Updated</dt><dd className="text-xs">{viewedCheck.updatedAt}</dd></div>
              <div className="sm:col-span-2"><dt className="text-[11px] text-slate-500">Note / Evidence</dt><dd className="whitespace-pre-wrap">{viewedCheck.note || '—'}</dd></div>
            </dl>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => { setViewId(null); openEdit(viewedCheck); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"><Pencil className="h-3.5 w-3.5" />{pickLang(lang, 'Edit', 'এডিট')}</button>
              <button type="button" onClick={() => setViewId(null)} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900">{pickLang(lang, 'Close', 'বন্ধ')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
