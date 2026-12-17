// DEV ONLY: creates one demo user per role (password "demo-password-1"). Refuses to run against anything but a dev_* database.
import bcrypt from "bcryptjs";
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
const password = await bcrypt.hash("demo-password-1", 10);
const demo = [
    ["+380670000001", "Адміністратор", "admin"],
    ["+380670000002", "Менеджер Ольга", "manager"],
    ["+380670000004", "Майстер Петро", "master"],
    ["+380670000005", "Майстер Андрій", "master"],
    ["+380670000006", "Клієнт Марія", "client"],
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
    const petro = { phone: "+380670000004", name: "Майстер Петро", role: "master", scopes: ["workshop-queue"] };
    const andriy = { phone: "+380670000005", name: "Майстер Андрій", role: "master", scopes: ["workshop-queue"] };
    const maria = { phone: "+380670000006", name: "Клієнт Марія", role: "client", scopes: ["my-orders"] };
    const lines = [{ kind: "labour" as const, label: "Діагностика та заміна вузла", quantity: 1, unitKop: 85000 }, { kind: "part" as const, label: "Запчастина", quantity: 1, unitKop: 120000 }];
    const person = (n: number) => ({ name: ["Олексій Бондар", "Ірина Мельник", "Тарас Шевчук", "Наталія Коваленко", "Василь Лисенко", "Оксана Гончар", "Андрій Савчук", "Юлія Руденко"][n % 8], phoneNumber: `+38067555${String(1000 + n)}` });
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
    await performAction(await idOf(w1), { action: "issue_quote", lines, discountPercent: 5, clientNote: "Гарантія 6 місяців" } as never, manager);
    await performAction(await idOf(w1), { action: "approve_quote", version: 1, channel: "phone" }, manager);
    await performAction(await idOf(w1), { action: "start_repair" }, petro);
    const w2 = await fresh(9, "Saeco", "Aulika", "leak", "Протікає група."); await reg(w2); await performAction(await idOf(w2), { action: "claim" }, andriy);
    await performAction(await idOf(w2), { action: "submit_findings", diagnosis: "Зношені ущільнення." }, andriy);
    await performAction(await idOf(w2), { action: "issue_quote", lines, discountPercent: 0 } as never, manager);
    await performAction(await idOf(w2), { action: "approve_quote", version: 1, channel: "in_person" }, manager);
    await performAction(await idOf(w2), { action: "start_repair" }, andriy);
    await performAction(await idOf(w2), { action: "request_part", note: "Комплект ущільнень" }, andriy);
    const r1 = await createWalkIn(manager, { name: "Клієнт Марія", phoneNumber: maria.phone, description: "Не заварює каву, шумить і тече знизу.", device: { brand: "Saeco", model: "Xelsis", serial: "XS-4471" }, faultCategory: "no_coffee", accessories: ["water_tank", "drip_tray"], urgency: "normal" } as never);
    await performAction(r1.id, { action: "claim" }, petro);
    await performAction(r1.id, { action: "submit_findings", diagnosis: "Знос помпи, потрібна заміна." }, petro);
    await performAction(r1.id, { action: "issue_quote", lines, discountPercent: 5, clientNote: "Гарантія 6 місяців" } as never, manager);
    const done = await fresh(10, "Philips", "Latte Go", "descale", "Планова чистка."); await reg(done); await performAction(await idOf(done), { action: "claim" }, petro);
    await performAction(await idOf(done), { action: "submit_findings", diagnosis: "Накип, потрібна чистка." }, petro);
    await performAction(await idOf(done), { action: "issue_quote", lines: [lines[0]], discountPercent: 0 } as never, manager);
    await performAction(await idOf(done), { action: "approve_quote", version: 1, channel: "phone" }, manager);
    await performAction(await idOf(done), { action: "start_repair" }, petro);
    await performAction(await idOf(done), { action: "submit_qa", labourMinutes: 40, workNote: "Виконано чистку." }, petro);
    await performAction(await idOf(done), { action: "qa_accept" }, manager);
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
