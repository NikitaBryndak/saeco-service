import { z } from "zod";
import { jsonResponse, parseBody } from "@/lib/api-validation";
import { withTransaction } from "@/lib/mongodb";
import { RESOURCE_SCOPES, resourceRoute } from "@/lib/resources/http";
import { closePartOrder, createPartOrder, partOrderBoard } from "@/lib/resources/partOrders";

import { MAX_STOCK } from "@/lib/resources/types";

const id = z.string().regex(/^[a-f\d]{24}$/i).transform((value) => value.toLowerCase());
const closeSchema = z.strictObject({ id });
const createSchema = z.strictObject({
    lines: z.array(z.strictObject({ partId: id, quantity: z.number().int().min(1).max(MAX_STOCK) })).min(1)
        .refine((lines) => new Set(lines.map((line) => line.partId)).size === lines.length, "Кожна запчастина може бути додана лише один раз."),
});

export function GET(request: Request) {
    return resourceRoute(request, RESOURCE_SCOPES, async () => jsonResponse(await withTransaction(partOrderBoard)));
}

export function POST(request: Request) {
    return resourceRoute(request, RESOURCE_SCOPES, async (actor) => {
        const body = await parseBody(request, createSchema);
        return body.ok ? jsonResponse(await createPartOrder(actor, body.data.lines), 201) : body.response;
    });
}

export function PATCH(request: Request) {
    return resourceRoute(request, RESOURCE_SCOPES, async (actor) => {
        const body = await parseBody(request, closeSchema);
        return body.ok ? jsonResponse(await closePartOrder(body.data.id, actor)) : body.response;
    });
}
