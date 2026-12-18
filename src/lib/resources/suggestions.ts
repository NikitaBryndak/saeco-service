import { isObjectIdOrHexString } from "mongoose";
import type { Actor } from "@/lib/guards";
import { connectToDatabase } from "@/lib/mongodb";
import { normalizeBrand } from "@/lib/repair/flow";
import { RepairError, visibilityFilter } from "@/lib/repair/service";
import ServiceJob from "@/models/serviceJob";
import type { CatalogKind, RepairSuggestion } from "./types";

const COMPLETED = ["ready", "paid", "closed"];
const MAX_SUGGESTIONS = 6;
const STOP_WORDS = new Set(["апарат", "кавомашина", "кавоварка", "машина", "потрібно", "ремонт", "проблема", "після", "працює", "зовсім", "дуже", "with", "machine", "coffee", "does", "not", "works", "repair"]);
const words = (value: string) => value.toLocaleLowerCase("uk-UA").match(/[\p{L}\p{N}]+/gu) ?? [];

function symptomWords(value: string) {
    return new Set(words(value).filter((word) => word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word)));
}

interface HistoricalRepair {
    clientName: string;
    clientPhone: string;
    device: { serial: string };
    description: string;
    faultCategory: string;
    repairWriteup: { lines: { title: string; kind: CatalogKind; qty: number }[] };
}

/** Only staff-authored line labels are eligible; exclude labels containing identifiers even in free text. */
function containsIdentifier(label: string, historical: HistoricalRepair) {
    const normalized = words(label).join(" ");
    const name = words(historical.clientName).filter((part) => part.length >= 3);
    const serial = words(historical.device.serial).join("");
    if (name.some((part) => ` ${normalized} `.includes(` ${part} `))) return true;
    if (serial.length >= 3 && normalized.replaceAll(" ", "").includes(serial)) return true;
    const digits = label.replace(/\D/g, "");
    const clientDigits = historical.clientPhone.replace(/\D/g, "").slice(-9);
    return /@|(?:\+?\d[\d(). -]{7,}\d)/.test(label) || (clientDigits.length === 9 && digits.includes(clientDigits));
}

export async function suggestionsFor(jobId: string, actor: Actor): Promise<RepairSuggestion[]> {
    const invisible = () => new RepairError(404, "not_found", "Заявку не знайдено.");
    const visible = visibilityFilter(actor);
    if (!isObjectIdOrHexString(jobId) || !visible) throw invisible();
    await connectToDatabase();
    const current = await ServiceJob.findOne({ ...visible, _id: jobId }).select("device.brand device.model faultCategory description").lean();
    if (!current) throw invisible();

    const brand = normalizeBrand(current.device.brand);
    const model = words(current.device.model).join("");
    const symptoms = symptomWords(current.description);
    const category = current.faultCategory && current.faultCategory !== "other" ? current.faultCategory : null;
    if (!brand || !model.length || (!category && !symptoms.size)) return [];

    const separation = "[^\\p{L}\\p{N}]*";
    const modelPattern = Array.from(model).join(separation);
    const matches = { both: [] as RepairSuggestion[], category: [] as RepairSuggestion[], symptoms: [] as RepairSuggestion[] };
    const cursor = ServiceJob.find({
        _id: { $ne: current._id }, status: { $in: COMPLETED }, cancellation: null,
        "device.brand": brand,
        "device.model": { $regex: `^${separation}${modelPattern}${separation}$`, $options: "i" },
        "repairWriteup.lines.0": { $exists: true },
    }).select("-_id faultCategory description clientName clientPhone device.serial repairWriteup.lines.kind repairWriteup.lines.title repairWriteup.lines.qty")
        .collation({ locale: "en", strength: 2 }).sort({ readyAt: -1, _id: -1 }).lean().cursor();

    try {
        for await (const row of cursor) {
            // The projection is intentionally narrower than a job document, including no prices or note body.
            const historical = row as unknown as HistoricalRepair;
            const categoryMatch = category !== null && historical.faultCategory === category;
            const symptomMatch = symptoms.size > 0 && words(historical.description).some((word) => symptoms.has(word));
            if (!categoryMatch && !symptomMatch) continue;
            const matchedBy = categoryMatch ? (symptomMatch ? "both" : "category") : "symptoms";
            if (matches[matchedBy].length >= MAX_SUGGESTIONS) continue;
            const lines = historical.repairWriteup.lines.flatMap(({ kind, title, qty }) =>
                (kind === "work" || kind === "part") && !containsIdentifier(title, historical) ? [{ kind, name: title, quantity: qty }] : []);
            if (lines.length) matches[matchedBy].push({ matchedBy, lines });
            if (matches.both.length >= MAX_SUGGESTIONS) break;
        }
    } finally {
        await cursor.close();
    }
    return [...matches.both, ...matches.category, ...matches.symptoms].slice(0, MAX_SUGGESTIONS);
}
