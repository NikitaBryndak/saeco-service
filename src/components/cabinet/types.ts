import type { Ball, MissingAccessory, RepairStatus } from "@/config/repair";
import type { IntakeAge } from "@/lib/repair/flow";
import type { RepairWriteup } from "@/models/serviceJob";

/** Shapes returned by /api/jobs* (list item, staff detail, client detail). Optional fields exist only for some audiences. */
export interface Device { brand: string; model: string; serial?: string }
export interface Next { ball: Ball; label: string }
export interface ListItem {
    id: string; number: string; status: RepairStatus; statusLabel: string; cancelled: boolean; urgency: "normal" | "urgent";
    device: Device; clientName: string; clientPhone?: string; assignedMasterName?: string; totalKop: number | null;
    overdue: boolean; followUp: boolean; next: Next; idleHours: number; slaDueAt: string | null; faultCategory: string; step: number;
    intakeAge?: IntakeAge | null;
    createdAt: string; updatedAt: string;
    receivedAt?: string | null;
}
export interface Line { kind: "labour" | "part" | "other"; label: string; quantity: number; unitKop: number }
export interface Quote {
    version: number; lines: Line[]; discountPercent: number; discountKop: number; totalKop: number; clientNote: string; validUntil: string;
    approved?: boolean; approvedVersion?: number;
}
export interface TimelineItem { at: string; label?: string; text?: string; byName?: string; kind?: string; byRole?: string; public?: boolean }
export interface Detail {
    id: string; number: string; status: RepairStatus; statusLabel: string; urgency: "normal" | "urgent"; device: Device; description: string;
    faultCategory?: string; accessories?: string[]; missingAccessories?: MissingAccessory[]; next?: Next; step?: number; source?: string;
    clientName?: string; clientPhone?: string; assignedMaster?: string | null; assignedMasterName?: string; diagnosis?: string; proposedLines?: Line[];
    quote: Quote | null; intakeNote?: string; partNote?: string; workNote?: string; labourMinutes?: number | null; qaRejectReason?: string;
    repairWriteup?: RepairWriteup | null; version?: number; payableKop?: number;
    receivedAt?: string | null; intakeAge?: IntakeAge | null; benchStartedAt?: string | null; repairStartedAt?: string | null;
    slaDueAt?: string | null; createdAt: string; updatedAt: string;
    cancellation?: { kind: string; reason?: string } | null; cancelled?: { kind: string } | null;
    actions: string[]; timeline: TimelineItem[];
}
export interface Photo { id: string; kind: string; caption: string; clientVisible: boolean; size: number; name: string; uploadedByName: string; createdAt: string; mine: boolean }
export interface Related { id: string; number: string; status: RepairStatus; statusLabel: string; cancelled: boolean; device: Device; createdAt: string; totalKop: number | null }

export type BoardMode = "client" | "front" | "workshop";
