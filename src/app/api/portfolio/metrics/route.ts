import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getPortfolioOverview } from '@/server/queries/portfolio';
import { logger } from '@/lib/logger';
import { toPublicError } from '@/lib/errors';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const schema = z.object({ window: z.enum(['24h', '7d', '30d']).default('30d') });
export async function GET(request: NextRequest) {
  try {
    const input = schema.parse(Object.fromEntries(request.nextUrl.searchParams));
    return NextResponse.json({ data: await getPortfolioOverview(input.window) });
  } catch (error) {
    logger.error('portfolio metrics request failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: body.code === 'UNAUTHENTICATED' ? 401 : body.code === 'FORBIDDEN' ? 403 : 500 },
    );
  }
}
