export interface Show {
  id: number;
  date: string;
}
export interface Seat {
  code: string;
  cents: number;
  status: "open" | "taken" | "mine";
}
export interface Ticket {
  id: string;
  show: number;
  seats: string[];
  total: number;
}
export interface Snapshot {
  shows: Show[];
  show: number;
  now: number;
  position: number;
  seats: Seat[];
  hold: { token: string; expires: number } | null;
  orders: Ticket[];
}
export const tiers = [
  { name: "Premium", cents: 14500, color: "purple" },
  { name: "Standard", cents: 9500, color: "blue" },
  { name: "Value", cents: 6500, color: "teal" },
] as const;
export const limit = 6;
export const fee = 500;
export const rows = "ABCDEFGHIJ";
export const width = 14;
