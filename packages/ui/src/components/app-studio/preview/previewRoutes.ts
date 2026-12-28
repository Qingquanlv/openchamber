import type { FilesAPI } from '@/lib/api/files-api';
import { normalizeStudioRoutePath } from '@/lib/app-studio/appStudioUtils';

export type PreviewRouteSource = 'home' | 'detected' | 'live' | 'visited';

export interface PreviewRouteOption {
  path: string;
  label: string;
  source: PreviewRouteSource;
  roles?: readonly string[];
  roleLabel?: string;
}

const ROUTE_LABEL_BY_SEGMENT = new Map<string, string>([
  ['', '首页'],
  ['home', '首页'],
  ['index', '首页'],
  ['products', '商品列表'],
  ['product', '商品详情'],
  ['items', '列表'],
  ['cart', '购物车'],
  ['checkout', '结算'],
  ['orders', '订单'],
  ['order', '订单详情'],
  ['admin', '管理后台'],
  ['dashboard', '仪表盘'],
  ['settings', '设置'],
  ['profile', '个人中心'],
  ['account', '账户'],
  ['login', '登录'],
  ['signin', '登录'],
  ['register', '注册'],
  ['signup', '注册'],
  ['pricing', '价格'],
  ['about', '关于'],
  ['search', '搜索'],
  ['docs', '文档'],
]);

const PAGE_DIR_PATTERN =
  /(?:^|\/)(?:frontend\/)?(?:src\/)?(?:pages|routes|views|app)\/(.+)\.(?:tsx|jsx|ts|js|vue|svelte)$/i;

const IGNORED_FILE_BASENAMES = new Set([
  '_app',
  '_document',
  '_error',
  'layout',
  'loading',
  'error',
  'not-found',
  'template',
  'route',
  '__root',
  '404',
]);

const ROUTER_CONFIG_CANDIDATES = [
  'src/App.tsx',
  'src/App.jsx',
  'src/router.tsx',
  'src/router.ts',
  'src/routes.tsx',
  'src/routes.ts',
  'src/router/index.ts',
  'src/router/index.tsx',
  'frontend/src/App.tsx',
  'frontend/src/App.jsx',
  'frontend/src/router.tsx',
  'frontend/src/router/index.ts',
];

export const normalizeRoutePath = normalizeStudioRoutePath;

function camelOrPascalToKebab(value: string): string {
  return value
    .replace(/Page$/i, '')
    .replace(/View$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/_/g, '-')
    .toLowerCase();
}

export function deriveRouteLabel(path: string, explicitLabel?: string): string {
  const cleanExplicit = (explicitLabel ?? '').replace(/\s+/g, ' ').trim();
  if (cleanExplicit && cleanExplicit !== path) {
    return cleanExplicit.slice(0, 32);
  }
  const pathname = normalizeRoutePath(path).split(/[?#]/, 1)[0] ?? '/';
  if (pathname === '/') return '首页';
  const segments = pathname.split('/').filter(Boolean);
  const lastStatic = [...segments].reverse().find((seg) => !seg.startsWith(':') && !seg.startsWith('$'));
  const normalizedSegment = (lastStatic ?? segments[0] ?? '').toLowerCase();
  const mapped = ROUTE_LABEL_BY_SEGMENT.get(normalizedSegment);
  if (mapped) return mapped;
  return normalizedSegment
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ') || pathname;
}

export function extractRoutesFromFilePaths(paths: readonly string[]): PreviewRouteOption[] {
  const results: PreviewRouteOption[] = [];
  const seen = new Set<string>();

  for (const rawPath of paths) {
    const normalizedFile = rawPath.replace(/\\/g, '/');
    if (
      normalizedFile.includes('node_modules/') ||
      normalizedFile.includes('.test.') ||
      normalizedFile.includes('.spec.') ||
      normalizedFile.includes('__tests__/')
    ) {
      continue;
    }

    const match = PAGE_DIR_PATTERN.exec(normalizedFile);
    if (!match?.[1]) continue;

    const rawSegments = match[1].split('/').filter(Boolean);
    if (rawSegments.length === 0) continue;

    const lastSegment = rawSegments[rawSegments.length - 1] ?? '';
    const lowerLast = lastSegment.toLowerCase();
    if (IGNORED_FILE_BASENAMES.has(lowerLast) || lowerLast.startsWith('_')) {
      continue;
    }

    const routeSegments: string[] = [];
    for (let i = 0; i < rawSegments.length; i += 1) {
      const seg = rawSegments[i] ?? '';
      if ((seg.startsWith('(') && seg.endsWith(')')) || seg.startsWith('_')) continue;
      if (i === rawSegments.length - 1 && (seg.toLowerCase() === 'index' || seg.toLowerCase() === 'page')) {
        continue;
      }
      if (seg.startsWith('[') && seg.endsWith(']')) {
        const param = seg.slice(1, -1).replace(/^\.\.\./, '');
        if (param) routeSegments.push(`:${param}`);
        continue;
      }
      if (seg.startsWith('$') && seg.length > 1) {
        routeSegments.push(`:${seg.slice(1)}`);
        continue;
      }
      const slug = camelOrPascalToKebab(seg);
      if (slug && slug !== 'home' && slug !== 'index') {
        routeSegments.push(slug);
      }
    }

    const routePath = normalizeRoutePath(`/${routeSegments.join('/')}`);
    if (seen.has(routePath)) continue;
    seen.add(routePath);
    results.push({
      path: routePath,
      label: deriveRouteLabel(routePath),
      source: routePath === '/' ? 'home' : 'detected',
    });
  }

  return results;
}

export function extractRoutesFromRouterSource(source: string): PreviewRouteOption[] {
  if (!source) return [];
  const results: PreviewRouteOption[] = [];
  const seen = new Set<string>();
  const patterns = [
    /<Route\b[^>]*\bpath\s*=\s*["'`]([^"'`]+)["'`]/g,
    /\bpath\s*:\s*["'`]([^"'`]+)["'`]/g,
    /\bcreateFileRoute\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g,
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const candidate = match[1]?.trim();
      if (!candidate || candidate === '*' || candidate.includes('*')) continue;
      if (!candidate.startsWith('/')) continue;
      if (candidate.startsWith('/api/') || candidate.startsWith('/__')) continue;
      const normalized = normalizeRoutePath(candidate);
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      results.push({
        path: normalized,
        label: deriveRouteLabel(normalized),
        source: normalized === '/' ? 'home' : 'detected',
      });
    }
  }

  return results;
}

export function mergePreviewRouteOptions(groups: {
  detected?: readonly PreviewRouteOption[];
  live?: readonly PreviewRouteOption[];
  visited?: readonly string[];
  currentPath?: string;
}): PreviewRouteOption[] {
  const byPath = new Map<string, PreviewRouteOption>();

  const upsert = (option: PreviewRouteOption) => {
    const path = normalizeRoutePath(option.path);
    const existing = byPath.get(path);
    if (!existing) {
      byPath.set(path, { ...option, path, label: deriveRouteLabel(path, option.label) });
      return;
    }
    const nextRoles = existing.roles?.length ? existing.roles : option.roles;
    const nextRoleLabel = existing.roleLabel || option.roleLabel;
    if (option.source === 'live' && option.label && option.label !== path) {
      byPath.set(path, {
        ...existing,
        label: deriveRouteLabel(path, option.label),
        roles: nextRoles,
        roleLabel: nextRoleLabel,
      });
    } else if (nextRoles !== existing.roles || nextRoleLabel !== existing.roleLabel) {
      byPath.set(path, { ...existing, roles: nextRoles, roleLabel: nextRoleLabel });
    }
  };

  upsert({ path: '/', label: '首页', source: 'home' });

  for (const item of groups.detected ?? []) {
    upsert(item);
  }
  for (const item of groups.live ?? []) {
    upsert(item);
  }
  for (const visitedPath of groups.visited ?? []) {
    if (!visitedPath.trim()) continue;
    upsert({
      path: visitedPath,
      label: deriveRouteLabel(visitedPath),
      source: normalizeRoutePath(visitedPath) === '/' ? 'home' : 'visited',
    });
  }
  if (groups.currentPath && groups.currentPath.trim()) {
    const currentNormalized = normalizeRoutePath(groups.currentPath);
    upsert({
      path: currentNormalized,
      label: deriveRouteLabel(currentNormalized),
      source: currentNormalized === '/' ? 'home' : 'visited',
    });
  }

  return Array.from(byPath.values()).sort((left, right) => {
    if (left.path === '/') return -1;
    if (right.path === '/') return 1;
    return left.path.localeCompare(right.path);
  });
}

export function toWorkspaceRelativePath(targetDirectory: string, rawPath: string): string {
  const normRoot = targetDirectory.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  const normPath = rawPath.trim().replace(/\\/g, '/');
  if (normRoot && normPath.startsWith(`${normRoot}/`)) {
    return normPath.slice(normRoot.length + 1);
  }
  return normPath.replace(/^(?:\.\/)+/, '');
}

export async function discoverWorkspacePreviewRoutes(
  filesApi: FilesAPI | undefined,
  targetDirectory: string | null,
  signal?: AbortSignal,
): Promise<PreviewRouteOption[]> {
  if (!filesApi || !targetDirectory) return [];
  const discovered: PreviewRouteOption[] = [];

  try {
    const searchResults = await filesApi.search({
      directory: targetDirectory,
      query: '',
      maxResults: 200,
      respectGitignore: true,
      signal,
    });
    if (signal?.aborted) return [];
    const relativePaths = searchResults
      .map((item) => {
        const candidate = item.preview?.[0]?.trim() || item.path;
        return toWorkspaceRelativePath(targetDirectory, candidate);
      })
      .filter((rel) => Boolean(rel) && !rel.startsWith('/'));
    discovered.push(...extractRoutesFromFilePaths(relativePaths));

    if (filesApi.readFile) {
      const normalizedSet = new Set(relativePaths);
      const routerFiles = ROUTER_CONFIG_CANDIDATES.filter((candidate) =>
        normalizedSet.has(candidate),
      ).slice(0, 3);

      for (const relPath of routerFiles) {
        if (signal?.aborted) return [];
        const fullPath =
          targetDirectory === '/' ? `/${relPath}` : `${targetDirectory.replace(/\/+$/, '')}/${relPath}`;
        try {
          const read = await filesApi.readFile(fullPath, { directory: targetDirectory, optional: true });
          discovered.push(...extractRoutesFromRouterSource(read.content));
        } catch {
          void 0;
        }
      }
    }
  } catch {
    return [];
  }

  return mergePreviewRouteOptions({ detected: discovered });
}
