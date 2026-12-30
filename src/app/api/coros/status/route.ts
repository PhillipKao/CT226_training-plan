import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { getCorosConnectionSummary, inspectCorosReadOnlyTools } from '@/lib/coros-mcp';

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser();
    const url = new URL(request.url);
    const summary = await getCorosConnectionSummary(user.id);
    if (url.searchParams.get('inspect') === '1') {
      const tools = await inspectCorosReadOnlyTools(user.id);
      return NextResponse.json({ coros: summary, tools });
    }
    return NextResponse.json({ coros: summary });
  } catch (err) {
    return handleApiError(err);
  }
}
