import { errorResponse, readJson, requireAccess, requireSameOrigin } from "@/lib/auth";
import { getScheduleStore } from "@/lib/schedules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    requireAccess(request);
    return Response.json(getScheduleStore().snapshot(), { headers });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireAccess(request);
    requireSameOrigin(request);
    const created = getScheduleStore().create(await readJson(request));
    return Response.json(created, { headers, status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
