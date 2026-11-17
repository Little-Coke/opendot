import { errorResponse, requireAccess, requireSameOrigin } from "@/lib/auth";
import { getScheduleStore } from "@/lib/schedules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireAccess(request);
    requireSameOrigin(request);
    return Response.json(getScheduleStore().tick(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
