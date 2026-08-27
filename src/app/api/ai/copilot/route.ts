import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { runCopilotTurn } from '@/ai/copilot';
import { isAiEnabled } from '@/ai/client';
import { enforceRateLimit } from '@/lib/rate-limit';
import { env } from '@/lib/env';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import type { ToolTraceEntry } from '@/types/ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  subjectType: z.enum(['TRANSACTION', 'CUSTOMER', 'DEVICE']),
  subjectId: z.string().min(1).max(64),
  question: z.string().min(3).max(500),
});

/**
 * The investigation copilot (Architecture.md §11, Phases.md Phase 7).
 *
 * The stream carries *events*, not tokens. Grounding has to run over a complete answer
 * before any of it is shown (Rules.md §7.2), so partial prose could never be rendered
 * safely. What can usefully stream is the tool trace: each lookup is emitted the moment
 * it returns, so the operator watches the copilot work, then receives one validated
 * answer. Anything less honest — streaming text and retracting it — is worse than waiting.
 */
export async function POST(request: Request): Promise<Response> {
  let actorId: string;
  try {
    const actor = await requireRole('ANALYST');
    actorId = actor.id;
    enforceRateLimit(`ai:copilot:${actor.id}`, env.RATE_LIMIT_AI_PER_MIN);

    if (!isAiEnabled()) {
      return NextResponse.json(
        {
          error: {
            code: 'AI_UNAVAILABLE',
            message: 'AI analysis is switched off for this deployment.',
          },
        },
        { status: 503 },
      );
    }
  } catch (error) {
    return preStreamError(error);
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json().catch(() => ({})));
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_FAILED', message: 'That question is not valid.' } },
      { status: 400 },
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      try {
        const result = await runCopilotTurn(body, {
          onTool: (entry: ToolTraceEntry) => send({ type: 'tool', entry }),
        });
        send({ type: 'answer', result });
      } catch (error) {
        logger.warn('ai copilot turn failed', { error, actorId });
        send({ type: 'error', error: toPublicError(error) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
    },
  });
}

function preStreamError(error: unknown): NextResponse {
  logger.warn('ai copilot request rejected', { error });
  const body = toPublicError(error);
  return NextResponse.json({ error: body }, { status: isAppError(error) ? error.httpStatus : 500 });
}
