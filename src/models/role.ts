import mongoose, { Schema } from "mongoose";

/**
 * Dynamic access role. A role grants whole groups (config/access.ts) and may override single pages:
 *   pageOverrides[page] === true  → granted even if its group is off
 *   pageOverrides[page] === false → denied even if its group is on
 *   absent                        → follows the group
 */
export interface IRole {
    slug: string;
    name: string;
    description?: string;
    isSystem: boolean;
    groups: string[];
    pageOverrides: Record<string, boolean>;
    createdAt?: Date;
    updatedAt?: Date;
}

const roleSchema = new Schema(
    {
        slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
        name: { type: String, required: true, trim: true },
        description: { type: String, default: "" },
        isSystem: { type: Boolean, default: false },
        groups: { type: [String], default: [] },
        pageOverrides: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true, minimize: false },
);

const Role = (mongoose.models.Role as mongoose.Model<IRole>) || mongoose.model<IRole>("Role", roleSchema);
export default Role;
