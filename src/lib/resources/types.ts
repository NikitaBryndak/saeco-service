export const CATALOG_KINDS = ["part", "work", "goods"] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];
/** Goods are stocked and sold, never written into a repair worksheet. */
export type RepairLineKind = Exclude<CatalogKind, "goods">;
export const CATALOG_KIND_LABELS: Record<CatalogKind, string> = { part: "Запчастина", work: "Робота", goods: "Товар" };
/** How the service price list is divided; stored as the category of a "work" item. */
export const SERVICE_TYPES = ["Ремонт", "Заміна", "Оренда", "Інші"] as const;
export const STOCK_PLACES = ["stock", "shop", "workshop"] as const;
export type StockPlace = (typeof STOCK_PLACES)[number];
export const PLACE_LABELS: Record<StockPlace, string> = { stock: "Склад", shop: "Магазин", workshop: "Майстерня" };
export const MOVEMENT_KINDS = ["receive", "issue", "return", "transfer", "writeoff", "inventory"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];
export const MOVEMENT_LABELS: Record<MovementKind, string> = { receive: "Надходження", issue: "Витрата", return: "Повернення", transfer: "Переміщення", writeoff: "Списання", inventory: "Інвентаризація" };
export const RENTAL_STATUS_LABELS = { available: "Доступний", rented: "Видано", inspection: "На технічному огляді" } as const;
export type RentalState = keyof typeof RENTAL_STATUS_LABELS;
export const MAX_STOCK = 1_000_000;

export interface PartOrderLine {
    partId: string;
    name: string;
    code: string;
    stock: number;
    minimum: number;
    incoming: number;
    urgent: number;
    replenishment: number;
    repairs: string[];
}

export interface PartOrder {
    id: string;
    createdAt: string;
    createdBy: string;
    closedAt?: string;
    lines: PartOrderLine[];
}

export interface CatalogItemView {
    reserved?: number;
    minimumStock?: number;
    id: string;
    kind: CatalogKind;
    name: string;
    code: string;
    price: number;
    active: boolean;
    version: number;
    quantity?: number;
    /** Pieces standing in the shop and the workshop; the rest of `quantity` is in the warehouse. */
    shop?: number;
    workshop?: number;
    category?: string;
    /** Coffee machine brand a part or a product belongs to. */
    brand?: string;
}

export interface StockMovementView {
    id: string;
    kind: MovementKind;
    reference: string;
    delta: number;
    balance: number;
    unitCostKop?: number;
    /** Set for write-offs, transfers and inventory counts. */
    from?: StockPlace;
    to?: StockPlace;
    /** Pieces moved by a transfer, or counted by an inventory. */
    quantity?: number;
    recordedBy: string;
    createdAt: string;
}

export type JournalMovementView = StockMovementView & { itemName: string; itemCode: string };

export interface RentalItemView {
    id: string;
    code: string;
    brand: string;
    model: string;
    serial: string;
    condition: string;
    equipment: string;
    version: number;
    state: RentalState;
    current: { id: string; reference: string; dueOn: string } | null;
}

export interface RentalAgreementView {
    id: string;
    reference: string;
    repairNumber?: string;
    recipient: string;
    phone: string;
    dueOn: string;
    depositKop: number;
    condition: string;
    equipment: string;
    signedRef: string;
    checkedOutAt: string;
    checkedOutBy: string;
    returnedAt?: string;
    returnedBy?: string;
    returnCondition?: string;
    returnEquipment?: string;
    needsInspection?: boolean;
}

export interface RepairSuggestion {
    matchedBy: "category" | "symptoms" | "both";
    lines: { kind: CatalogKind; name: string; quantity: number }[];
}
