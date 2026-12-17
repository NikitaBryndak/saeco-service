// Seeds system roles and (optionally) the first admin: SEED_ADMIN_PHONE=+380... SEED_ADMIN_PASSWORD=... npm run seed
import { seedSystemRoles, seedAdmin } from "../src/lib/seed";

const roles = await seedSystemRoles();
console.log(roles.created.length ? `Created roles: ${roles.created.join(", ")}` : "System roles already present.");

const phone = process.env.SEED_ADMIN_PHONE;
const password = process.env.SEED_ADMIN_PASSWORD;
if (phone && password) {
    const admin = await seedAdmin(phone, password);
    console.log(admin.created ? `Created admin ${admin.phoneNumber}` : `Admin ${admin.phoneNumber} already exists (unchanged).`);
}
process.exit(0);
