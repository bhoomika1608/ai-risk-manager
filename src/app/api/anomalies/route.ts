import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { listAnomalies } from '@/server/queries/trends';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  classification: z.enum(['SUSPICIOUS', 'HIGH_RISK', 'CRITICAL']).optional(),
  type: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const input = schema.parse(Object.fromEntries(request.nextUrl.searchParams));
    return NextResponse.json({
      data: await listAnomalies({
        ...(input.classification ? { classification: input.classification } : {}),
        ...(input.type ? { type: input.type } : {}),
        ...(input.limit ? { limit: input.limit } : {}),
      }),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_FAILED', message: 'That request is not valid.' } },
        { status: 400 },
      );
    }
    logger.warn('anomalies request failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: isAppError(error) ? error.httpStatus : 500 },
    );
  }
}
