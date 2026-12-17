import type { IntakeAge } from "@/lib/repair/flow";

const days = new Intl.NumberFormat("uk-UA", { style: "unit", unit: "day", unitDisplay: "long" });
const appearance = {
    normal: { color: "ok", label: "норма" },
    amber: { color: "warn", label: "увага" },
    red: { color: "bad", label: "тривалий строк" },
} as const;

export default function IntakeAgeChip({ age }: { age: IntakeAge }) {
    if (age.tone === "unknown") return <span className="chip">Строк від приймання невідомий</span>;
    const { color, label } = appearance[age.tone];
    return <span className={`chip ${color}`}>У сервісі: {days.format(age.days)} · {label}</span>;
}