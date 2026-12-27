import type { Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { z } from 'zod';

import type { Application, ExpressFactory, Request, RequestHandler, Response } from '../shared/http-contracts.js';
import type { RequestOriginChecker } from '../security/request-security.js';
import { createTerminalAdmission } from '../terminal/socket-upgrade.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import { createBackendLogsHandler } from './backend-logs.js';
import { createFdaDaemonManager, type FdaDaemonManager, type FdaDaemonOptions } from './fda-daemon.js';
import { evaluateGlobalChatEditGuard, globalChatGuardRequestSchema } from './global-chat-guard.js';
import { PREVIEW_BRIDGE_ROUTE, PREVIEW_BRIDGE_SCRIPT } from './preview-bridge-client.js';
import { createPreviewReadHandler } from './preview-read.js';
import {
  createWorkspaceSyncHandler,
  resolvePreviewOriginFromEnv,
  type WorkspaceSyncOptions,
} from './workspace-sync.js';
import {
  APP_PREVIEW_PREFIX,
  createPreviewProxy,
  createPreviewTargetRegistry,
  normalizePreviewTargetEndpoint,
  resolveDefaultPreviewTargetFromEnv,
  type PreviewProxyOptions,
  type PreviewTargetEndpoint,
  type PreviewTargetInput,
  type PreviewTargetRegistry,
} from './preview-proxy.js';

export { resolveDefaultPreviewTargetFromEnv };

export interface AppStudioRouteDeps {
  express: Pick<ExpressFactory, 'json'>;
  fdaDaemon?: FdaDaemonManager | undefined;
  fdaDaemonOptions?: FdaDaemonOptions | undefined;
  previewTargets?: PreviewTargetRegistry | undefined;
  defaultPreviewTarget?: PreviewTargetInput | null | undefined;
  resolvePreviewTarget?: ((workspaceKey: string) => PreviewTargetInput | null | Promise<PreviewTargetInput | null>) | undefined;
  uiAuthController?: ReturnType<typeof createUiAuth> | null | undefined;
  tunnelAuthController?: ReturnType<typeof createTunnelAuth> | null | undefined;
  isRequestOriginAllowed?: RequestOriginChecker | undefined;
  rejectWebSocketUpgrade?: ((socket: Duplex, statusCode: number, reason: string) => void) | undefined;
  workspaceSyncOptions?: WorkspaceSyncOptions | undefined;
  previewOrigin?: string | null | undefined;
  backendLogPath?: string | undefined;
  logger?: Pick<Console, 'warn' | 'error'> | undefined;
}

export interface AppStudioRuntime {
  fdaDaemon: FdaDaemonManager;
  previewTargets: PreviewTargetRegistry;
  dispose: () => Promise<void>;
}

const previewTargetBodySchema = z.object({
  workspaceKey: z.string().min(1).max(128),
  port: z.number().int().min(1).max(65535),
  host: z.string().min(1).max(255).optional(),
  protocol: z.enum(['http', 'https']).optional(),
});

export const isAppStudioUncompressedPath = (pathname: string): boolean => {
  const pathOnly = pathname.split('?', 1)[0] ?? pathname;
  return pathOnly === '/api/fda'
    || pathOnly.startsWith('/api/fda/')
    || pathOnly === APP_PREVIEW_PREFIX
    || pathOnly.startsWith(`${APP_PREVIEW_PREFIX}/`);
};

export const isAppStudioRawBodyPath = (pathname: string): boolean =>
  isAppStudioUncompressedPath(pathname);

const buildHttpAuthorizer = (
  uiAuthController: AppStudioRouteDeps['uiAuthController'],
  tunnelAuthController: AppStudioRouteDeps['tunnelAuthController'],
): ((req: Request, res: Response) => Promise<boolean>) | undefined => {
  if (!uiAuthController && !tunnelAuthController) return undefined;
  return async (req: Request, res: Response) => {
    const scope = tunnelAuthController?.classifyRequestScope?.(req);
    if (scope === 'tunnel' || scope === 'unknown-public') {
      if (!tunnelAuthController) {
        res.status(401).json({ ok: false, code: 'unauthorized', error: 'Tunnel authentication required' });
        return false;
      }
      let admitted = false;
      await tunnelAuthController.requireTunnelSession(req, res, () => {
        admitted = true;
      });
      return admitted;
    }
    if (!uiAuthController) return true;
    let admitted = false;
    await uiAuthController.requireAuth(req, res, () => {
      admitted = true;
    });
    return admitted;
  };
};

const buildWsAuthorizer = (
  uiAuthController: AppStudioRouteDeps['uiAuthController'],
  tunnelAuthController: AppStudioRouteDeps['tunnelAuthController'],
  isRequestOriginAllowed: AppStudioRouteDeps['isRequestOriginAllowed'],
): PreviewProxyOptions['authorizePreviewUpgrade'] => {
  if (!uiAuthController && !tunnelAuthController && !isRequestOriginAllowed) return undefined;
  return createTerminalAdmission({
    uiAuthController: uiAuthController ?? null,
    tunnelAuthController: tunnelAuthController ?? undefined,
    isRequestOriginAllowed: isRequestOriginAllowed ?? (async () => false),
  });
};

export function registerAppStudioRoutes(
  app: Application,
  httpServer: Server,
  deps: AppStudioRouteDeps,
): AppStudioRuntime {
  const fdaDaemon = deps.fdaDaemon ?? createFdaDaemonManager(deps.fdaDaemonOptions);
  const previewTargets = deps.previewTargets ?? createPreviewTargetRegistry();
  const logger = deps.logger ?? console;
  const jsonParser = deps.express.json({ limit: '1mb' });

  let validatedDefaultTarget: PreviewTargetEndpoint | null = null;
  const rawDefaultTarget =
    deps.defaultPreviewTarget !== undefined
      ? deps.defaultPreviewTarget
      : resolveDefaultPreviewTargetFromEnv(process.env, logger);
  if (rawDefaultTarget) {
    try {
      validatedDefaultTarget = normalizePreviewTargetEndpoint(rawDefaultTarget);
    } catch (error) {
      logger.warn?.(
        '[app-studio] ignoring invalid default preview target:',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  const effectiveResolvePreviewTarget: PreviewProxyOptions['resolvePreviewTarget'] =
    deps.resolvePreviewTarget || validatedDefaultTarget
      ? async (workspaceKey) => {
          if (deps.resolvePreviewTarget) {
            const resolved = await deps.resolvePreviewTarget(workspaceKey);
            if (resolved) return resolved;
          }
          return validatedDefaultTarget;
        }
      : undefined;

  const httpAuthorizer = buildHttpAuthorizer(deps.uiAuthController, deps.tunnelAuthController);

  const previewProxy = createPreviewProxy({
    previewTargets,
    resolvePreviewTarget: effectiveResolvePreviewTarget,
    authorizePreviewRequest: httpAuthorizer,
    authorizePreviewUpgrade: buildWsAuthorizer(deps.uiAuthController, deps.tunnelAuthController, deps.isRequestOriginAllowed),
    rejectWebSocketUpgrade: deps.rejectWebSocketUpgrade,
    logger,
  });

  app.get(PREVIEW_BRIDGE_ROUTE, (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(PREVIEW_BRIDGE_SCRIPT);
  });

  app.use(APP_PREVIEW_PREFIX, (req, res) => {
    void previewProxy.handleHttpRequest(req, res);
  });

  app.use('/api/fda', (req, res) => {
    void fdaDaemon.proxyRequest(req, res);
  });

  const handleGlobalGuardCheck: RequestHandler = (req, res) => {
    const parsed = globalChatGuardRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        code: 'invalid_guard_request',
        error: parsed.error.issues[0]?.message ?? 'Invalid guard check payload',
      });
      return;
    }
    const paths = parsed.data.paths ?? parsed.data.candidatePaths ?? parsed.data.files ?? [];
    const prompt = parsed.data.prompt ?? parsed.data.message;
    const decision = evaluateGlobalChatEditGuard({
      paths,
      mode: parsed.data.mode,
      prompt,
    });
    res.status(200).json(decision);
  };

  app.post('/api/app-studio/guard-global-edit', jsonParser, handleGlobalGuardCheck);
  app.get(
    '/api/app-studio/backend-logs',
    createBackendLogsHandler({
      logPath: deps.backendLogPath,
      authorizeRequest: httpAuthorizer,
    }),
  );
  const requireHttpAuth: RequestHandler = (req, res, next) => {
    if (!httpAuthorizer) {
      next();
      return;
    }
    const runAuth = async () => {
      try {
        const allowed = await httpAuthorizer(req, res);
        if (allowed) next();
      } catch (error) {
        logger.warn?.(
          '[app-studio] http authorization failed:',
          error instanceof Error ? error.message : String(error),
        );
        if (!res.headersSent && !res.writableEnded) {
          res.status(401).json({ ok: false, code: 'unauthorized', error: 'Authentication required' });
        }
      }
    };
    void runAuth();
  };

  app.post(
    '/api/app-studio/preview/proxy-read',
    requireHttpAuth,
    jsonParser,
    createPreviewReadHandler({
      previewTargets,
      resolvePreviewTarget: effectiveResolvePreviewTarget,
      logger,
    }),
  );
  app.post(
    '/api/app-studio/workspace/sync',
    createWorkspaceSyncHandler({
      ...deps.workspaceSyncOptions,
      logger: deps.workspaceSyncOptions?.logger ?? logger,
    }),
  );

  const effectivePreviewOrigin =
    deps.previewOrigin !== undefined
      ? deps.previewOrigin
      : resolvePreviewOriginFromEnv(process.env, logger);

  app.get('/api/app-studio/preview/targets', (_req, res) => {
    res.status(200).json({
      targets: previewTargets.list(),
      defaultTarget: validatedDefaultTarget,
      previewOrigin: effectivePreviewOrigin,
    });
  });

  app.post('/api/app-studio/preview/targets', jsonParser, (req, res) => {
    const parsed = previewTargetBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        code: 'invalid_preview_target',
        error: parsed.error.issues[0]?.message ?? 'Invalid preview target payload',
      });
      return;
    }
    try {
      const target = previewTargets.register(parsed.data.workspaceKey, {
        port: parsed.data.port,
        host: parsed.data.host,
        protocol: parsed.data.protocol,
      });
      res.status(200).json({ ok: true, target });
    } catch (error) {
      res.status(400).json({
        ok: false,
        code: 'invalid_preview_target',
        error: error instanceof Error ? error.message : 'Invalid preview target',
      });
    }
  });

  app.delete('/api/app-studio/preview/targets/:workspaceKey', (req, res) => {
    const workspaceKey = req.params.workspaceKey ?? '';
    const removed = previewTargets.unregister(workspaceKey);
    res.status(200).json({ ok: true, removed });
  });

  httpServer.on('upgrade', previewProxy.handleUpgrade);

  const dispose = async (): Promise<void> => {
    httpServer.off('upgrade', previewProxy.handleUpgrade);
    previewTargets.clear();
    await fdaDaemon.stop();
  };

  return {
    fdaDaemon,
    previewTargets,
    dispose,
  };
}
