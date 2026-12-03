import { ApiResponse } from '../../../../core/api';
import {
  AnalyticsParams,
  AnalyticsSummaryResponse,
  ArrivalRateResponse,
  AvgParkingDurationResponse,
  OccupancyTimelinePoint,
  OccupancyTimelineResponse,
  PeakHoursResponse,
  SlotHeatmapResponse,
} from '../../hook/useAnalytics';
import { SlotLatestStatus } from '../../hook/useSlot';

export const IsMockEnabled = () => import.meta.env.VITE_DEBUG_IS_MOCK === 'true';

const TOTAL_SLOTS = 60;

// Deterministic PRNG so figures stay identical across reloads.
const Rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// Typical campus weekday: overnight lull, morning climb, midday plateau, evening drain.
const HOURLY_CURVE = [
  0.08, 0.06, 0.05, 0.05, 0.06, 0.1, 0.22, 0.45, 0.68, 0.85, 0.91, 0.88, 0.79, 0.86, 0.89, 0.83,
  0.66, 0.48, 0.34, 0.25, 0.19, 0.15, 0.12, 0.1,
];

const SlotName = (i: number) => `P${i + 1}`;

const OccupancyAt = (date: Date, rand: () => number) => {
  const day = date.getUTCDay();
  const weekendFactor = day === 0 || day === 6 ? 0.42 : 1;
  const base = HOURLY_CURVE[date.getUTCHours()] * weekendFactor;
  const noise = (rand() - 0.5) * 0.08;
  return Math.min(0.98, Math.max(0.02, base + noise));
};

const StepMs = (granularity: AnalyticsParams['granularity']) => {
  if (granularity === 'week') return 7 * 24 * 60 * 60 * 1000;
  if (granularity === 'day') return 24 * 60 * 60 * 1000;
  return 60 * 60 * 1000;
};

// Day/week buckets average the underlying hourly curve rather than sampling one hour.
const BucketOccupancy = (start: Date, stepMs: number, rand: () => number) => {
  const hours = Math.min(Math.round(stepMs / (60 * 60 * 1000)), 168);
  if (hours <= 1) return OccupancyAt(start, rand);

  let sum = 0;
  for (let h = 0; h < hours; h++) {
    sum += OccupancyAt(new Date(start.getTime() + h * 60 * 60 * 1000), rand);
  }
  return sum / hours;
};

const RangeOf = (params: AnalyticsParams) => {
  const to = params.to ? new Date(params.to) : new Date();
  const from = params.from ? new Date(params.from) : new Date(to.getTime() - 7 * 86400000);
  return { from, to };
};

const BuildTimeline = (areaId: number, params: AnalyticsParams): OccupancyTimelinePoint[] => {
  const { from, to } = RangeOf(params);
  const rand = Rng(areaId + from.getTime());

  // Widen the bucket rather than truncating, so a very long range still spans the
  // whole window instead of showing only its first slice.
  const maxBuckets = 2000;
  const requested = StepMs(params.granularity);
  const span = Math.max(to.getTime() - from.getTime(), requested);
  const stepMs = Math.max(requested, Math.ceil(span / maxBuckets));

  const points: OccupancyTimelinePoint[] = [];

  for (let t = from.getTime(); t <= to.getTime(); t += stepMs) {
    const start = new Date(t);
    const rate = BucketOccupancy(start, stepMs, rand);
    const occupiedCount = Math.round(rate * TOTAL_SLOTS);
    points.push({
      timestamp: start.toISOString(),
      occupancyRate: rate,
      occupiedCount,
      totalSlots: TOTAL_SLOTS,
      sessionCount: Math.max(1, Math.round(occupiedCount * 0.6)),
    });
  }
  return points;
};

export const MockApiResponse = <T>(data: T): ApiResponse<T> => ({
  success: true,
  code: 200,
  message: 'Success (mock)',
  timestamp: Date.now(),
  data,
});

export const MockOccupancyTimeline = (
  areaId: number,
  params: AnalyticsParams,
): OccupancyTimelineResponse => {
  const { from, to } = RangeOf(params);
  return {
    areaId,
    from: from.toISOString(),
    to: to.toISOString(),
    granularity: params.granularity ?? 'hour',
    data: BuildTimeline(areaId, params),
  };
};

export const MockArrivalRate = (areaId: number, params: AnalyticsParams): ArrivalRateResponse => {
  const { from, to } = RangeOf(params);
  const timeline = BuildTimeline(areaId, params);
  const rand = Rng(areaId + 7);

  return {
    areaId,
    from: from.toISOString(),
    to: to.toISOString(),
    granularity: params.granularity ?? 'hour',
    // Arrivals track the rising edge of occupancy — growth plus natural churn.
    data: timeline.map((point, i) => {
      const previous = i > 0 ? timeline[i - 1].occupiedCount : point.occupiedCount;
      const growth = Math.max(0, point.occupiedCount - previous);
      const churn = Math.round(point.occupiedCount * 0.12 * rand());
      return { timestamp: point.timestamp, arrivals: growth + churn };
    }),
  };
};

const BuildSlotStats = (areaId: number) => {
  const rand = Rng(areaId + 13);
  return Array.from({ length: TOTAL_SLOTS }, (_, i) => {
    // Slots near the entrance fill first; utilisation decays down the lot.
    const positional = 0.95 - (i / TOTAL_SLOTS) * 0.7;
    const rate = Math.min(0.99, Math.max(0.05, positional + (rand() - 0.5) * 0.18));
    return { slotId: i + 1, slotName: SlotName(i), occupancyRate: rate };
  }).sort((a, b) => b.occupancyRate - a.occupancyRate);
};

export const MockSlotHeatmap = (areaId: number, params: AnalyticsParams): SlotHeatmapResponse => {
  const { from, to } = RangeOf(params);
  const totalEvents = 240;

  return {
    areaId,
    from: from.toISOString(),
    to: to.toISOString(),
    slots: BuildSlotStats(areaId).map((slot) => {
      const totalOccupied = Math.round(slot.occupancyRate * totalEvents);
      return {
        ...slot,
        totalOccupied,
        totalEmpty: totalEvents - totalOccupied,
        totalEvents,
      };
    }),
  };
};

export const MockAvgParkingDuration = (
  areaId: number,
  params: AnalyticsParams,
): AvgParkingDurationResponse => {
  const { from, to } = RangeOf(params);
  const rand = Rng(areaId + 29);

  const slots = BuildSlotStats(areaId).map((slot) => {
    const avg = 45 + slot.occupancyRate * 180 + (rand() - 0.5) * 30;
    return {
      slotId: slot.slotId,
      slotName: slot.slotName,
      avgDurationMinutes: avg,
      minDurationMinutes: Math.max(5, avg * 0.25),
      maxDurationMinutes: avg * 2.4,
      parkingCount: Math.round(slot.occupancyRate * 90) + 5,
    };
  });

  return {
    areaId,
    from: from.toISOString(),
    to: to.toISOString(),
    avgDurationMinutes: slots.reduce((sum, s) => sum + s.avgDurationMinutes, 0) / slots.length,
    slots,
  };
};

export const MockPeakHours = (areaId: number, params: AnalyticsParams): PeakHoursResponse => {
  const { from, to } = RangeOf(params);
  const rand = Rng(areaId + 41);

  return {
    areaId,
    from: from.toISOString(),
    to: to.toISOString(),
    data: HOURLY_CURVE.map((rate, hour) => ({
      hour,
      avgOccupancyRate: Math.min(0.98, Math.max(0.02, rate + (rand() - 0.5) * 0.06)),
    })),
  };
};

export const MockAnalyticsSummary = (
  areaId: number,
  params: AnalyticsParams,
): AnalyticsSummaryResponse => {
  const { from, to } = RangeOf(params);
  const timeline = BuildTimeline(areaId, params);
  const stats = BuildSlotStats(areaId);
  const arrivals = MockArrivalRate(areaId, params).data;

  const avgRate = timeline.reduce((sum, p) => sum + p.occupancyRate, 0) / (timeline.length || 1);

  // Per-bucket counts are hourly rates; scale by bucket width so totals reflect
  // elapsed time rather than how many buckets the chart happens to draw.
  const bucketHours =
    timeline.length > 1
      ? (new Date(timeline[1].timestamp).getTime() - new Date(timeline[0].timestamp).getTime()) /
        3600000
      : 1;

  // Peak is a property of the period, not the chart's bucket size — weekly buckets
  // would average the true peak away. Sample hourly over the tail of the range.
  const peakWindowMs = Math.min(to.getTime() - from.getTime(), 14 * 86400000);
  const peakSource = BuildTimeline(areaId, {
    from: new Date(to.getTime() - peakWindowMs).toISOString(),
    to: to.toISOString(),
    granularity: 'hour',
  });
  const peak = peakSource.reduce(
    (best, p) => (p.occupancyRate > best.occupancyRate ? p : best),
    peakSource[0],
  );

  return {
    areaId,
    areaName: `Area #${areaId}`,
    from: from.toISOString(),
    to: to.toISOString(),
    totalSessions: Math.round(timeline.reduce((sum, p) => sum + p.sessionCount, 0) * bucketHours),
    totalSlots: TOTAL_SLOTS,
    avgOccupancyRate: avgRate,
    peakOccupancyRate: peak?.occupancyRate ?? 0,
    peakTimestamp: peak?.timestamp ?? to.toISOString(),
    totalArrivals: Math.round(arrivals.reduce((sum, a) => sum + a.arrivals, 0) * bucketHours),
    avgParkingDurationMinutes: MockAvgParkingDuration(areaId, params).avgDurationMinutes,
    mostUsedSlot: stats[0],
    leastUsedSlot: stats[stats.length - 1],
  };
};

export const MockSlotLatestStatus = (areaId: number): SlotLatestStatus[] => {
  const now = Date.now();
  const rand = Rng(areaId + Math.floor(now / 60000));
  const currentRate = OccupancyAt(new Date(now), Rng(areaId));

  return Array.from({ length: TOTAL_SLOTS }, (_, i) => ({
    id: i + 1,
    name: SlotName(i),
    area_id: areaId,
    status: rand() < currentRate ? ('occupied' as const) : ('empty' as const),
    // Spread updates across the last couple of hours so the event log reads naturally.
    last_updated: new Date(now - Math.floor(rand() * 7200) * 1000).toISOString(),
  })).sort((a, b) => b.last_updated.localeCompare(a.last_updated));
};
