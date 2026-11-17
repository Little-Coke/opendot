import { errorResponse, readJson, requireAccess, requireSameOrigin } from "@/lib/auth";
import { ChatError } from "@/lib/chat-store";
import { isCapabilityId } from "@/lib/capability-profile";
import { getCapabilityStore } from "@/lib/capabilities";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  try {
    requireAccess(request);
    requireSameOrigin(request);
    const { id } = await context.params;
    if (!isCapabilityId(id)) throw new ChatError("找不到这项能力", 404);
    return Response.json(getCapabilityStore().apply(id, await readJson(request)), { headers });
  } catch (error) {
    return errorResponse(error);
  }
}
