import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { assignAlert } from '@/server/queries/alerts';
import { toPublicError } from '@/lib/errors';
const schema = z.object({
  assigneeId: z.string().min(1).max(128).nullable(),
  status: z.enum(['OPEN', 'ACKNOWLEDGED', 'DISMISSED', 'ESCALATED']).optional(),
});
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ alertId: string }> },
) {
  try {
    const { alertId } = await params;
    const input = schema.parse(await request.json());
    await assignAlert(alertId, input.assigneeId, input.status);
    return NextResponse.json({ data: { id: alertId } });
  } catch (error) {
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: body.code === 'FORBIDDEN' ? 403 : body.code === 'NOT_FOUND' ? 404 : 400 },
    );
  }
}
