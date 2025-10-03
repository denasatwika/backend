// src/seeds/employees.ts
import { eq } from "drizzle-orm"
import { randomUUID } from "node:crypto"

import { db } from "../../src/db/db"
import {
  employees,
  departments,
} from "../../src/db/schema"
import { ensureBy, findOneBy, whereEq } from "./utils"

async function getDepartmentId(code: string) {
  const row = await findOneBy(db, departments, eq(departments.code, code))
  if (!row) {
    throw new Error(`Department with code ${code} not found. Seed departments first.`)
  }
  return row.id
}

interface EmployeeSeed {
  fullName: string
  email: string
  phone: string
  employmentType: 'FULL_TIME' | 'PROBATION' | 'INTERN'
  level: 'EMPLOYEE' | 'SUPERVISOR' | 'CHIEF' | 'HR'
  departmentCode: string
  isActive: boolean
}

const items: readonly EmployeeSeed[] = [
  {
    fullName: "Alice Production",
    email: "alice.production@example.com",
    phone: "+62-811-111-111",
    employmentType: "FULL_TIME",
    level: "EMPLOYEE",
    departmentCode: "PROD",
    isActive: true,
  },
  {
    fullName: "Bob Supervisor",
    email: "bob.supervisor@example.com",
    phone: "+62-811-222-222",
    employmentType: "FULL_TIME",
    level: "SUPERVISOR",
    departmentCode: "PROD",
    isActive: true,
  },
  {
    fullName: "Cara Business",
    email: "cara.business@example.com",
    phone: "+62-811-333-333",
    employmentType: "PROBATION",
    level: "EMPLOYEE",
    departmentCode: "BUS",
    isActive: true,
  },
  {
    fullName: "Dedi Business Lead",
    email: "dedi.lead@example.com",
    phone: "+62-811-444-444",
    employmentType: "FULL_TIME",
    level: "CHIEF",
    departmentCode: "BUS",
    isActive: true,
  },
  {
    fullName: "Eka Operations",
    email: "eka.ops@example.com",
    phone: "+62-811-555-555",
    employmentType: "INTERN",
    level: "EMPLOYEE",
    departmentCode: "OPR",
    isActive: true,
  },
  {
    fullName: "Alex Mabar",
    email: "alex.mabar@example.com",
    phone: "+62-812-345-678",
    employmentType: "FULL_TIME",
    level: "EMPLOYEE",
    departmentCode: "PROD",
    isActive: true,
  },
  {
    fullName: "Fajar Operations Manager",
    email: "fajar.manager@example.com",
    phone: "+62-811-666-666",
    employmentType: "FULL_TIME",
    level: "HR",
    departmentCode: "OPR",
    isActive: true,
  },
] as const

export async function seedEmployees() {
  for (const row of items) {
    const departmentId = await getDepartmentId(row.departmentCode)

    await ensureBy(db, employees, whereEq(employees.email, row.email), {
      id: randomUUID(),
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      employmentType: row.employmentType,
      level: row.level,
      departmentId,
      isActive: row.isActive,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    console.log(`👤 employees: ensured ${row.email}`)
  }
}
