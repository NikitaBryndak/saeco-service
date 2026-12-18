export const CATALOG_KINDS = ["part", "work"] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];
export const CATALOG_KIND_LABELS: Record<CatalogKind, string> = { part: "Запчастина", work: "Робота" };
export const MOVEMENT_KINDS = ["receive", "issue", "return"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];
export const MOVEMENT_LABELS: Record<MovementKind, string> = { receive: "Надходження", issue: "Витрата", return: "Повернення" };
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
    category?: string;
}

export interface StockMovementView {
    id: string;
    kind: MovementKind;
    reference: string;
    delta: number;
    balance: number;
    unitCostKop?: number;
    recordedBy: string;
    createdAt: string;
}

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
