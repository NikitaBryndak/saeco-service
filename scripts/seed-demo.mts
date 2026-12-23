// DEV ONLY: creates one demo user per role (password "demo-password-1"). Refuses to run against anything but a dev_* database.
import bcrypt from "bcryptjs";
import { openAsBlob } from "node:fs";
import mongoose from "mongoose";
import { connectToDatabase } from "../src/lib/mongodb";
import { seedSystemRoles } from "../src/lib/seed";
import "../src/models/user"; // registers the model (tsx loads src as CJS, so default imports would be double-wrapped here)

await connectToDatabase();
const User = mongoose.model("User");
const dbName = mongoose.connection.name;
if (!dbName.startsWith("dev_") || process.env.VERCEL_ENV === "production") {
    console.error(`Refusing to seed demo users into database "${dbName}".`);
    process.exit(1);
}
await seedSystemRoles();
const { ResourceCatalog } = await import("../src/models/resource");
const catalog = [
    ["part", "PART-ORING", "Комплект ущільнювачів заварювального блока", 320],
    ["part", "PART-PUMP", "Вібраційна помпа", 850],
    ["part", "PART-MILL", "Комплект жорен кавомолки", 1100],
    ["part", "PART-VALVE", "Електромагнітний клапан", 760],
    ["part", "PART-FLOW", "Витратомір", 540],
    ["part", "PART-THERMO", "Термоблок", 1850],
    ["part", "PART-HOSE", "Силіконовий шланг", 180],
    ["part", "PART-MILK", "Трубка подачі молока", 240],
    ["part", "PART-SEAL", "Ущільнювач бака для води", 150],
    ["work", "WORK-DESCALE", "Видалення накипу", 450],
    ["work", "WORK-BREW", "Чищення та змащення заварювального блока", 550],
    ["work", "WORK-MILL", "Чищення й налаштування кавомолки", 650],
    ["work", "WORK-MILK", "Чищення молочної системи", 400],
    ["work", "WORK-PUMP", "Заміна помпи", 650],
    ["work", "WORK-VALVE", "Заміна клапана", 580],
    ["work", "WORK-SEAL", "Заміна ущільнювачів", 480],
    ["work", "WORK-LEAK", "Перевірка герметичності гідросистеми", 350],
    ["work", "WORK-THERMO", "Заміна термоблока", 900],
    ["part", "PART-NTC", "Датчик температури NTC", 370],
    ["part", "PART-COUPLER", "Муфта капучинатора", 310],
    ["part", "PART-POWER", "Кабель живлення", 280],
    ["work", "WORK-POWER", "Перевірка електроживлення", 350],
    ["work", "WORK-FLOW", "Заміна витратоміра", 460],
    ["work", "WORK-RINSE", "Промивання гідросистеми", 420],
] as const;
const demoCategories: Record<string, string> = {
    "PART-ORING": "Ущільнення", "PART-PUMP": "Гідросистема", "PART-MILL": "Кавомолка",
    "PART-VALVE": "Гідросистема", "PART-FLOW": "Гідросистема", "PART-THERMO": "Нагрівання",
    "PART-HOSE": "Гідросистема", "PART-MILK": "Молочна система", "PART-SEAL": "Ущільнення",
    "WORK-DESCALE": "Обслуговування", "WORK-BREW": "Обслуговування", "WORK-MILL": "Обслуговування",
    "WORK-MILK": "Обслуговування", "WORK-PUMP": "Заміна вузлів", "WORK-VALVE": "Заміна вузлів",
    "WORK-SEAL": "Заміна вузлів", "WORK-LEAK": "Діагностика", "WORK-THERMO": "Заміна вузлів",
    "PART-NTC": "Нагрівання", "PART-COUPLER": "Молочна система", "PART-POWER": "Електрика",
    "WORK-POWER": "Діагностика", "WORK-FLOW": "Заміна вузлів", "WORK-RINSE": "Обслуговування",
};
await ResourceCatalog.init();
const catalogSeed = await ResourceCatalog.bulkWrite(catalog.map(([kind, code, name, uah]) => ({
    updateOne: {
        filter: { code: `DEMO-${code}` },
        update: { $setOnInsert: { kind, name, price: uah * 100, active: true, version: 0, ...(kind === "part" ? { quantity: 0 } : {}) } },
        upsert: true,
        timestamps: false,
    },
})));
console.log(`Demo catalog in ${dbName}: ${catalogSeed.upsertedCount} added, ${catalogSeed.matchedCount} already present.`);
const { recordMovement } = await import("../src/lib/resources/service");
const openingStock: Record<string, number> = {
    "PART-ORING": 12, "PART-PUMP": 4, "PART-MILL": 2, "PART-VALVE": 7,
    "PART-FLOW": 3, "PART-HOSE": 18, "PART-SEAL": 6, "PART-NTC": 1, "PART-POWER": 8,
};
for (const [code, category] of Object.entries(demoCategories)) {
    const item = await ResourceCatalog.findOneAndUpdate(
        { code: `DEMO-${code}` }, { $set: { category } }, { timestamps: false, new: true },
    ).lean();
    if (item?.active && item.version === 0 && openingStock[code]) {
        await recordMovement(String(item._id), {
            kind: "receive", quantity: openingStock[code], version: item.version, reference: "Початковий демозалишок",
        }, { phone: "+380670000001", name: "Демо", role: "admin", scopes: ["resources"] });
    }
}
const password = await bcrypt.hash("demo-password-1", 10);
const demo = [
    ["+380670000001", "Адміністратор", "admin"],
    ["+380670000002", "Менеджер Ольга", "manager"],
    ["+380670000003", "Бухгалтер Ірина", "accountant"],
    ["+380670000004", "Майстер Петро", "master"],
    ["+380670000005", "Майстер Андрій", "master"],
    ["+380670000006", "Клієнт Марія", "client"],
    ["+380670000008", "Директор", "director"],
];
for (const [phoneNumber, name, role] of demo) {
    await User.updateOne({ phoneNumber }, { $setOnInsert: { phoneNumber, name, role, password, active: true } }, { upsert: true });
}
console.log(`Demo users ready in ${dbName}: ${demo.map((d) => `${d[2]} ${d[0]}`).join(", ")} (password: demo-password-1)`);


// ── demo repair jobs (only when the database has none) ──
const { createPublicRequest, createWalkIn, performAction } = await import("../src/lib/repair/service");
const Job = mongoose.model("ServiceJob");
if ((await Job.countDocuments()) === 0) {
    const manager = { phone: "+380670000002", name: "Менеджер Ольга", role: "manager", scopes: ["front-jobs"] };
    const director = { phone: "+380670000008", name: "Директор", role: "director", scopes: ["director-review"] };
    const petro = { phone: "+380670000004", name: "Майстер Петро", role: "master", scopes: ["workshop-queue"] };
    const andriy = { phone: "+380670000005", name: "Майстер Андрій", role: "master", scopes: ["workshop-queue"] };
    const maria = { phone: "+380670000006", name: "Клієнт Марія", role: "client", scopes: ["my-orders"] };
    const lines = [{ kind: "labour" as const, label: "Діагностика та заміна вузла", quantity: 1, unitKop: 85000 }, { kind: "part" as const, label: "Запчастина", quantity: 1, unitKop: 120000 }];
    const person = (n: number) => {
        const [firstName, lastName] = ["Олексій Бондар", "Ірина Мельник", "Тарас Шевчук", "Наталія Коваленко", "Василь Лисенко", "Оксана Гончар", "Андрій Савчук", "Юлія Руденко"][n % 8].split(" ");
        return { firstName, lastName, phoneNumber: `+38067555${String(1000 + n)}` };
    };
    const fresh = async (n: number, brand: string, model: string, fault: string, description: string, urgency: "normal" | "urgent" = "normal", serial = "") =>
        (await createPublicRequest({ ...person(n), description, device: { brand, model, serial }, urgency, faultCategory: fault as never })).number;
    const idOf = async (number: string) => String((await Job.findOne({ number }).lean() as { _id: unknown })._id);
    const reg = async (number: string, extra: Record<string, unknown> = {}) => performAction(await idOf(number), { action: "register", device: { brand: "Saeco", model: "", serial: "" }, ...extra } as never, manager);

    await fresh(1, "Saeco", "Xelsis", "no_coffee", "Не заварює каву, на дисплеї помилка.", "urgent");
    await fresh(2, "DeLonghi", "Magnifica S", "leak", "Тече вода знизу після кожного напою.");
    await fresh(3, "Philips", "Series 3200", "noise", "Дуже шумить кавомолка, кава зерна не мелеться.");
    const q1 = await fresh(4, "Jura", "E6", "milk_system", "Капучинатор не спінює молоко.", "urgent", "J-9001"); await reg(q1, { device: { brand: "Jura", model: "E6", serial: "J-9001" }, urgency: "urgent" });
    const q2 = await fresh(5, "Krups", "EA8", "descale", "Потрібна чистка та декальцинація."); await reg(q2);
    const d1 = await fresh(6, "Saeco", "Incanto", "error_code", "Показує помилку 5, не гріє воду."); await reg(d1);
    const d2 = await fresh(7, "Siemens", "EQ.6", "no_power", "Не вмикається зовсім."); await reg(d2);
    await performAction(await idOf(d1), { action: "claim" }, petro);
    await performAction(await idOf(d2), { action: "claim" }, andriy);
    await performAction(await idOf(d2), { action: "submit_findings", diagnosis: "Згорів блок живлення, потрібна заміна." }, andriy);
    const w1 = await fresh(8, "DeLonghi", "Dinamica", "grinder", "Кавомолка видає скрегіт."); await reg(w1); await performAction(await idOf(w1), { action: "claim" }, petro);
    await performAction(await idOf(w1), { action: "submit_findings", diagnosis: "Знос жорнів." }, petro);
    await performAction(await idOf(w1), { action: "issue_quote", lines, discountPercent: 0, clientNote: "Гарантія 6 місяців" }, manager);
    await performAction(await idOf(w1), { action: "approve_quote", version: 1, channel: "phone" }, manager);
    await performAction(await idOf(w1), { action: "start_repair" }, petro);
    const w2 = await fresh(9, "Saeco", "Aulika", "leak", "Протікає група."); await reg(w2); await performAction(await idOf(w2), { action: "claim" }, andriy);
    await performAction(await idOf(w2), { action: "submit_findings", diagnosis: "Зношені ущільнення." }, andriy);
    await performAction(await idOf(w2), { action: "issue_quote", lines, discountPercent: 0 } as never, manager);
    await performAction(await idOf(w2), { action: "approve_quote", version: 1, channel: "in_person" }, manager);
    await performAction(await idOf(w2), { action: "start_repair" }, andriy);
    await performAction(await idOf(w2), { action: "request_part", note: "Комплект ущільнень" }, andriy);
    const demoPhoto = await openAsBlob(new URL("../public/image/machine.jpg", import.meta.url), { type: "image/png" });
    const r1 = await createWalkIn(manager, { clientPhone: maria.phone, description: "Не заварює каву, шумить і тече знизу.", device: { brand: "Saeco", model: "Xelsis", serial: "XS-4471" }, faultCategory: "no_coffee", accessories: ["water_tank", "drip_tray"], urgency: "normal" }, { photo: new File([demoPhoto], "demo-machine.png", { type: demoPhoto.type }) });
    await performAction(r1.id, { action: "claim" }, petro);
    await performAction(r1.id, { action: "submit_findings", diagnosis: "Знос помпи, потрібна заміна." }, petro);
    await performAction(r1.id, { action: "issue_quote", lines, discountPercent: 0, clientNote: "Гарантія 6 місяців" }, manager);
    const done = await fresh(10, "Philips", "Latte Go", "descale", "Планова чистка."); await reg(done); await performAction(await idOf(done), { action: "claim" }, petro);
    await performAction(await idOf(done), { action: "submit_findings", diagnosis: "Накип, потрібна чистка." }, petro);
    await performAction(await idOf(done), { action: "issue_quote", lines: [lines[0]], discountPercent: 0 } as never, manager);
    await performAction(await idOf(done), { action: "approve_quote", version: 1, channel: "phone" }, manager);
    await performAction(await idOf(done), { action: "start_repair" }, petro);
    await performAction(await idOf(done), { action: "submit_qa", labourMinutes: 40, workNote: "Виконано чистку." }, petro);
    await performAction(await idOf(done), { action: "qa_accept" }, director);
    const gone = await fresh(11, "Bosch", "VeroCup", "other", "Дублікат заявки."); await performAction(await idOf(gone), { action: "cancel", reason: "Дублікат" }, manager);
    // age a few jobs so waiting times, follow-ups and overdue flags show up
    const hours = (h: number) => new Date(Date.now() - h * 3_600_000);
    await Job.collection.updateOne({ number: q1 }, { $set: { updatedAt: hours(6), slaDueAt: hours(1) } });
    await Job.collection.updateOne({ number: q2 }, { $set: { updatedAt: hours(30) } });
    await Job.collection.updateOne({ number: w2 }, { $set: { updatedAt: hours(50) } });
    await Job.collection.updateOne({ number: d2 }, { $set: { updatedAt: hours(9) } });
    console.log("Demo repair jobs created.");
}
process.exit(0);
