import { errorResponse, readJson, requireAccess, requireSameOrigin } from "@/lib/auth";
import { ChatError } from "@/lib/chat-store";
import { isScheduleId } from "@/lib/schedule-profile";
import { getScheduleStore } from "@/lib/schedules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  try {
    requireAccess(request);
    requireSameOrigin(request);
    const { id } = await context.params;
    if (!isScheduleId(id)) throw new ChatError("找不到这个定时任务", 404);
    return Response.json(getScheduleStore().apply(id, await readJson(request)), { headers });
  } catch (error) {
    return errorResponse(error);
  }
}
