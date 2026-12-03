import { useCallback } from 'react';
import { apiFetch, ApiResponse } from '../../../core/api';
import { IsMockEnabled, MockApiResponse, MockSlotLatestStatus } from '../helper/mock';
import { UseStoreGlobalPersist } from '../store/persist';
import { useApiQuery } from './useApiQuery';

export type SlotStatus = 'occupied' | 'empty';

export type SlotLatestStatus = {
  id: number;
  name: string;
  area_id: number;
  status: SlotStatus;
  last_updated: string;
};

// GET /slot/latest-status?area={areaId}
export const useSlotLatestStatus = (areaId: number) => {
  // This endpoint requires auth, unlike the public analytics ones. Without a token
  // it 401s, and apiFetch clears the token on 401 — so don't poll while signed out.
  const { accessToken } = UseStoreGlobalPersist(['accessToken']);

  const queryFn = useCallback(
    () =>
      IsMockEnabled()
        ? Promise.resolve(MockApiResponse(MockSlotLatestStatus(areaId)))
        : apiFetch<SlotLatestStatus[]>(`/slot/latest-status?area=${areaId}`, { isPublic: false }),
    [areaId],
  );
  return useApiQuery<ApiResponse<SlotLatestStatus[]>>(queryFn, {
    enabled: !!areaId && (IsMockEnabled() || !!accessToken),
    pollingInterval: 5000,
  });
};
