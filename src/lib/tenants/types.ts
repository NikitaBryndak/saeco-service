export interface TenantMonth {
    month: string;
    dueKop: number;
    paidKop: number;
}

export interface TenantView {
    id: string;
    name: string;
    /** Monthly payments in force now, or from the first charged month if that is still ahead. Empty once the lease ended. */
    amountsKop: number[];
    startMonth: string;
    /** Every month that was charged or paid, up to the next one. */
    months: TenantMonth[];
}

export interface TenantList {
    month: string;
    items: TenantView[];
}
