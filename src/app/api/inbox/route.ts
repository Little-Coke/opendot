import { errorResponse, requireAccess } from "@/lib/auth";
import { getWorkStore } from "@/lib/work";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireAccess(request);
    return Response.json(getWorkStore().inbox(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
