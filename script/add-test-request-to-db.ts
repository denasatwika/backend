// script/add-test-request-to-db.ts
import { db } from '../src/db/db'
import { leaveRequests } from '../src/db/schema'
import { randomUUID } from 'node:crypto'

// This is the on-chain requestId we created
const ON_CHAIN_REQUEST_ID = '0x962f5eacc87e4b5ec7ad3c529d6b43b865cc0d3b2b3110b476f7611600a7a0bd'

// Using Alice Production employee
const EMPLOYEE_ID = 'ef204fbd-f45b-4e65-9498-993b68db7ef1'

async function addTestRequest() {
  console.log('Adding test request to database...\n')

  // Check if employee exists
  const employee = await db.query.employees.findFirst({
    where: (employees, { eq }) => eq(employees.id, EMPLOYEE_ID),
  })

  if (!employee) {
    console.error('❌ Employee not found with ID:', EMPLOYEE_ID)
    console.log('\nRun this query to find an employee ID:')
    console.log('  SELECT id, full_name, email FROM employees LIMIT 5;')
    process.exit(1)
  }

  console.log('✅ Found employee:', employee.fullName, `(${employee.email})`)

  // Generate a new UUID for the database record
  const dbRequestId = randomUUID()

  console.log('Database Request ID:', dbRequestId)
  console.log('On-chain Request ID:', ON_CHAIN_REQUEST_ID)
  console.log('')

  // Create the test request
  const [created] = await db
    .insert(leaveRequests)
    .values({
      id: dbRequestId,
      requesterId: EMPLOYEE_ID,
      status: 'PENDING',
      leaveType: 'Cuti',
      leaveStartDate: new Date('2025-12-01'),
      leaveEndDate: new Date('2025-12-05'),
      leaveDays: 5,
      leaveReason: 'Test leave request for gasless forwarder approval system',
      notes: `On-chain requestId: ${ON_CHAIN_REQUEST_ID}`,
    })
    .returning()

  console.log('✅ Test request created!')
  console.log('   DB ID:', created.id)
  console.log('   Type:', created.leaveType)
  console.log('   Days:', created.leaveDays)
  console.log('   Status:', created.status)
  console.log('\nℹ️  IMPORTANT: When approving, use this request ID:')
  console.log(`   ${ON_CHAIN_REQUEST_ID}`)
  console.log('\nYou can now see this request at /user/approvals!')

  process.exit(0)
}

addTestRequest().catch((error) => {
  console.error('Error:', error)
  process.exit(1)
})
