export const states = ["requested","accepted","arrived","started","finished","cancelled"] as const;
export type TripState = typeof states[number];
const transitions: Record<TripState, readonly TripState[]> = {
  requested: ["accepted","cancelled"],
  accepted: ["arrived","cancelled"],
  arrived: ["started","cancelled"],
  started: ["finished"],
  finished: [],
  cancelled: []
};
export const canTransition = (from: TripState, to: TripState): boolean =>
  transitions[from]?.includes(to) ?? false;
