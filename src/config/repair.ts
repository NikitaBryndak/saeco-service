// Repair domain constants — pure (no mongoose), shared by server and client UI.

export const REPAIR_STATUSES = ["pool", "received", "diagnosing", "quoted", "approved", "in_repair", "waiting_parts", "qa", "ready", "paid", "closed"] as const;
export type RepairStatus = (typeof REPAIR_STATUSES)[number];

export const STATUS_LABELS: Record<RepairStatus, string> = {
    pool: "Нова заявка",
    received: "Прийнято, очікує майстра",
    diagnosing: "Діагностика",
    quoted: "Кошторис погоджується",
    approved: "Ремонт погоджено",
    in_repair: "У ремонті",
    waiting_parts: "Очікує запчастину",
    qa: "Перевірка",
    ready: "Готово до видачі",
    paid: "Оплачено",
    closed: "Видано",
};

export const URGENCIES = ["normal", "urgent"] as const;
export type Urgency = (typeof URGENCIES)[number];
export const URGENCY_LABELS: Record<Urgency, string> = { normal: "Звичайний", urgent: "Терміновий" };

export const JOB_SOURCES = ["web", "walk_in", "phone"] as const;
export type JobSource = (typeof JOB_SOURCES)[number];

export const QUOTE_LINE_KINDS = ["labour", "part", "other"] as const;
export type QuoteLineKind = (typeof QUOTE_LINE_KINDS)[number];
export const QUOTE_LINE_LABELS: Record<QuoteLineKind, string> = { labour: "Робота", part: "Запчастина", other: "Інше" };

/** Approval channels. portal/track_link are the client themselves; phone/in_person are a manager recording the client's word. */
export const APPROVAL_CHANNELS = ["portal", "track_link", "phone", "in_person"] as const;
export type ApprovalChannel = (typeof APPROVAL_CHANNELS)[number];
export const STAFF_APPROVAL_CHANNELS: readonly ApprovalChannel[] = ["phone", "in_person"];

export const CANCELLATION_KINDS = ["declined", "manager"] as const;
export type CancellationKind = (typeof CANCELLATION_KINDS)[number];

export const QUOTE_VALIDITY_DAYS = 7;

export const LIMITS = {
    description: { min: 5, max: 1000 },
    note: { min: 3, max: 2000 },
    reason: { min: 3, max: 500 },
    lineLabel: { max: 120 },
    maxLines: 30,
    maxQuantity: 1000,
    maxUnitKop: 100_000_000, // 1 000 000 ₴
    maxLabourMinutes: 24 * 60,
    deviceField: { max: 60 },
    clientNote: { max: 1000 },
} as const;

/** Events whose text may be shown on the public tracking page. Free text never is. */
export const PUBLIC_EVENT_LABELS: Record<string, string> = {
    created: "Заявку отримано",
    register: "Пристрій прийнято в сервіс",
    claim: "Майстер приступив до діагностики",
    assign: "Майстер приступив до діагностики",
    issue_quote: "Кошторис готовий — потрібне ваше рішення",
    approve_quote: "Кошторис погоджено",
    decline_quote: "Кошторис відхилено",
    start_repair: "Ремонт розпочато",
    request_part: "Очікуємо запчастину",
    parts_arrived: "Запчастину отримано, ремонт триває",
    submit_qa: "Ремонт завершено, проводимо перевірку",
    qa_reject: "Триває доопрацювання",
    qa_accept: "Готово до видачі",
    mark_paid: "Оплату зараховано",
    close: "Пристрій видано. Дякуємо!",
    cancel: "Заявку скасовано",
    undo_cancel: "Скасування відмінено",
};

// ─── Intake data (structured, so it can be filtered and counted later) ───

export const FAULT_CATEGORIES = ["no_coffee", "leak", "noise", "grinder", "milk_system", "error_code", "descale", "no_power", "other"] as const;
export type FaultCategory = (typeof FAULT_CATEGORIES)[number];
export const FAULT_LABELS: Record<FaultCategory, string> = {
    no_coffee: "Не заварює каву",
    leak: "Протікає",
    noise: "Шумить або вібрує",
    grinder: "Кавомолка",
    milk_system: "Капучинатор",
    error_code: "Помилка на дисплеї",
    descale: "Чистка / декальцинація",
    no_power: "Не вмикається",
    other: "Інше",
};

/** What was left with the shop together with the machine. */
export const ACCESSORIES = ["water_tank", "drip_tray", "bean_hopper", "brew_unit", "milk_jug", "power_cable"] as const;
export type Accessory = (typeof ACCESSORIES)[number];
export const ACCESSORY_LABELS: Record<Accessory, string> = {
    water_tank: "Бак для води",
    drip_tray: "Піддон",
    bean_hopper: "Контейнер для зерна",
    brew_unit: "Заварювальний блок",
    milk_jug: "Глечик для молока",
    power_cable: "Кабель живлення",
};

/** Missing components reported at creation, separate from the legacy received-accessory inventory. */
export const MISSING_ACCESSORIES = ["power_cable", "bean_hopper", "drip_tray", "cappuccinatore"] as const;
export type MissingAccessory = (typeof MISSING_ACCESSORIES)[number];
export const MISSING_ACCESSORY_LABELS = {
    power_cable: "Кабель живлення",
    bean_hopper: "Бункер",
    drip_tray: "Піддон",
    cappuccinatore: "Капучинатор",
} satisfies Record<MissingAccessory, string>;

/** Canonical brand spellings. Free input is matched against these (case/space/apostrophe-insensitive) and stored canonically. */
export const KNOWN_BRANDS = ["Saeco", "Philips", "DeLonghi", "Siemens", "Bosch", "Krups", "Jura", "Melitta", "Nivona", "Gaggia", "Rancilio", "Franke", "Miele", "Smeg", "Tefal"] as const;

// ─── Workload and distribution ───

/** A master may hold at most this many active jobs when taking work themselves (a manager or admin can assign beyond it). */
export const MASTER_WIP_LIMIT = 8;
/** Statuses in which a job occupies the master (work in progress). */
export const MASTER_ACTIVE_STATUSES: readonly RepairStatus[] = ["diagnosing", "quoted", "approved", "in_repair", "waiting_parts", "qa"];
/** A quote the client has not answered for this long is flagged for a follow-up call. */
export const QUOTE_FOLLOW_UP_HOURS = 24;

/** Draft workshop thresholds for physical intake age, independent of the urgent SLA. */
export const INTAKE_AGE_POLICY = { timeZone: "Europe/Kyiv", amberDays: 3, redDays: 5 } as const;

export const ATTACHMENT_LIMITS = {
    maxBytes: 4_000_000, // Vercel caps request bodies at ~4.5 MB; the browser downsizes photos before upload
    maxPerJob: 12,
    types: ["image/jpeg", "image/png", "image/webp"],
} as const;
export const ATTACHMENT_KINDS = ["intake", "diagnosis", "repair", "other"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];
export const ATTACHMENT_KIND_LABELS: Record<AttachmentKind, string> = { intake: "При прийманні", diagnosis: "Діагностика", repair: "Ремонт", other: "Інше" };

/** The five steps a client sees on their progress bar. */
export const CLIENT_STEPS = ["Прийнято", "Діагностика", "Кошторис", "Ремонт", "Готово"] as const;

export type Ball = "manager" | "workshop" | "client" | "none";
export const BALL_LABELS: Record<Ball, string> = { manager: "Менеджер", workshop: "Майстерня", client: "Клієнт", none: "—" };
