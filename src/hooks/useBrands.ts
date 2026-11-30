import { useQuery } from '@tanstack/react-query';
import { api } from '../services/apiClient';

export function useBrands() {
  return useQuery({
    queryKey: ['brands'],
    queryFn: () => api.getBrands(),
  });
}
