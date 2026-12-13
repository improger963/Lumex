import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';

export function useBrands() {
  return useQuery({
    queryKey: queryKeys.brands,
    queryFn: () => api.getBrands(),
    staleTime: 60_000,
  });
}
