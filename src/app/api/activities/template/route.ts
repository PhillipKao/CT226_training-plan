import { NextResponse } from 'next/server';
import { CSV_TEMPLATE_CONTENT } from '@/lib/activity-sync';

export async function GET() {
  return new NextResponse(CSV_TEMPLATE_CONTENT, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="coros-activities-template.csv"',
    },
  });
}
