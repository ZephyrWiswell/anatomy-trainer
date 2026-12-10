export type Side = 'left' | 'right';

export type Target =
  | { kind: 'mesh'; node: string }
  | { kind: 'landmark'; node: string; point: [number, number, number]; radius: number };

export interface Item {
  id: string;
  answer: string;
  side?: Side;
  aliases: string[];
  target: Target;
}

export interface Unit {
  id: string;
  title: string;
  order: number;
  model: string;
  items: Item[];
}
