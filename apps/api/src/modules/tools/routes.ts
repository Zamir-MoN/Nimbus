import { Router } from 'express';
import { executeToolSchema } from '@nimbus/shared';
import { prisma } from '../../lib/prisma.js';
import { recordActivity } from '../../lib/activity.js';
import { type AuthenticatedRequest, requireAuth, requireCsrf } from '../../middleware/auth.js';
import { AppError } from '../../middleware/error.js';
import {
  runDnsLookup,
  runHttpHeaders,
  runPing,
  runPublicIp,
  runSslCheck,
  runTraceroute,
  runUptimeCheck,
} from './handlers/network.js';
import {
  runBase64Codec,
  runHashGenerator,
  runJsonFormatter,
  runJwtInspector,
  runRegexTester,
  runTimestampConverter,
  runUrlCodec,
  runUuidGenerator,
} from './handlers/developer.js';
import {
  runSecurityHeaders,
  runSiteDiagnostics,
  runSslConfig,
} from './handlers/security.js';

const router = Router();

type ToolHandler = (input: Record<string, unknown>) => Promise<unknown> | unknown;

const TOOL_HANDLERS: Record<string, ToolHandler> = {
  'dns-lookup': runDnsLookup,
  ping: runPing,
  traceroute: runTraceroute,
  'public-ip': runPublicIp,
  'http-headers': runHttpHeaders,
  'ssl-check': runSslCheck,
  'uptime-check': runUptimeCheck,
  'json-formatter': runJsonFormatter,
  base64: runBase64Codec,
  'url-codec': runUrlCodec,
  'hash-generator': runHashGenerator,
  'jwt-inspector': runJwtInspector,
  'uuid-generator': runUuidGenerator,
  'timestamp-converter': runTimestampConverter,
  'regex-tester': runRegexTester,
  'security-headers': runSecurityHeaders,
  'ssl-config': runSslConfig,
  'site-diagnostics': runSiteDiagnostics,
};

router.get('/', requireAuth, async (_req, res, next) => {
  try {
    const tools = await prisma.toolRegistry.findMany({
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    res.json({ tools });
  } catch (err) {
    next(err);
  }
});

router.get('/history', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const toolId = typeof req.query.toolId === 'string' ? req.query.toolId : undefined;
    const limit = Math.min(Number(req.query.limit) || 25, 100);

    const executions = await prisma.toolExecution.findMany({
      where: {
        userId: req.auth!.userId,
        ...(toolId ? { toolId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    res.json({
      executions: executions.map((e) => ({
        id: e.id,
        toolId: e.toolId,
        status: e.status,
        inputSummary: e.inputSummary,
        durationMs: e.durationMs,
        output: e.outputJson,
        error: e.error,
        createdAt: e.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/execute', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res, next) => {
  const start = performance.now();
  try {
    const parsed = executeToolSchema.parse(req.body);
    const tool = await prisma.toolRegistry.findUnique({ where: { id: parsed.toolId } });
    if (!tool || !tool.enabled) {
      throw new AppError(404, 'Tool not found or disabled');
    }

    const handler = TOOL_HANDLERS[parsed.toolId];
    if (!handler) {
      throw new AppError(400, `Tool "${parsed.toolId}" runs client-side in your browser`);
    }

    const inputSummary = JSON.stringify(parsed.input).slice(0, 140);

    try {
      const output = await handler(parsed.input);
      const durationMs = Math.round(performance.now() - start);

      const execution = await prisma.toolExecution.create({
        data: {
          userId: req.auth!.userId,
          toolId: parsed.toolId,
          status: 'success',
          inputSummary,
          durationMs,
          outputJson: output as object,
        },
      });

      await recordActivity({
        category: 'tool',
        severity: 'info',
        action: 'tool_executed',
        message: `Executed ${tool.name} (${durationMs}ms)`,
        metadata: { toolId: parsed.toolId, durationMs },
      });

      res.json({
        execution: {
          id: execution.id,
          toolId: execution.toolId,
          status: execution.status,
          inputSummary: execution.inputSummary,
          durationMs: execution.durationMs,
          output: execution.outputJson,
          error: null,
          createdAt: execution.createdAt.toISOString(),
        },
      });
    } catch (toolErr) {
      const durationMs = Math.round(performance.now() - start);
      const message = toolErr instanceof Error ? toolErr.message : String(toolErr);

      await prisma.toolExecution.create({
        data: {
          userId: req.auth!.userId,
          toolId: parsed.toolId,
          status: 'error',
          inputSummary,
          durationMs,
          error: message,
        },
      });

      throw toolErr;
    }
  } catch (err) {
    next(err);
  }
});

export default router;
