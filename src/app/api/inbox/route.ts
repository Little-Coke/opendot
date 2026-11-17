import { existsSync } from "node:fs";
import { join } from "node:path";
import { errorResponse, requireAccess } from "@/lib/auth";
import { listPendingApprovals } from "@/lib/schedules";
import { getWorkStore } from "@/lib/work";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireAccess(request);
    const inbox = getWorkStore().inbox();
    const directory = process.env.DATA_DIR || join(process.cwd(), "data");
    const approvals = existsSync(join(directory, "schedules.sqlite"))
      ? [...inbox.approvals, ...listPendingApprovals()]
      : inbox.approvals;
    return Response.json(
      { ...inbox, approvals },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
