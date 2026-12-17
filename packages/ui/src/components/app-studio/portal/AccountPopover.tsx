import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import type { AccountCredits, PlatformUser } from '@/lib/app-studio/platformApi';
import { useI18n, type Locale } from '@/lib/i18n';
import type { ThemeMode } from '@/types/theme';

export interface AccountPopoverProps {
  user: PlatformUser;
  credits: AccountCredits | null;
  onSignOut: () => void;
  onClose: () => void;
}

function formatCreditValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

function computeProgressPercent(used: number, limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 0;
  return Math.max(0, Math.min(100, (used / limit) * 100));
}

function formatRenewalDate(renewsAt?: string | null): string | null {
  if (!renewsAt) return null;
  const parsed = new Date(renewsAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

const THEME_MODES: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

export const AccountPopover: React.FC<AccountPopoverProps> = ({
  user,
  credits,
  onSignOut,
  onClose,
}) => {
  const themeSystem = useOptionalThemeSystem();
  const { locale, locales, setLocale, label } = useI18n();
  const [preferencesOpen, setPreferencesOpen] = React.useState(false);

  const monthlySpend = credits?.monthly_spend_usd ?? 0;
  const monthlyBudget = credits?.monthly_budget_usd ?? 0;
  const dailySpend = credits?.daily_spend_usd ?? 0;
  const dailyLimit = credits?.daily_limit_usd ?? 0;
  const renewalLabel = formatRenewalDate(credits?.renews_at);
  const monthlyPercent = computeProgressPercent(monthlySpend, monthlyBudget);
  const dailyPercent = computeProgressPercent(dailySpend, dailyLimit);

  return (
    <div
      role="dialog"
      aria-label="Account menu"
      data-portal-account-popover="true"
      className="absolute bottom-full start-0 z-40 mb-2 w-72 rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-3 text-foreground shadow-lg"
    >
      <div className="mb-3 flex items-center justify-between border-b border-[var(--interactive-border)] pb-2.5">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-foreground">
            {user.full_name?.trim() || 'Workspace'}
          </div>
          <div className="truncate text-[11px] text-muted-foreground">{user.email}</div>
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="Close account menu"
          onClick={onClose}
          className="size-6 shrink-0"
        >
          <Icon name="close" className="size-3.5" />
        </Button>
      </div>

      <section
        aria-label="Credits"
        className="mb-3 rounded-lg border border-[var(--interactive-border)] bg-background p-2.5"
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-foreground">Credits</span>
          {renewalLabel ? (
            <span className="text-[11px] text-muted-foreground">Renews at {renewalLabel}</span>
          ) : null}
        </div>

        <div className="mb-2.5 flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">Monthly credits</span>
            <span className="font-medium text-foreground">
              {formatCreditValue(monthlySpend)} / {formatCreditValue(monthlyBudget)}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Monthly credits"
            aria-valuenow={monthlySpend}
            aria-valuemin={0}
            aria-valuemax={monthlyBudget}
            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]"
          >
            <div
              className="h-full rounded-full bg-[var(--primary-base)]"
              style={{ width: `${monthlyPercent}%` }}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">Daily limit</span>
            <span className="font-medium text-foreground">
              {formatCreditValue(dailySpend)} / {formatCreditValue(dailyLimit)}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Daily limit"
            aria-valuenow={dailySpend}
            aria-valuemin={0}
            aria-valuemax={dailyLimit}
            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]"
          >
            <div
              className="h-full rounded-full bg-[var(--status-info)]"
              style={{ width: `${dailyPercent}%` }}
            />
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-1">
        <button
          type="button"
          aria-expanded={preferencesOpen}
          onClick={() => setPreferencesOpen((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-start text-xs font-medium text-foreground hover:bg-interactive-hover"
        >
          <span className="inline-flex items-center gap-2">
            <Icon name="settings-3" className="size-3.5 text-muted-foreground" />
            <span>Preferences</span>
          </span>
          <Icon
            name={preferencesOpen ? 'arrow-up-s' : 'arrow-down-s'}
            className="size-3.5 text-muted-foreground"
          />
        </button>

        {preferencesOpen ? (
          <div className="mb-1 flex flex-col gap-2.5 rounded-lg border border-[var(--interactive-border)] bg-background p-2.5">
            {themeSystem ? (
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-muted-foreground">Theme</span>
                <div className="grid grid-cols-3 gap-1">
                  {THEME_MODES.map((mode) => {
                    const active = themeSystem.themeMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => themeSystem.setThemeMode(mode.id)}
                        className={
                          active
                            ? 'rounded-md bg-interactive-selection px-2 py-1 text-[11px] font-medium text-interactive-selection-foreground'
                            : 'rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-interactive-hover hover:text-foreground'
                        }
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-muted-foreground">Language</span>
              <select
                value={locale}
                onChange={(event) => {
                  const next = locales.find((item) => item === event.target.value);
                  if (next) setLocale(next satisfies Locale);
                }}
                className="h-7 rounded-md border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-2 text-xs text-foreground"
              >
                {locales.map((item) => (
                  <option key={item} value={item}>
                    {label(item)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        <button
          type="button"
          onClick={onSignOut}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-xs font-medium text-[var(--status-error-text)] hover:bg-interactive-hover"
        >
          <Icon name="arrow-go-back" className="size-3.5" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );
};
