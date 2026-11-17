import { errorResponse, readJson, requireAccess, requireSameOrigin } from "@/lib/auth";
import { getCapabilityStore } from "@/lib/capabilities";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    requireAccess(request);
    return Response.json({ capabilities: getCapabilityStore().list() }, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireAccess(request);
    requireSameOrigin(request);
    const created = getCapabilityStore().create(await readJson(request));
    return Response.json(created, { headers, status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
