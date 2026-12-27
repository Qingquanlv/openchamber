export type BadgeTone = 'success' | 'error' | 'info' | 'warning' | 'neutral';

export const statusText = {
  success: 'text-[var(--status-success-text)]',
  error: 'text-[var(--status-error-text)]',
  info: 'text-[var(--status-info-text)]',
  warning: 'text-[var(--status-warning-text)]',
  neutral: 'text-muted-foreground',
};

export const statusFill = {
  success: 'bg-[color-mix(in_srgb,var(--status-success)_10%,transparent)]',
  error: 'bg-[color-mix(in_srgb,var(--status-error)_9%,transparent)]',
  info: 'bg-[color-mix(in_srgb,var(--status-info)_10%,transparent)]',
  warning: 'bg-[color-mix(in_srgb,var(--status-warning)_11%,transparent)]',
  neutral: 'bg-muted',
};

export function studioBadge(tone: BadgeTone) {
  return {
    className: `${statusFill[tone]} ${statusText[tone]}`,
    dotClassName: 'bg-current',
  };
}

export function httpMethodBadgeTone(method: string): BadgeTone {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'success';
    case 'POST':
      return 'info';
    case 'PUT':
    case 'PATCH':
      return 'warning';
    case 'DELETE':
      return 'error';
    case 'HEAD':
    case 'OPTIONS':
    default:
      return 'neutral';
  }
}
