import { z } from "zod";
import { jsonResponse, parseWith } from "@/lib/api-validation";
import { CATALOG_SCOPES, resourceRoute } from "@/lib/resources/http";
import { movementJournal } from "@/lib/resources/service";
import { MOVEMENT_KINDS } from "@/lib/resources/types";

const query = z.object({ kind: z.enum(MOVEMENT_KINDS), page: z.coerce.number().int().min(1).max(100_000).default(1) });

export function GET(request: Request) {
    return resourceRoute(request, CATALOG_SCOPES, async () => {
        const input = parseWith(query, Object.fromEntries(new URL(request.url).searchParams));
        return input.ok ? jsonResponse(await movementJournal(input.data.kind, input.data.page)) : input.response;
    });
}
