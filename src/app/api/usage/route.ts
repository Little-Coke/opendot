import { errorResponse, requireAccess } from "@/lib/auth";
import { readUsage } from "@/lib/usage";
import { usageCsv } from "@/lib/usage-profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireAccess(request);
    const snapshot = readUsage();
    const format = new URL(request.url).searchParams.get("format");
    if (format === "csv") {
      return new Response(usageCsv(snapshot.rows), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="opendot-usage.csv"',
          "Cache-Control": "no-store",
        },
      });
    }
    return Response.json(snapshot, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
