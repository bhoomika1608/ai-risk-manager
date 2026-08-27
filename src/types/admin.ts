/** DTOs for the administration surfaces (PRD §6.12). */

export interface DemoResetResult {
  casesRemoved: number;
  decisionsRemoved: number;
  investigationsRemoved: number;
  generationsRemoved: number;
  rulesRestored: number;
  alertsReopened: number;
  durationMs: number;
}
