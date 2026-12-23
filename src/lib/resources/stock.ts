import { STOCK_PLACES, type StockPlace } from "./types";

export type Places = Record<StockPlace, number>;

/** `quantity` is the total; the warehouse holds whatever the shop and the workshop do not. */
export function placesOf({ quantity = 0, shop = 0, workshop = 0 }: { quantity?: number; shop?: number; workshop?: number }): Places {
    return { stock: quantity - shop - workshop, shop, workshop };
}

export const totalOf = (places: Places) => STOCK_PLACES.reduce((sum, place) => sum + places[place], 0);

/** Pieces used up: the workshop's first, then the warehouse, then the shop. */
export function consume(places: Places, quantity: number): Places {
    const next = { ...places };
    for (const place of ["workshop", "stock", "shop"] as const) {
        const taken = Math.min(next[place], quantity);
        next[place] -= taken;
        quantity -= taken;
    }
    return next;
}
