import type { Routine } from "../../shared/bot";
import type { RoutineRecord, RoutineRun } from "../../shared/rpc";
import { tr } from "../i18n";
import { panelStrings } from "../i18n/panel";

export interface StopRunInput { botId: string; routineId: string; runId: string; }
export interface StopRunResult { run: RoutineRun; sessionReopened: boolean; }

/** One local request per exact run, released after both success and failure. */
export class RoutineStopRequests {
  private readonly pending = new Set<string>();

  request(input: StopRunInput, send: (input: StopRunInput) => Promise<StopRunResult>): Promise<StopRunResult> | null {
    const key = JSON.stringify([input.botId, input.routineId, input.runId]);
    if (this.pending.has(key)) return null;
    this.pending.add(key);
    return Promise.resolve().then(() => send(input)).finally(() => { this.pending.delete(key); });
  }
}

/** An old active run must remain stoppable even after many newer skips. */
export function visibleRoutineRuns(routines: readonly Routine[], records: Record<string, RoutineRecord>, recentLimit: number) {
  const entries = routines.flatMap((routine) => (records[routine.id]?.runs ?? []).map((run) => ({ run, routine })));
  const sorted = entries.sort((a, b) => Date.parse(b.run.startedAt) - Date.parse(a.run.startedAt));
  return [...sorted.filter(({ run }) => run.status === "running"), ...sorted.filter(({ run }) => run.status !== "running").slice(0, recentLimit)];
}

/** Reflect the authoritative outcome: a run can complete while Stop is in flight. */
export function routineStopNotice(result: StopRunResult): { message: string; variant?: "success" | "error" } {
  switch (result.run.status) {
    case "canceled": return { message: tr(panelStrings, result.sessionReopened ? "routines.stopNotice.stoppedReopened" : "routines.stopNotice.stopped"), variant: "success" };
    case "succeeded": return { message: tr(panelStrings, "routines.stopNotice.succeeded") };
    case "failed": return { message: result.run.error ? tr(panelStrings, "routines.stopNotice.failedWith", { error: result.run.error }) : tr(panelStrings, "routines.stopNotice.failed"), variant: "error" };
    case "skipped-busy":
    case "skipped-missed": return { message: tr(panelStrings, "routines.stopNotice.skipped") };
    case "running": return { message: tr(panelStrings, "routines.stopNotice.running"), variant: "error" };
  }
}
