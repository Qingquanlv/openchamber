import React from 'react';
import { Icon } from '@/components/icon/Icon';
import {
  platformApi,
  type AdminApp,
  type AdminWorkspace,
  type PlatformUser,
} from '@/lib/app-studio/platformApi';
import { cn } from '@/lib/utils';

type AdminTab = 'users' | 'apps' | 'workspaces';

export interface AdminViewProps {
  currentUserId: string;
}

export const AdminView: React.FC<AdminViewProps> = ({ currentUserId }) => {
  const [tab, setTab] = React.useState<AdminTab>('users');
  const [users, setUsers] = React.useState<PlatformUser[]>([]);
  const [apps, setApps] = React.useState<AdminApp[]>([]);
  const [workspaces, setWorkspaces] = React.useState<AdminWorkspace[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const [newEmail, setNewEmail] = React.useState('');
  const [newName, setNewName] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [newMonthly, setNewMonthly] = React.useState('25');
  const [newDaily, setNewDaily] = React.useState('5');
  const [newSuperuser, setNewSuperuser] = React.useState(false);
  const [creatingUser, setCreatingUser] = React.useState(false);

  const [quotaDrafts, setQuotaDrafts] = React.useState<
    Record<string, { monthly: string; daily: string }>
  >({});

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, aRes, wRes] = await Promise.all([
        platformApi.adminListUsers(),
        platformApi.adminListApps(),
        platformApi.adminListWorkspaces(),
      ]);
      setUsers(uRes.data);
      setApps(aRes.data);
      setWorkspaces(wRes.data);
      setQuotaDrafts(
        Object.fromEntries(
          uRes.data.map((u) => [
            u.id,
            {
              monthly: String(u.monthly_budget_usd),
              daily: String(u.daily_limit_usd),
            },
          ]),
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateUser = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newEmail.trim() || newPassword.length < 8) return;
    setCreatingUser(true);
    setError(null);
    try {
      const created = await platformApi.adminCreateUser({
        email: newEmail.trim(),
        full_name: newName.trim() || null,
        password: newPassword,
        is_superuser: newSuperuser,
        monthly_budget_usd: Number(newMonthly) || 25,
        daily_limit_usd: Number(newDaily) || 5,
      });
      setUsers((prev) => [created, ...prev]);
      setQuotaDrafts((prev) => ({
        ...prev,
        [created.id]: {
          monthly: String(created.monthly_budget_usd),
          daily: String(created.daily_limit_usd),
        },
      }));
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      setNewSuperuser(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleSaveQuota = async (userId: string) => {
    const draft = quotaDrafts[userId];
    if (!draft) return;
    setBusyId(userId);
    setError(null);
    try {
      const updated = await platformApi.adminUpdateUser(userId, {
        monthly_budget_usd: Math.max(0, Number(draft.monthly) || 0),
        daily_limit_usd: Math.max(0, Number(draft.daily) || 0),
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update quota.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (target: PlatformUser) => {
    setBusyId(target.id);
    setError(null);
    try {
      const updated = await platformApi.adminUpdateUser(target.id, {
        is_active: !target.is_active,
      });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? updated : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    setBusyId(userId);
    setError(null);
    try {
      await platformApi.adminDeleteUser(userId);
      setUsers((prev) => prev.filter((u) => u.id !== userId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user.');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchiveApp = async (appId: string) => {
    setBusyId(appId);
    setError(null);
    try {
      await platformApi.adminArchiveApp(appId);
      setApps((prev) =>
        prev.map((item) =>
          item.id === appId
            ? { ...item, status: 'archived', workspace_status: 'stopped' }
            : item,
        ),
      );
      setWorkspaces((prev) =>
        prev.map((ws) => (ws.app_id === appId ? { ...ws, status: 'stopped' } : ws)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive app.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStopWorkspace = async (appId: string) => {
    setBusyId(appId);
    setError(null);
    try {
      const stopped = await platformApi.adminStopWorkspace(appId);
      setWorkspaces((prev) =>
        prev.map((ws) => (ws.app_id === appId ? { ...ws, status: stopped.status } : ws)),
      );
      setApps((prev) =>
        prev.map((item) =>
          item.id === appId ? { ...item, workspace_status: stopped.status } : item,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop workspace.');
    } finally {
      setBusyId(null);
    }
  };

  const runningCount = workspaces.filter((ws) => ws.status === 'running').length;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Admin</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Manage users, credit quotas, tenant apps, and running workspace containers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-foreground hover:bg-interactive-hover disabled:opacity-50"
        >
          <Icon name="refresh" className={cn('size-3.5', loading && 'animate-spin')} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex items-center gap-2 border-b border-[var(--interactive-border)] pb-2">
        {(
          [
            ['users', `Users & Quotas (${users.length})`],
            ['apps', `Apps (${apps.length})`],
            ['workspaces', `Workspaces (${runningCount} running / ${workspaces.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-medium',
              tab === key
                ? 'bg-interactive-selection text-interactive-selection-foreground'
                : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-background)] px-3 py-2 text-xs text-[var(--status-error)]"
        >
          {error}
        </div>
      ) : null}

      {tab === 'users' ? (
        <div className="flex flex-col gap-5">
          <form
            onSubmit={(e) => void handleCreateUser(e)}
            className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-4 sm:grid-cols-6"
          >
            <input
              type="email"
              required
              placeholder="Email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="rounded-lg border border-[var(--interactive-border)] bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-2"
            />
            <input
              type="text"
              placeholder="Full name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="rounded-lg border border-[var(--interactive-border)] bg-background px-2.5 py-1.5 text-xs text-foreground"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Password (8+)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="rounded-lg border border-[var(--interactive-border)] bg-background px-2.5 py-1.5 text-xs text-foreground"
            />
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                step="1"
                aria-label="Monthly budget USD"
                value={newMonthly}
                onChange={(e) => setNewMonthly(e.target.value)}
                className="w-full rounded-lg border border-[var(--interactive-border)] bg-background px-2 py-1.5 text-xs text-foreground"
              />
              <input
                type="number"
                min={0}
                step="1"
                aria-label="Daily limit USD"
                value={newDaily}
                onChange={(e) => setNewDaily(e.target.value)}
                className="w-full rounded-lg border border-[var(--interactive-border)] bg-background px-2 py-1.5 text-xs text-foreground"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={newSuperuser}
                  onChange={(e) => setNewSuperuser(e.target.checked)}
                />
                <span>Admin</span>
              </label>
              <button
                type="submit"
                disabled={creatingUser}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                Add user
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--interactive-border)] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">User</th>
                  <th className="px-3 py-2 font-medium">Role / Status</th>
                  <th className="px-3 py-2 font-medium">Monthly ($)</th>
                  <th className="px-3 py-2 font-medium">Daily ($)</th>
                  <th className="px-3 py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--interactive-border)]">
                {users.map((u) => {
                  const draft = quotaDrafts[u.id] ?? {
                    monthly: String(u.monthly_budget_usd),
                    daily: String(u.daily_limit_usd),
                  };
                  const isSelf = u.id === currentUserId;
                  return (
                    <tr key={u.id}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-foreground">{u.email}</div>
                        {u.full_name ? (
                          <div className="text-[11px] text-muted-foreground">{u.full_name}</div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {u.is_superuser ? 'Admin' : 'Member'} / {u.is_active ? 'Active' : 'Disabled'}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          step="1"
                          value={draft.monthly}
                          onChange={(e) =>
                            setQuotaDrafts((prev) => ({
                              ...prev,
                              [u.id]: { ...draft, monthly: e.target.value },
                            }))
                          }
                          className="w-20 rounded border border-[var(--interactive-border)] bg-background px-2 py-1 text-xs text-foreground"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          step="1"
                          value={draft.daily}
                          onChange={(e) =>
                            setQuotaDrafts((prev) => ({
                              ...prev,
                              [u.id]: { ...draft, daily: e.target.value },
                            }))
                          }
                          className="w-20 rounded border border-[var(--interactive-border)] bg-background px-2 py-1 text-xs text-foreground"
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => void handleSaveQuota(u.id)}
                            className="rounded border border-[var(--interactive-border)] px-2 py-1 text-xs hover:bg-interactive-hover disabled:opacity-50"
                          >
                            Save quota
                          </button>
                          <button
                            type="button"
                            disabled={busyId === u.id || isSelf}
                            onClick={() => void handleToggleActive(u)}
                            className="rounded border border-[var(--interactive-border)] px-2 py-1 text-xs hover:bg-interactive-hover disabled:opacity-50"
                          >
                            {u.is_active ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === u.id || isSelf}
                            onClick={() => void handleDeleteUser(u.id)}
                            className="rounded border border-[var(--status-error-border)] px-2 py-1 text-xs text-[var(--status-error)] hover:bg-[var(--status-error-background)] disabled:opacity-50"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'apps' ? (
        <div className="overflow-x-auto rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--interactive-border)] text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">App</th>
                <th className="px-3 py-2 font-medium">Owner</th>
                <th className="px-3 py-2 font-medium">Repo</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--interactive-border)]">
              {apps.map((item) => (
                <tr key={item.id}>
                  <td className="px-3 py-2 font-medium text-foreground">{item.name}</td>
                  <td className="px-3 py-2 text-muted-foreground">{item.owner_email}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                    {item.gitlab_path_with_namespace}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {item.status} / {item.workspace_status ?? 'none'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      disabled={busyId === item.id || item.status === 'archived'}
                      onClick={() => void handleArchiveApp(item.id)}
                      className="rounded border border-[var(--status-error-border)] px-2 py-1 text-xs text-[var(--status-error)] hover:bg-[var(--status-error-background)] disabled:opacity-50"
                    >
                      Archive
                    </button>
                  </td>
                </tr>
              ))}
              {apps.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                    No apps created yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'workspaces' ? (
        <div className="overflow-x-auto rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--interactive-border)] text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">App</th>
                <th className="px-3 py-2 font-medium">Owner</th>
                <th className="px-3 py-2 font-medium">Container</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--interactive-border)]">
              {workspaces.map((ws) => (
                <tr key={ws.id}>
                  <td className="px-3 py-2 font-medium text-foreground">{ws.app_name}</td>
                  <td className="px-3 py-2 text-muted-foreground">{ws.owner_email}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                    {ws.container_name}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{ws.status}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      disabled={busyId === ws.app_id || ws.status === 'stopped'}
                      onClick={() => void handleStopWorkspace(ws.app_id)}
                      className="rounded border border-[var(--interactive-border)] px-2 py-1 text-xs hover:bg-interactive-hover disabled:opacity-50"
                    >
                      Force stop
                    </button>
                  </td>
                </tr>
              ))}
              {workspaces.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                    No workspace containers yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
};
