import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { normalizeRole, type Role } from './roles'

interface OperatorMe {
  user_id: string
  role: string
  role_label: string
  scopes: string[]
  can_write: boolean
}

/**
 * Giriş yapmış yöneticinin rolü. Rol gobit yetkilerinden gelir
 * (`admin` yetkisi → Yönetici, yalnız pazar yeri yetkisi → Personel).
 */
export function useCurrentUser(): { userId?: string; role: Role; canWrite: boolean; isLoading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: ['current-user'],
    queryFn: () => api.get<OperatorMe>('/admin/v1/marketplace/me'),
    staleTime: 5 * 60 * 1000,
  })
  return {
    userId: data?.user_id,
    role: normalizeRole(data?.role),
    canWrite: data?.can_write ?? false,
    isLoading,
  }
}
