// src/seeds/departments.ts
import { db } from "../../src/db/db";
import { departments } from "../../src/db/schema";
import { whereEq, ensureBy } from "./utils";
import { randomUUID } from "node:crypto";

export async function seedDepartments() {
    const items = [
        { name: "Production", code: "PROD", description: "Production unit" },
        { name: "Business", code: "BUS", description: "Business and sales" },
        { name: "Operational", code: "OPR", description: "Operations" },
    ];

    for (const row of items) {
        await ensureBy(
            db,
            departments,
            whereEq(departments.code, row.code),
            {
                id: randomUUID(),
                name: row.name,
                code: row.code,
                description: row.description ?? null,
            }
        );
        console.log(`🏢 departments: ensured ${row.code}`);
    }
}
