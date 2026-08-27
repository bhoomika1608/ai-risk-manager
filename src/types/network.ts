import type { RiskBand } from '@/types';

/**
 * The shape the 3D risk network renders (Design.md §6a).
 *
 * Deliberately small and serialisable: the scene is a client component and the data is
 * computed on the server, so this crosses that boundary as plain JSON. Nothing here is
 * decorative — every node is a real entity and every band is its computed score.
 */

export interface NetworkNode {
  id: string;
  kind: 'CUSTOMER' | 'DEVICE' | 'TRANSACTION';
  band: RiskBand;
  /** 0–1. Drives radius, so the eye lands on what scored highest. */
  weight: number;
  /** Members of a detected cluster share a group, and the scene lights them together. */
  group: number;
}

export interface NetworkLink {
  source: string;
  target: string;
}

export interface RiskNetwork {
  nodes: NetworkNode[];
  links: NetworkLink[];
  /** The cluster the scene highlights — the finding worth looking at. */
  focusGroup: number | null;
}
