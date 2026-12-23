// Adds the office's tenant list (monthly sums in UAH, charged from December 2026). Names already on record are left as they are.
import mongoose from "mongoose";
import { connectToDatabase } from "../src/lib/mongodb";
import { createTenant } from "../src/lib/tenants/service";

const TENANTS: [string, ...number[]][] = [
    ["Богуцька", 900], ["Вигоняйло", 1800], ["ВК Моторс", 2000], ["Гриценюк", 1000], ["Дзензель", 800], ["Дубінська", 2000],
    ["Козловська", 1800, 1460, 900], ["Мельниченко", 1210], ["Нагнибіда", 1600], ["Пилець", 1800], ["Святецький", 1000],
    ["Старовєров", 3100], ["Фомов", 3500], ["Хіміч", 3000], ["Юрьєв", 3000], ["Шведюк", 1600, 1600], ["Щоголь", 1800],
];

const expected = process.argv[2];
if (!expected) throw new Error("Usage: npx tsx --env-file=.env.local scripts/seed-tenants.mts <expected-database>");
try {
    await connectToDatabase();
    if (mongoose.connection.name !== expected) throw new Error(`Connected to "${mongoose.connection.name}", not "${expected}"`);
    let added = 0;
    for (const [name, ...uah] of TENANTS) {
        try {
            await createTenant({ name, amountsKop: uah.map((value) => value * 100), startMonth: "2026-12" });
            added++;
        } catch (error) {
            if ((error as { code?: string }).code !== "conflict") throw error;
        }
    }
    console.log(`Tenants in ${expected}: ${added} added, ${TENANTS.length - added} already present.`);
} finally {
    await mongoose.disconnect();
}
