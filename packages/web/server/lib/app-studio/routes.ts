import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { z } from 'zod';

import type { Application, ExpressFactory, Request, RequestHandler, Response } from '../shared/http-contracts.js';
import type { RequestOriginChecker } from '../security/request-security.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import { createUpgradeAuthorizer } from '../upstreams/sockets.js';
import { createFdaDaemonManager, type FdaDaemonManager, type FdaDaemonOptions } from './fda-daemon.js';
import { evaluateGlobalChatEditGuard, globalChatGuardRequestSchema } from './global-chat-guard.js';
import { PREVIEW_BRIDGE_ROUTE, PREVIEW_BRIDGE_SCRIPT } from './preview-bridge-client.js';
import {
  APP_PREVIEW_PREFIX,
  createPreviewProxy,
  createPreviewTargetRegistry,
  type PreviewTargetInput,
  type PreviewTargetRegistry,
} from './preview-proxy.js';

export interface AppStudioRouteDeps {
  express: Pick<ExpressFactory, 'json'>;
  fdaDaemon?: FdaDaemonManager | undefined;
  fdaDaemonOptions?: FdaDaemonOptions | undefined;
  previewTargets?: PreviewTargetRegistry | undefined;
  resolvePreviewTarget?: ((workspaceKey: string) => PreviewTargetInput | null | Promise<PreviewTargetInput | null>) | undefined;
  uiAuthController?: ReturnType<typeof createUiAuth> | null | undefined;
  tunnelAuthController?: ReturnType<typeof createTunnelAuth> | null | undefined;
  isRequestOriginAllowed?: RequestOriginChecker | undefined;
  rejectWebSocketUpgrade?: ((socket: Duplex, statusCode: number, reason: string) => void) | undefined;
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
      const hasSession = Boolean(tunnelAuthController?.getTunnelSessionFromRequest?.(req));
      if (!hasSession) {
        res.status(401).json({ ok: false, code: 'unauthorized', error: 'Tunnel authentication required' });
        return false;
      }
      return true;
    }
    if (!uiAuthController?.enabled) return true;
    const context = await uiAuthController.resolveAuthContext(req, res, { allowUrlToken: false });
    if (!context) {
      res.status(401).json({ ok: false, code: 'unauthorized', error: 'UI authentication required' });
      return false;
    }
    return true;
  };
};

const buildWsAuthorizer = (
  uiAuthController: AppStudioRouteDeps['uiAuthController'],
  isRequestOriginAllowed: AppStudioRouteDeps['isRequestOriginAllowed'],
): ((req: IncomingMessage) => Promise<{ ok: true } | { ok: false; status: number; reason: string }>) | undefined => {
  if (!isRequestOriginAllowed) return undefined;
  const authorize = createUpgradeAuthorizer({
    uiAuthController: uiAuthController ?? null,
    isRequestOriginAllowed,
  });
  return async (req: IncomingMessage) => {
    const failure = await authorize(req, APP_PREVIEW_PREFIX);
    if (!failure) return { ok: true };
    return { ok: false, status: failure.status, reason: failure.message };
  };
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

  const previewProxy = createPreviewProxy({
    previewTargets,
    resolvePreviewTarget: deps.resolvePreviewTarget,
    authorizePreviewRequest: buildHttpAuthorizer(deps.uiAuthController, deps.tunnelAuthController),
    authorizePreviewUpgrade: buildWsAuthorizer(deps.uiAuthController, deps.isRequestOriginAllowed),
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

  app.post('/api/app-studio/global-guard/check', jsonParser, handleGlobalGuardCheck);
  app.post('/api/app-studio/guard-global-edit', jsonParser, handleGlobalGuardCheck);

  app.get('/api/app-studio/preview/targets', (_req, res) => {
    res.status(200).json({ targets: previewTargets.list() });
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
