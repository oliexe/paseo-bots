import { aggregateBuckets, BUCKET_PRIORITY, chatBucket, type ChatBucket, type ChatBucketInput } from "../../shared/sidebar";
import type { PaseoAgent } from "../paseo";
import { PARENT_AGENT_LABEL } from "../../shared/chat";
import { REPORT_TO_CHAT_LABEL } from "../../shared/handoff";

export type UrgentSubagentBucket = Exclude<ChatBucket, "done">;

const URGENT_BUCKETS: readonly UrgentSubagentBucket[] = BUCKET_PRIORITY.filter(
  (bucket): bucket is UrgentSubagentBucket => bucket !== "done",
);

export interface SubagentSummary {
  total: number;
  bucket: ChatBucket;
  counts: { bucket: UrgentSubagentBucket; count: number }[];
}

/** Summarizes a chat's delegated subagents into an aggregate state and per-bucket counts. */
export function summarizeSubagents(agents: readonly ChatBucketInput[]): SubagentSummary {
  const tallied = new Map<UrgentSubagentBucket, number>();
  const buckets: ChatBucket[] = [];
  for (const agent of agents) {
    const bucket = chatBucket(agent);
    buckets.push(bucket);
    if (bucket !== "done") tallied.set(bucket, (tallied.get(bucket) ?? 0) + 1);
  }
  const counts: { bucket: UrgentSubagentBucket; count: number }[] = [];
  for (const bucket of URGENT_BUCKETS) {
    const count = tallied.get(bucket) ?? 0;
    if (count > 0) counts.push({ bucket, count });
  }
  return {
    total: agents.length,
    bucket: aggregateBuckets(buckets),
    counts,
  };
}

/** Returns the most specific model or provider tag for a subagent row subtitle. */
export function subagentModelLabel(agent: Pick<PaseoAgent, "provider" | "model">): string | null {
  const model = agent.model?.trim();
  if (model) return model;
  const provider = agent.provider?.trim();
  return provider || null;
}

/** A delegated project agent that was detached from the bot chat but still reports back to it. */
export function isDetachedSubagent(agent: Pick<PaseoAgent, "labels">): boolean {
  return !!agent.labels?.[REPORT_TO_CHAT_LABEL] && !agent.labels?.[PARENT_AGENT_LABEL];
}

/** Whether a delegated subagent currently accepts an interactive stop signal. */
export function canStopSubagent(agent: Pick<PaseoAgent, "status">): boolean {
  return agent.status === "running" || agent.status === "initializing";
}
