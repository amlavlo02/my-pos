import { useCallback, useEffect, useState } from 'react';
import { Cloud, Download, Plus, Shield, Upload } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import type { LanguageCode } from '../types';
import { apiRequest } from '../utils/apiClient';
import { auth, db, handleFirestoreError, OperationType, signInWithGoogle, signOutFirebase } from '../firebase';

interface UserRow {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role_id: number;
  role_name: string;
  status: 'active' | 'inactive';
  last_login: string | null;
}

interface RoleRow {
  id: number;
  name: string;
  description: string;
  permissionIds: number[];
}

interface PermissionRow {
  id: number;
  module: string;
  action: string;
}

export function AdminAndSettingsModule({
  activeTabInitial,
  settings,
  onSettingsUpdated,
}: {
  activeTabInitial: 'users' | 'settings' | 'backup';
  settings: Record<string, string>;
  onSettingsUpdated: () => Promise<void>;
}) {
  const [tab, setTab] = useState<'users' | 'settings' | 'backup'>(activeTabInitial);
  useEffect(() => {
    setTab(activeTabInitial);
  }, [activeTabInitial]);

  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [permissions, setPermissions] = useState<PermissionRow[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<number>(0);
  const [auditLogs, setAuditLogs] = useState<Array<{ id: number; username: string; module: string; action: string; details: string; created_at: string }>>([]);
  const [errorLogs, setErrorLogs] = useState<Array<{ id: number; route: string; message: string; created_at: string }>>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // User modal
  const [showUserModal, setShowUserModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRoleId, setNewRoleId] = useState<number>(0);

  // Settings form
  const [formSettings, setFormSettings] = useState<Record<string, string>>(settings);
  useEffect(() => {
    setFormSettings(settings);
  }, [settings]);

  // Firebase Auth state for Cloud Backup Sync
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(auth.currentUser);
  useEffect(() => {
    return onAuthStateChanged(auth, (u) => setFbUser(u));
  }, []);

  const loadAdminData = useCallback(async () => {
    try {
      const [uRes, rRes, aRes, eRes] = await Promise.all([
        apiRequest<{ users: UserRow[] }>('/api/users'),
        apiRequest<{ roles: RoleRow[]; permissions: PermissionRow[] }>('/api/roles'),
        apiRequest<{ logs: Array<{ id: number; username: string; module: string; action: string; details: string; created_at: string }> }>('/api/audit-logs'),
        apiRequest<{ logs: Array<{ id: number; route: string; message: string; created_at: string }> }>('/api/error-logs'),
      ]);
      setUsers(uRes.users);
      setRoles(rRes.roles);
      setPermissions(rRes.permissions);
      setAuditLogs(aRes.logs);
      setErrorLogs(eRes.logs);
      if (rRes.roles.length > 0) {
        setSelectedRoleId((prev) => prev || rRes.roles[1]?.id || rRes.roles[0].id);
        setNewRoleId((prev) => prev || rRes.roles[3]?.id || rRes.roles[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin data.');
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const activeRole = roles.find((r) => r.id === selectedRoleId);
  const modules = Array.from(new Set(permissions.map((p) => p.module)));
  const actions = ['view', 'add', 'edit', 'delete', 'approve', 'print', 'export', 'configure'];

  const toggleRolePermission = async (permId: number) => {
    if (!activeRole || activeRole.name === 'Super Admin') return;
    const exists = activeRole.permissionIds.includes(permId);
    const updated = exists ? activeRole.permissionIds.filter((id) => id !== permId) : [...activeRole.permissionIds, permId];
    await apiRequest(`/api/roles/${activeRole.id}/permissions`, {
      method: 'PUT',
      body: JSON.stringify({ permissionIds: updated }),
    });
    await loadAdminData();
  };

  const handleDownloadBackup = async () => {
    try {
      const data = await apiRequest<Record<string, unknown>>('/api/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `alphapos_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Full database backup JSON downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const handleRestoreFile = async (file: File) => {
    setError('');
    setNotice('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { tables: Record<string, unknown[]> };
      await apiRequest('/api/restore', {
        method: 'POST',
        body: JSON.stringify({ tables: parsed.tables }),
      });
      await onSettingsUpdated();
      await loadAdminData();
      setNotice('Database restored successfully from backup snapshot.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const handleCloudSyncBackup = async () => {
    if (!fbUser) return;
    setError('');
    setNotice('');
    try {
      const dash = await apiRequest<{ metrics: { totalSales: number; totalProducts: number; totalCustomers: number } }>('/api/dashboard');
      const backupId = `snap_${Date.now()}`;
      const path = `cloudBackups/${backupId}`;
      try {
        await setDoc(doc(db, 'cloudBackups', backupId), {
          ownerId: fbUser.uid,
          businessName: formSettings.business_name || 'Alpha Retail & Distribution',
          totalSales: Number(dash.metrics.totalSales || 0),
          totalProducts: Number(dash.metrics.totalProducts || 0),
          totalCustomers: Number(dash.metrics.totalCustomers || 0),
          checksum: `sha_${Date.now().toString(16)}`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, path);
      }
      setNotice(`Cloud snapshot synced to Firestore (${backupId}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cloud sync failed.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button type="button" onClick={() => setTab('users')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'users' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Users & RBAC Permissions
          </button>
          <button type="button" onClick={() => setTab('settings')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'settings' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Business Settings
          </button>
          <button type="button" onClick={() => setTab('backup')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'backup' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Backup, Restore & Audit Logs
          </button>
        </div>

        {tab === 'users' && (
          <button type="button" onClick={() => setShowUserModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg">
            <Plus className="w-3.5 h-3.5" />
            Add User Account
          </button>
        )}
      </div>

      {error && <div role="alert" className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">{error}</div>}
      {notice && <div className="p-3 text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg">{notice}</div>}

      {tab === 'users' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">User Accounts</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4 font-semibold">Username</th>
                    <th className="py-2.5 px-4 font-semibold">Full Name</th>
                    <th className="py-2.5 px-4 font-semibold">Email</th>
                    <th className="py-2.5 px-4 font-semibold">Role</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">{u.username}</td>
                      <td className="py-2.5 px-4 text-slate-800">{u.full_name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{u.email}</td>
                      <td className="py-2.5 px-4 font-medium text-emerald-800">{u.role_name}</td>
                      <td className="py-2.5 px-4 capitalize">{u.status}</td>
                      <td className="py-2.5 px-4 text-right">
                        {u.role_name !== 'Super Admin' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/users/${u.id}`, {
                                method: 'PUT',
                                body: JSON.stringify({ status: u.status === 'active' ? 'inactive' : 'active' }),
                              });
                              await loadAdminData();
                            }}
                            className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                          >
                            {u.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-emerald-700" />
                Role-Based Access Control (RBAC) Matrix
              </h3>
              <select
                aria-label="Select role to configure permissions"
                value={selectedRoleId}
                onChange={(e) => setSelectedRoleId(Number(e.target.value))}
                className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3 font-semibold">Module</th>
                    {actions.map((a) => (
                      <th key={a} className="py-2 px-2 font-semibold text-center capitalize">{a}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {modules.map((mod) => (
                    <tr key={mod}>
                      <td className="py-2 px-3 font-medium capitalize text-slate-800">{mod.replace('_', ' ')}</td>
                      {actions.map((act) => {
                        const perm = permissions.find((p) => p.module === mod && p.action === act);
                        const checked = perm ? activeRole?.permissionIds.includes(perm.id) : false;
                        return (
                          <td key={act} className="py-2 px-2 text-center">
                            {perm && (
                              <input
                                type="checkbox"
                                checked={Boolean(checked)}
                                disabled={activeRole?.name === 'Super Admin'}
                                onChange={() => void toggleRolePermission(perm.id)}
                              />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiRequest('/api/settings', { method: 'PUT', body: JSON.stringify({ settings: formSettings }) });
            await onSettingsUpdated();
            setNotice('Business configuration saved.');
          }}
          className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl space-y-4 text-xs"
        >
          <h3 className="text-base font-bold text-slate-900">Business & Localization Configuration</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Business Name</label>
              <input value={formSettings.business_name || ''} onChange={(e) => setFormSettings({ ...formSettings, business_name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Business Phone</label>
              <input value={formSettings.business_phone || ''} onChange={(e) => setFormSettings({ ...formSettings, business_phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Business Address</label>
              <input value={formSettings.business_address || ''} onChange={(e) => setFormSettings({ ...formSettings, business_address: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Currency Symbol</label>
              <input value={formSettings.currency_symbol || '৳'} onChange={(e) => setFormSettings({ ...formSettings, currency_symbol: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Currency Code</label>
              <input value={formSettings.currency_code || 'BDT'} onChange={(e) => setFormSettings({ ...formSettings, currency_code: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Date Format</label>
              <select value={formSettings.date_format || 'DD/MM/YYYY'} onChange={(e) => setFormSettings({ ...formSettings, date_format: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Interface Language</label>
              <select value={(formSettings.language as LanguageCode) || 'en'} onChange={(e) => setFormSettings({ ...formSettings, language: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                <option value="en">English (EN)</option>
                <option value="bn">বাংলা (Bangla)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Default VAT / Tax (%)</label>
              <input type="number" step="0.5" value={formSettings.default_tax_rate || '5'} onChange={(e) => setFormSettings({ ...formSettings, default_tax_rate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Business Logo</label>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 rounded-lg cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload Logo
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    const dataUrl = await new Promise<string>((res) => {
                      reader.onload = () => res(String(reader.result));
                      reader.readAsDataURL(file);
                    });
                    const up = await apiRequest<{ url: string }>('/api/upload-image', { method: 'POST', body: JSON.stringify({ dataUrl }) });
                    setFormSettings({ ...formSettings, business_logo: up.url });
                  }}
                />
              </label>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Invoice Footer Note</label>
              <textarea rows={2} value={formSettings.invoice_footer || ''} onChange={(e) => setFormSettings({ ...formSettings, invoice_footer: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
          </div>
          <button type="submit" className="px-5 py-2.5 font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800">
            Save Configuration
          </button>
        </form>
      )}

      {tab === 'backup' && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Relational Database Backup & Restore</h3>
              <p className="text-slate-600">Export all relational tables to a portable JSON archive or restore from an existing backup file.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void handleDownloadBackup()} className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">
                  <Download className="w-3.5 h-3.5" />
                  Download Full Backup
                </button>
                <label className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50">
                  <Upload className="w-3.5 h-3.5" />
                  Restore From Backup
                  <input
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleRestoreFile(f);
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><Cloud className="w-4 h-4 text-emerald-700" /> Firebase Cloud Backup Sync</h3>
              <p className="text-slate-600">
                {fbUser
                  ? `Connected as ${fbUser.email || fbUser.uid}. Sync compact operational summaries to Firestore.`
                  : 'Sign in with Google to synchronize store operational snapshots to Firebase Firestore.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {!fbUser ? (
                  <button type="button" onClick={() => void signInWithGoogle()} className="px-4 py-2 font-semibold bg-slate-900 text-white rounded-lg">
                    Sign in with Google
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={() => void handleCloudSyncBackup()} className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">
                      Sync Snapshot to Firestore
                    </button>
                    <button type="button" onClick={() => void signOutFirebase()} className="px-4 py-2 border border-slate-300 rounded-lg">
                      Disconnect Google
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">Security Audit Logs</div>
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-4 font-semibold">Timestamp</th>
                    <th className="py-2 px-4 font-semibold">User</th>
                    <th className="py-2 px-4 font-semibold">Module / Action</th>
                    <th className="py-2 px-4 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 px-4 font-mono-num text-slate-500">{l.created_at}</td>
                      <td className="py-2 px-4 font-medium">{l.username}</td>
                      <td className="py-2 px-4 font-mono-num">{l.module}:{l.action}</td>
                      <td className="py-2 px-4 text-slate-600">{l.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {errorLogs.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">Server Error Logs</div>
              <div className="p-4 space-y-2 max-h-48 overflow-y-auto">
                {errorLogs.map((e) => (
                  <div key={e.id} className="text-xs font-mono-num text-red-700 border-b border-slate-100 pb-1">
                    [{e.created_at}] {e.route}: {e.message}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {showUserModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest('/api/users', {
                method: 'POST',
                body: JSON.stringify({
                  username: newUsername,
                  email: newEmail,
                  fullName: newFullName,
                  password: newPassword,
                  roleId: newRoleId,
                }),
              });
              setShowUserModal(false);
              setNewUsername('');
              setNewEmail('');
              setNewFullName('');
              setNewPassword('');
              await loadAdminData();
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs"
          >
            <h3 className="text-base font-bold text-slate-900">Create Staff User Account</h3>
            <input required placeholder="Full Name *" value={newFullName} onChange={(e) => setNewFullName(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input required placeholder="Username *" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input required type="email" placeholder="Email *" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input required type="password" minLength={6} placeholder="Password (min 6 chars) *" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <select value={newRoleId} onChange={(e) => setNewRoleId(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowUserModal(false)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Create User</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
