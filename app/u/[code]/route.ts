import { publicProfileResponse } from '@/lib/funtrack/server';
export async function GET(request: Request, context: { params: Promise<{ code: string }> }) {
  return publicProfileResponse(request, (await context.params).code);
}
export const HEAD = GET;
