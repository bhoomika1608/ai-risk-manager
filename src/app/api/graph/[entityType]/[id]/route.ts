import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { expandForSubject } from '@/server/services/graph.service';
import { MAX_DEPTH, MAX_NODES } from '@/domain/graph/expand';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { SUBJECT_TYPES } from '@/types/investigation';

export const runtime = 'nodejs';

/**
 * The bounded entity graph (Architecture.md §11).
 *
 * Depth and node count are clamped by the schema *and* again by the traversal, so a
 * crafted query cannot walk the whole graph.
 */
const paramsSchema = z.object({
  entityType: z.enum(SUBJECT_TYPES),
  id: z.string().min(1).max(128),
});

const querySchema = z.object({
  depth: z.coerce.number().int().min(1).max(MAX_DEPTH).default(MAX_DEPTH).catch(MAX_DEPTH),
  limit: z.coerce.number().int().min(1).max(MAX_NODES).default(MAX_NODES).catch(MAX_NODES),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ entityType: string; id: string }> },
): Promise<NextResponse> {
  try {
    await requireRole('VIEWER');

    const input = paramsSchema.parse(await params);
    const url = new URL(request.url);
    const query = querySchema.parse({
      depth: url.searchParams.get('depth') ?? undefined,
      limit: url.searchParams.get('limit') ?? undefined,
    });

    const nodes = await expandForSubject(input.entityType, input.id, {
      depth: query.depth,
      maxNodes: query.limit,
    });

    return NextResponse.json({
      data: {
        subject: { type: input.entityType, id: input.id },
        depth: query.depth,
        nodes,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_FAILED', message: 'That entity reference is not valid.' } },
        { status: 400 },
      );
    }

    logger.warn('graph query failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: isAppError(error) ? error.httpStatus : 500 },
    );
  }
}
