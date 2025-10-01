// src/seeds/utils.ts
import { eq, and } from "drizzle-orm";
import type { PgTableWithColumns } from "drizzle-orm/pg-core";
import type { InferSelectModel } from "drizzle-orm";

export async function findOneBy<TTable extends PgTableWithColumns<any>>(
    db: any,
    table: TTable,
    where: any
): Promise<InferSelectModel<TTable> | undefined> {
    const rows = await db.select().from(table).where(where).limit(1);
    return rows[0];
}

export async function ensureBy<TTable extends PgTableWithColumns<any>>(
    db: any,
    table: TTable,
    where: any,
    values: Record<string, any>
): Promise<InferSelectModel<TTable>> {
    const existing = await findOneBy(db, table, where);
    if (existing) return existing as any;
    await db.insert(table).values(values);
    const created = await findOneBy(db, table, where);
    if (!created) throw new Error(`Failed to upsert into ${table[Symbol.for("drizzle:Name") as keyof typeof table] || "table"}`);
    return created as any;
}

// Tiny where-builders for common unique keys
export const whereEq = (column: any, value: any) => eq(column, value);
export const whereAnd = (...exprs: any[]) => and(...exprs);
