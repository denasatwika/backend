import { employeeRoleEnum } from '../db/schema'

type EmployeeRoleValue = (typeof employeeRoleEnum.enumValues)[number]
type EmployeeRoleLowercase = Lowercase<EmployeeRoleValue>

const ROLE_MAP: Record<string, EmployeeRoleValue> = {
  REQUESTER: 'USER',
  requester: 'USER',
  user: 'USER',
  USER: 'USER',
  approver: 'APPROVER',
  APPROVER: 'APPROVER',
  admin: 'ADMIN',
  ADMIN: 'ADMIN',
}

export const presentEmployeeRole = (role: string | null | undefined): EmployeeRoleValue => {
  if (!role) return 'USER'
  const mapped = ROLE_MAP[role]
  if (mapped) return mapped
  if (employeeRoleEnum.enumValues.includes(role as EmployeeRoleValue)) {
    return role as EmployeeRoleValue
  }
  return 'USER'
}

export const presentEmployeeRoleLowercase = (role: string | null | undefined): EmployeeRoleLowercase => {
  return presentEmployeeRole(role).toLowerCase() as EmployeeRoleLowercase
}

export type RoleArray = EmployeeRoleLowercase[]

const ROLE_HIERARCHY: EmployeeRoleValue[] = ['USER', 'APPROVER', 'ADMIN']

export const deriveRoles = (role: string | null | undefined): RoleArray => {
  const normalized = presentEmployeeRole(role)
  switch (normalized) {
    case 'ADMIN':
      return ['user', 'approver', 'admin']
    case 'APPROVER':
      return ['user', 'approver']
    default:
      return ['user']
  }
}

export const derivePrimaryRole = (role: string | null | undefined): EmployeeRoleLowercase => {
  return presentEmployeeRoleLowercase(role)
}
