import { db } from "../../src/db/db"
import { departments, employees, departmentApprovers } from "../../src/db/schema"
import { randomUUID } from "node:crypto"

export async function seedDepartmentApprovers() {
    console.log("🌱 Seeding department_approvers...")

    // const [prod, bus, opr] = await Promise.all([
    const [prod] = await Promise.all([
        db.query.departments.findFirst({ where: (d, { eq }) => eq(d.code, "PROD") }),
        // db.query.departments.findFirst({ where: (d, { eq }) => eq(d.code, "BUS") }),
        // db.query.departments.findFirst({ where: (d, { eq }) => eq(d.code, "OPR") }),
    ])

    // if (!prod || !bus || !opr) throw new Error("Departments belum disetup!")
    if (!prod) throw new Error("Departments belum disetup!")

    const allEmployees = await db.select().from(employees)
    const find = (level: string, deptId: string) =>
        allEmployees.find(e => e.level === level && e.departmentId === deptId)

    const prodSup = find("SUPERVISOR", prod.id)
    const prodChief = find("CHIEF", prod.id)
    const hrGlobal = allEmployees.find(e => e.level === "HR")

    if (!prodSup || !prodChief || !hrGlobal)
        throw new Error("Belum ada karyawan dengan level yang sesuai untuk department PROD")

    await db.insert(departmentApprovers).values([
        { id: randomUUID(), departmentId: prod.id, employeeId: prodSup.id, approverStage: 1 },
        { id: randomUUID(), departmentId: prod.id, employeeId: prodChief.id, approverStage: 2 },
        { id: randomUUID(), departmentId: prod.id, employeeId: hrGlobal.id, approverStage: 3 },
    ])

    console.log("✅ Done seeding department_approvers.")
}

if (import.meta.main) {
    seedDepartmentApprovers()
        .then(() => process.exit(0))
        .catch((err) => {
            console.error(err)
            process.exit(1)
        })
}
