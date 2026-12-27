import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => undefined;

/**
 * Returns `false` during SSR and initial hydration, then `true` once mounted in
 * the browser. Use this to guard time-zone or clock-dependent UI so server HTML
 * and client hydration always match.
 */
export function useInBrowser(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
}
