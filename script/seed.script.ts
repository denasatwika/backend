#!/usr/bin/env bun
import { db, pool } from '../src/db/db'
import {
    departments, roles, users, wallets
} from '../src/db/schema'
import { eq, sql, and } from 'drizzle-orm'
import type { AnyPgTable } from 'drizzle-orm/pg-core'
import { count } from 'drizzle-orm'
import * as bcrypt from 'bcryptjs'


const id = () => crypto.randomUUID()
const thisYear = new Date().getFullYear()

async function main() {
    // Seeding Department
    const deptNames = ['Production', 'Business', 'Operational']
    const deptCodes = ['PROD', 'BUS', 'OP']

    if (deptNames.length !== deptCodes.length) {
        throw new Error('deptNames and deptCodes must have the same length')
    }

    const deptIds: Record<(typeof deptNames)[number], string> = {} as any

    for (let index = 0; index < deptNames.length; index++) {
        const name = deptNames[index]
        const code = deptCodes[index]

        const [row] = await db.insert(departments)
            .values({ id: id(), name, code })
            .onConflictDoUpdate({
                target: departments.name,
                set: { code },
            })
            .returning()

        if (row) {
            deptIds[name] = row.id
        } else {
            const [found] = await db.select().from(departments).where(eq(departments.name, name))
            deptIds[name] = found.id
        }
    }

    // Seeding Role
    const roleName = ['Requester', 'Approver']
    const roleCode = ['REQ', 'APP']

    if (roleName.length !== roleCode.length) {
        throw new Error('roleName and roleCode must have the same length')
    }

    const roleIds: Record<(typeof roleName)[number], string> = {} as any

    for (let index = 0; index < roleName.length; index++) {
        const name = roleName[index]
        const code = roleCode[index]

        const [row] = await db.insert(roles)
            .values({ id: id(), name, code })
            .onConflictDoUpdate({
                target: departments.name,
                set: { code },
            })
            .returning()

        if (row) {
            roleIds[name] = row.id
        } else {
            const [found] = await db.select().from(roles).where(eq(roles.name, name))
            roleIds[name] = found.id
        }
    }

    
}