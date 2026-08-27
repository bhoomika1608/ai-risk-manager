import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { listAlerts } from '@/server/queries/alerts';
import { toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
const schema = z.object({
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  status: z.enum(['OPEN', 'ACKNOWLEDGED', 'DISMISSED', 'ESCALATED']).optional(),
  category: z.string().max(64).optional(),
  assignee: z.string().max(128).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export async function GET(request: NextRequest) {
  try {
    const input = schema.parse(Object.fromEntries(request.nextUrl.searchParams));
    return NextResponse.json({
      data: await listAlerts({
        ...(input.severity ? { severity: input.severity } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.category ? { category: input.category } : {}),
        ...(input.assignee ? { assigneeId: input.assignee } : {}),
        offset: (input.page - 1) * 50,
      }),
    });
  } catch (error) {
    logger.error('alerts request failed', { error });
    const body = toPublicError(error);
    return NextResponse.json({ error: body }, { status: 500 });
  }
}
