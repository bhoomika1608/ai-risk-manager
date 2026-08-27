'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import type { NetworkNode, RiskNetwork } from '@/types/network';

/**
 * Loads the WebGL scene on the client only, and gives it somewhere to go.
 *
 * three.js is roughly half a megabyte and has no business in the bundle of a page that
 * does not draw. Dynamic-importing it here keeps `/alerts`, `/cases` and the rest exactly
 * as light as they were, and the reserved height means nothing shifts when it arrives.
 */
const RiskNetwork = dynamic(() => import('./risk-network').then((module) => module.RiskNetwork), {
  ssr: false,
  loading: () => null,
});

export function NetworkScene({
  network,
  height,
  spin,
  focusOffset,
  distance,
  /**
   * Whether a click opens the entity. False on sign-in, where the network is generated
   * and there is nothing behind a node to open — offering a click that goes nowhere is
   * worse than offering none.
   */
  navigable = false,
  className,
}: {
  network: RiskNetwork;
  height: number;
  spin?: number;
  focusOffset?: [number, number, number];
  distance?: number;
  navigable?: boolean;
  className?: string;
}) {
  const router = useRouter();

  const open = useCallback(
    (node: NetworkNode) => {
      // Transactions are investigated through their own detail page; customers and devices
      // open the workspace directly.
      const path =
        node.kind === 'TRANSACTION'
          ? (`/transactions/${node.id}` as const)
          : (`/investigations/${node.kind}/${node.id}` as const);
      router.push(path);
    },
    [router],
  );

  if (network.nodes.length === 0) return null;

  return (
    <div style={{ height }} className={className}>
      <RiskNetwork
        network={network}
        height={height}
        {...(spin === undefined ? {} : { spin })}
        {...(focusOffset === undefined ? {} : { focusOffset })}
        {...(distance === undefined ? {} : { distance })}
        {...(navigable ? { onSelect: open } : {})}
      />
    </div>
  );
}
