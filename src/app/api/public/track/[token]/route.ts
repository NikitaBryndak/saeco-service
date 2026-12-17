import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/api-validation";
import { getServerIp, requireRateLimit } from "@/lib/rate-limit";
import { getTrackView } from "@/lib/repair/service";
import { handleError } from "@/lib/repair/http";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
    try {
        const limited = await requireRateLimit("track-read", getServerIp(req));
        if (!limited.ok) return limited.response;
        const { token } = await params;
        return jsonResponse(await getTrackView(token));
    } catch (error) {
        return handleError(error);
    }
}
