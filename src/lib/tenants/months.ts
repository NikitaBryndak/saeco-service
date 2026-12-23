/** Rent is charged by calendar month, written "YYYY-MM" on the Kyiv calendar; the strings compare in date order. */

export interface Rate {
    from: string;
    /** One entry per monthly payment the tenant owes; empty while nothing is charged. */
    amountsKop: number[];
}

export function nextMonth(month: string): string {
    const [year, number] = month.split("-").map(Number);
    return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
}

export const monthLabel = (month: string) => month.split("-").reverse().join(".");

/** The rate in force in a month; none before the tenant's first one. */
export const rateFor = (rates: readonly Rate[], month: string) => rates.findLast((rate) => rate.from <= month)?.amountsKop ?? [];

export const sumKop = (amounts: readonly number[]) => amounts.reduce((sum, amount) => sum + amount, 0);

/** Replaces everything from `from` on, so earlier months keep what they were charged. */
export const withRate = (rates: readonly Rate[], from: string, amountsKop: number[]): Rate[] => [...rates.filter((rate) => rate.from < from), { from, amountsKop }];
