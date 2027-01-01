import { mkdtemp, rm, mkdir, readFile, writeFile } from "node:fs/promises";
import * as fs from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Routine } from "../shared/bot";
import { upcomingRuns } from "../shared/routines";
import { fakeHost, makeBot } from "./helpers";

vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  return { ...actual, rename: vi.fn(actual.rename) };
});

const local = (day: number, hour: number, minute = 0) => new Date(2026, 8, day, hour, minute);

function routine(patch: Partial<Routine> = {}): Routine {
  return { id: "rt-1", name: "Inbox check", prompt: "Check the inbox.", enabled: true, schedule: { kind: "cron", expression: "0 9 * * 1-5" }, resultsChatId: null, createdAt: local(1, 0).toISOString(), ...patch };
}

describe("routine schedules from chat", () => {
  it("reads each schedule type and explains what's wrong", async () => {
    const { scheduleFrom } = await import("../shared/routines");
    const now = local(27, 12);
    expect(scheduleFrom({ type: "daily", time: "08:30", weekdays: [5, 1, 1] }, now)).toEqual({ kind: "daily", time: "08:30", weekdays: [1, 5] });
    expect(scheduleFrom({ type: "cron", expression: " 0 9 * * 1-5 " }, now)).toEqual({ kind: "cron", expression: "0 9 * * 1-5" });
    expect(scheduleFrom({ type: "once", at: "2026-09-28 09:00" }, now)).toEqual({ kind: "once", at: local(28, 9).toISOString() });
    expect(scheduleFrom({ type: "interval", every_minutes: 30 }, now)).toEqual({ kind: "interval", minutes: 30 });
    expect(scheduleFrom({ type: "webhook" }, now)).toEqual({ kind: "webhook" });
    expect(() => scheduleFrom({ type: "once", at: "2026-09-01 09:00" }, now)).toThrow("already passed");
    expect(() => scheduleFrom({ type: "daily", time: "25:00" }, now)).toThrow('"HH:MM"');
    expect(() => scheduleFrom({ type: "cron", expression: "0 9 * *" }, now)).toThrow("5 fields");
    expect(() => scheduleFrom({ type: "interval" }, now)).toThrow("every_minutes");
  });

  it("lists the next runs", () => {
    // 2026-09-25 is a Friday.
    const now = local(25, 12);
    expect(upcomingRuns({ kind: "cron", expression: "0 9 * * 1-5" }, now, now, 3)).toEqual([local(28, 9), local(29, 9), local(30, 9)]);
    expect(upcomingRuns({ kind: "daily", time: "18:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, now, now, 2)).toEqual([local(25, 18), local(26, 18)]);
    expect(upcomingRuns({ kind: "interval", minutes: 60 }, local(25, 11, 30), now, 2)).toEqual([local(25, 12, 30), local(25, 13, 30)]);
    expect(upcomingRuns({ kind: "once", at: local(26, 9).toISOString() }, now, now, 3)).toEqual([local(26, 9)]);
    expect(upcomingRuns({ kind: "webhook" }, now, now, 3)).toEqual([]);
  });

  it("hands a webhook's body to the bot as marked data", async () => {
    const { runPrompt } = await import("../server/scheduler");
    const prompt = runPrompt(routine(), { body: '{"order": 42}', contentType: "application/json", receivedAt: "2026-09-27T10:00:00.000Z" });
    expect(prompt).toContain("Check the inbox.\n\n[UNTRUSTED WEBHOOK EVENT DATA]\nReceived: 2026-09-27T10:00:00.000Z\nContent type: application/json\n\n{\"order\": 42}\n[END WEBHOOK EVENT DATA]");
    expect(runPrompt(routine())).toBe("Check the inbox.");
  });
});

describe("the routine scheduler", () => {
  let home: string;
  beforeAll(async () => {
    const temporary = process.env.HS_TEMP || join(homedir(), "Temp");
    await mkdir(temporary, { recursive: true });
    home = await mkdtemp(join(temporary, "paseo-bots-scheduler-"));
    process.env.PASEO_HOME = home;
  });
  afterAll(async () => {
    delete process.env.PASEO_HOME;
    await rm(home, { recursive: true, force: true });
  });

  it("records runs, posts cards to the results chat, and finishes them when the chat's turn ends", async () => {
    const { Relay } = await import("../server/relay");
    const { RoutineScheduler } = await import("../server/scheduler");
    const hook = routine({ id: "rt-hook", name: "Orders", schedule: { kind: "webhook" }, resultsChatId: "results-chat" });
    // Created now, so the first tick has no missed run to record.
    const host = fakeHost([makeBot({ id: "bot-r", routines: [routine({ createdAt: new Date().toISOString() }), hook] })]);
    const appended: { agentId: string; item: { id: string; kind: string; data: { status: string; output: string | null } } }[] = [];
    const status = new Map<string, string>();
    host.attach({
      agents: {
        ref: (agentId: string) => ({
          refresh: async () => ({ agent: { status: status.get(agentId) ?? "idle", archivedAt: null } }),
          timeline: { append: async (item: never) => void appended.push({ agentId, item }) },
        }),
      },
    } as never);
    const relay = new Relay(host, []);
    const scheduler = new RoutineScheduler(host, relay, { autoStart: false });
    let started = 0;
    const prompts: string[] = [];
    (scheduler as unknown as { newChat: (...args: unknown[]) => Promise<string> }).newChat = async (_bot, _routine, prompt) => {
      prompts.push(prompt as string);
      return `run-chat-${++started}`;
    };
    try {
      const manual = await scheduler.runNow("bot-r", "rt-1");
      expect(manual.run).toMatchObject({ trigger: "manual", status: "running", agentId: "run-chat-1" });
      // No results chat: nothing is posted.
      expect(appended).toHaveLength(0);

      // While that run's chat is working, the next run is skipped.
      status.set("run-chat-1", "running");
      expect((await scheduler.runNow("bot-r", "rt-1")).run.status).toBe("skipped-busy");

      const { url } = await scheduler.webhookUrl("rt-hook");
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/hooks\/rt-hook\/[a-f0-9]{48}$/);
      expect((await fetch(url)).status).toBe(405);
      expect((await fetch(url.replace(/.{8}$/, "00000000"), { method: "POST" })).status).toBe(404);
      const call = await fetch(url, { method: "POST", headers: { "content-type": "text/plain" }, body: "order 42 shipped" });
      expect(call.status).toBe(202);
      expect(await call.json()).toEqual({ status: "running", chat: "run-chat-2" });
      expect(prompts[1]).toContain("order 42 shipped");
      expect(appended.at(-1)).toMatchObject({ agentId: "results-chat", item: { kind: "routine-run", data: { status: "running", output: null } } });

      // The run's turn ends: it's recorded and its card updated in place (same id).
      await scheduler.finished("rt-hook", "run-chat-2", { kind: "completed" }, "Shipped order 42 to Acme.");
      const last = appended.at(-1)!;
      expect(last.item.id).toBe(appended.at(-2)!.item.id);
      expect(last.item.data).toMatchObject({ status: "succeeded", output: "Shipped order 42 to Acme." });
      const { routines } = await scheduler.status();
      expect(routines["rt-hook"]!.runs.map((run) => [run.trigger, run.status])).toEqual([["webhook", "succeeded"]]);
      expect(routines["rt-1"]!.runs.map((run) => run.status)).toEqual(["running", "skipped-busy"]);

      // A rotated URL retires the old one.
      const { url: fresh } = await scheduler.webhookUrl("rt-hook", true);
      expect(fresh).not.toBe(url);
      expect((await fetch(url, { method: "POST" })).status).toBe(404);
    } finally {
      await scheduler.stop();
      relay.stop();
    }
  });

  async function fixture(id: string, agent: Record<string, unknown> = { status: "idle", archivedAt: null }) {
    const { Relay } = await import("../server/relay");
    const { RoutineScheduler } = await import("../server/scheduler");
    const host = fakeHost([makeBot({ id: "bot-r", routines: [routine({ id, createdAt: new Date().toISOString() })] })]);
    host.attach({ agents: { ref: () => ({ refresh: async () => ({ agent }) }) } } as never);
    const relay = new Relay(host, []);
    const scheduler = new RoutineScheduler(host, relay, { autoStart: false });
    const launch = scheduler as unknown as { newChat: (_bot: unknown, _routine: unknown, prompt: string, agentId: string) => Promise<string> };
    launch.newChat = async (_bot, _routine, _prompt, agentId) => agentId;
    return { host, scheduler, relay, launch, close: async () => { await scheduler.stop(); relay.stop(); } };
  }

  async function sameChatFixture(id: string) {
    const f = await fixture(id);
    (await f.host.bot("bot-r"))!.routines[0]!.sameChat = true;
    type Entry = { turnId: string | null; item: { type: string; messageId?: string } };
    type State = { agent: { status: string; archivedAt: string | null; labels: Record<string, string>; pendingPermissions: { id: string }[] }; entries: Entry[]; queue: { id: string }[] };
    const agents = new Map<string, State>();
    const sent: { agentId: string; text: string; options: { messageId: string; activeTurnBehavior: string } }[] = [];
    const created: string[] = [];
    const archived: string[] = [];
    const withdrawn: string[] = [];
    const reloaded: string[] = [];
    const make = (agentId: string): State => {
      if (!agents.has(agentId)) agents.set(agentId, { agent: { status: "idle", archivedAt: null, labels: { "paseo-bots.bot": "bot-r", "paseo-bots.routine": id }, pendingPermissions: [] }, entries: [], queue: [] });
      return agents.get(agentId)!;
    };
    f.host.attach({
      agents: {
        ref: (agentId: string) => ({
          refresh: async () => (agents.has(agentId) ? { agent: make(agentId).agent } : null),
          send: async (text: string, options: { messageId: string; activeTurnBehavior: string }) => {
            const state = make(agentId);
            sent.push({ agentId, text, options });
            state.entries.push({ turnId: null, item: { type: "user_message", messageId: options.messageId } });
            state.queue.push({ id: options.messageId });
          },
          timeline: {
            refetch: async () => ({ entries: agents.get(agentId)?.entries ?? [] }),
            append: async () => {},
          },
          queue: {
            list: async () => ({ items: agents.get(agentId)?.queue ?? [] }),
            withdraw: async (messageId: string) => {
              withdrawn.push(messageId);
              const state = agents.get(agentId);
              const at = state?.queue.findIndex((entry) => entry.id === messageId) ?? -1;
              if (!state || at < 0) return { withdrawn: false };
              state.queue.splice(at, 1);
              return { withdrawn: true };
            },
          },
          archive: async () => void archived.push(agentId),
          reload: async () => void reloaded.push(agentId),
          respondToPermission: async () => {},
        }),
      },
    } as never);
    f.launch.newChat = async (_bot, _routine, _prompt, agentId, ...rest) => {
      created.push(agentId);
      make(agentId).entries.push({ turnId: `turn-${created.length}`, item: { type: "user_message", messageId: (rest as unknown[])[0] as string } });
      return agentId;
    };
    return { ...f, agents, make, sent, created, archived, withdrawn, reloaded };
  }

  async function scheduled(f: Awaited<ReturnType<typeof fixture>>) {
    const routine = (await f.host.bot("bot-r"))!.routines[0]!;
    routine.createdAt = new Date(Date.now() - 60_000).toISOString();
    routine.schedule = { kind: "once", at: new Date(Date.now() - 1_000).toISOString() };
    await (f.scheduler as unknown as { tick(): Promise<void> }).tick();
    return (await f.scheduler.status()).routines[routine.id]!.runs.at(-1)!;
  }

  it("defers the results card and retains silent history across a scheduler restart", async () => {
    const f = await fixture("rt-quiet");
    const task = (await f.host.bot("bot-r"))!.routines[0]!;
    Object.assign(task, { delivery: "report", resultsChatId: "results", archiveRunChat: true });
    const append = vi.fn(), archive = vi.fn();
    const agent = { metadata: {} as Record<string, unknown> };
    f.host.attach({ agents: { ref: () => ({
      refresh: async () => ({ agent }), archive, timeline: { append },
      setMetadata: async (patch: object) => Object.assign(agent.metadata, patch),
    }) } } as never);
    const { ROUTINE_VIEW, scheduledMessageId } = await import("../shared/routine-delivery");
    f.launch.newChat = async (_bot, _task, _prompt, id, messageId?: string, view?: { runId: string }) => {
      if (!view) return id;
      expect(messageId).toBe(scheduledMessageId(view.runId, "report"));
      agent.metadata[ROUTINE_VIEW] = view;
      return id;
    };
    const { RoutineScheduler } = await import("../server/scheduler");
    const run = await scheduled(f);
    expect(run).toMatchObject({ status: "running", delivery: "report", messageId: null });
    expect(append).not.toHaveBeenCalled();
    task.delivery = "chat";
    await f.scheduler.stop();
    const restarted = new RoutineScheduler(f.host, f.relay, { autoStart: false });
    (restarted as unknown as typeof f.launch).newChat = f.launch.newChat;
    try {
      const finish = () => restarted.finished(task.id, run.agentId!, { kind: "completed" }, "NO_REPLY", "t1");
      expect(await finish()).toMatchObject({ quiet: true, status: "succeeded", output: "NO_REPLY" });
      expect(await finish()).toMatchObject({ quiet: true, turnId: "t1" });
      expect(agent.metadata[ROUTINE_VIEW]).toMatchObject({ state: "quiet", activityAt: null });
      expect(append).not.toHaveBeenCalled();
      expect(archive).not.toHaveBeenCalled();
      expect(await restarted.finished(task.id, run.agentId!, { kind: "completed" }, "A follow-up", "t2")).toBeUndefined();
      task.delivery = "report";
      await restarted.runNow("bot-r", task.id);
      expect(append).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ trigger: "manual", status: "running" }) }));
    } finally { await restarted.stop(); f.relay.stop(); }
  });

  it("delivers only the scheduled turn of a shared chat, leaving manual runs alone", async () => {
    const f = await sameChatFixture("rt-same-report");
    const task = (await f.host.bot("bot-r"))!.routines[0]!;
    task.delivery = "report";
    try {
      const run = await scheduled(f);
      expect(run.messageId).toBe(`bots-scheduled-report-${run.id}`);
      expect(await f.scheduler.finished(task.id, run.agentId!, { kind: "completed" }, "NO_REPLY", "user")).toBeUndefined();
      expect(await f.scheduler.finished(task.id, run.agentId!, { kind: "completed" }, "Results", "turn-1")).toMatchObject({ quiet: false, output: "Results" });
      const manual = (await f.scheduler.runNow("bot-r", task.id)).run;
      expect(manual.delivery).toBeUndefined();
      expect(manual.messageId).toBe(`bots-routine-${manual.id}`);
    } finally { await f.close(); }
  });

  it.each(["failed", "missing", "report"])("keeps a %s scheduled result visible and posts the terminal card", async (kind) => {
    const f = await fixture("rt-card-" + kind);
    const task = (await f.host.bot("bot-r"))!.routines[0]!;
    Object.assign(task, { delivery: "report", resultsChatId: "results" });
    const append = vi.fn();
    f.host.attach({ agents: { ref: () => ({ timeline: { append } }) } } as never);
    try {
      const run = await scheduled(f);
      expect(append).not.toHaveBeenCalled();
      const outcome = kind === "failed" ? { kind: "failed" as const, error: { message: "Unavailable" } } : { kind: "completed" as const };
      const reply = kind === "missing" ? "" : kind === "failed" ? "NO_REPLY" : "Report";
      const result = await f.scheduler.finished(task.id, run.agentId!, outcome, reply, "t");
      const status = kind === "report" ? "succeeded" : "failed";
      expect(result).toMatchObject({ status, quiet: false });
      expect(append).toHaveBeenCalledTimes(1);
      expect(append).toHaveBeenCalledWith(expect.objectContaining({ id: run.id, data: expect.objectContaining({ status }) }));
    } finally { await f.close(); }
  });

  it.each([
    ["changes", '{"routine":"unchanged"}', true],
    ["changes", "Could not verify the baseline.", false],
    ["exceptions", '{"routine":"ok"}', true],
    ["exceptions", "Needs a decision.", false],
    ["background", "Saved a record.", true],
    ["background", "[ROUTINE_ALERT] Access expired.", false],
  ] as const)("gates %s results and cards for %s", async (delivery, reply, quiet) => {
    const f = await fixture("rt-policy-" + delivery + "-" + quiet);
    const task = (await f.host.bot("bot-r"))!.routines[0]!;
    task.delivery = delivery;
    task.resultsChatId = "results";
    const append = vi.fn();
    const prompts: string[] = [];
    f.launch.newChat = async (_bot, _task, prompt, id) => { prompts.push(prompt); return id; };
    f.host.attach({ agents: { ref: () => ({ timeline: { append } }) } } as never);
    try {
      const run = await scheduled(f);
      expect(prompts[0]).toContain("Delivery for this scheduled run only");
      expect(append).not.toHaveBeenCalled();
      const result = await f.scheduler.finished(task.id, run.agentId!, { kind: "completed" }, reply, "t1");
      expect(result).toMatchObject({ status: "succeeded", output: reply, delivery, quiet });
      expect(append).toHaveBeenCalledTimes(quiet ? 0 : 1);
      await f.scheduler.runNow("bot-r", task.id);
      expect(prompts[1]).toBe(task.prompt);
    } finally { await f.close(); }
  });

  it("keeps an interactive card visible even with background delivery", async () => {
    const f = await fixture("rt-background-card");
    const task = (await f.host.bot("bot-r"))!.routines[0]!;
    task.delivery = "background";
    try {
      const run = await scheduled(f);
      const result = await f.scheduler.finished(task.id, run.agentId!, { kind: "completed" }, "Please confirm.", "t1", [{ type: "plugin" }]);
      expect(result).toMatchObject({ status: "succeeded", quiet: false });
    } finally { await f.close(); }
  });

  it("records a turn that finishes before agent creation returns", async () => {
    const f = await fixture("rt-fast");
    f.launch.newChat = async (_bot, _routine, _prompt, agentId) => {
      await f.scheduler.finished("rt-fast", agentId, { kind: "completed" }, "Already finished.");
      return agentId;
    };
    try {
      expect((await f.scheduler.runNow("bot-r", "rt-fast")).run).toMatchObject({ status: "succeeded", output: "Already finished." });
      expect((await f.scheduler.status()).routines["rt-fast"]?.runs).toHaveLength(1);
    } finally { await f.close(); }
  });

  it("opens one chat on the first same-chat run and queues later runs in it while it is busy", async () => {
    const f = await sameChatFixture("rt-same");
    try {
      const first = (await f.scheduler.runNow("bot-r", "rt-same")).run;
      expect(first).toMatchObject({ status: "running", messageId: `bots-routine-${first.id}` });
      expect(f.created).toEqual([first.agentId]);
      expect((await f.scheduler.status()).routines["rt-same"]?.ongoingChat).toEqual({ botId: "bot-r", chatId: first.agentId });

      // While that run is unfinished the next one is skipped, as with any routine.
      f.make(first.agentId!).agent.status = "running";
      expect((await f.scheduler.runNow("bot-r", "rt-same")).run).toMatchObject({ status: "skipped-busy", agentId: null });
      await f.scheduler.finished("rt-same", first.agentId!, { kind: "completed" }, "First answer", "turn-1");

      // The chat is busy answering the user: the second run waits in line instead of being skipped or interrupting it.
      const second = (await f.scheduler.runNow("bot-r", "rt-same")).run;
      expect(second).toMatchObject({ status: "running", agentId: first.agentId });
      expect(f.created).toHaveLength(1);
      expect(f.sent).toEqual([{ agentId: first.agentId, text: "Check the inbox.", options: { messageId: second.messageId, activeTurnBehavior: "queue" } }]);

      // The user's turn ending does not complete the queued run.
      await f.scheduler.finished("rt-same", first.agentId!, { kind: "completed" }, "Someone else's answer", "turn-user");
      expect((await f.scheduler.status()).routines["rt-same"]!.runs.map((run) => run.status)).toEqual(["succeeded", "skipped-busy", "running"]);

      // Its own turn finishes it.
      f.make(first.agentId!).entries.find((entry) => entry.item.messageId === second.messageId)!.turnId = "turn-2";
      await f.scheduler.finished("rt-same", first.agentId!, { kind: "completed" }, "Second answer", "turn-2");
      expect((await f.scheduler.status()).routines["rt-same"]!.runs.map((run) => [run.status, run.output])).toEqual([["succeeded", "First answer"], ["skipped-busy", null], ["succeeded", "Second answer"]]);
    } finally { await f.close(); }
  });

  it("opens a new ongoing chat when the same chat was archived or deleted, and never archives the ongoing chat", async () => {
    const f = await sameChatFixture("rt-same-gone");
    const routine = (await f.host.bot("bot-r"))!.routines[0]!;
    routine.resultsChatId = "results";
    routine.archiveRunChat = true;
    try {
      const first = (await f.scheduler.runNow("bot-r", "rt-same-gone")).run;
      await f.scheduler.finished("rt-same-gone", first.agentId!, { kind: "completed" }, "First answer", "turn-1");
      // Auto-archiving must not archive the ongoing chat, even with a results chat set.
      expect(f.archived).toEqual([]);

      f.make(first.agentId!).agent.archivedAt = new Date().toISOString();
      const second = (await f.scheduler.runNow("bot-r", "rt-same-gone")).run;
      expect(second.agentId).not.toBe(first.agentId);
      expect(f.created).toEqual([first.agentId, second.agentId]);
      expect((await f.scheduler.status()).routines["rt-same-gone"]?.ongoingChat).toEqual({ botId: "bot-r", chatId: second.agentId });
      await f.scheduler.finished("rt-same-gone", second.agentId!, { kind: "completed" }, "Second answer", "turn-2");

      f.agents.delete(second.agentId!);
      const third = (await f.scheduler.runNow("bot-r", "rt-same-gone")).run;
      expect(third.agentId).not.toBe(second.agentId);
      expect(f.created).toHaveLength(3);
      expect((await f.scheduler.status()).routines["rt-same-gone"]?.ongoingChat).toEqual({ botId: "bot-r", chatId: third.agentId });
    } finally { await f.close(); }
  });

  it("starts a new ongoing chat when the routine's bot changed", async () => {
    const f = await sameChatFixture("rt-same-bot");
    try {
      const first = (await f.scheduler.runNow("bot-r", "rt-same-bot")).run;
      await f.scheduler.finished("rt-same-bot", first.agentId!, { kind: "completed" }, "First answer", "turn-1");
      // The same routine now belongs to another bot (its record still names the old one).
      const values = (await f.host.values())!;
      const moved = { ...values.bots[0]!.routines[0]! };
      values.bots.push(makeBot({ id: "bot-other", routines: [moved] }));
      values.bots[0]!.routines = [];
      const second = (await f.scheduler.runNow("bot-other", "rt-same-bot")).run;
      expect(second.agentId).not.toBe(first.agentId);
      expect((await f.scheduler.status()).routines["rt-same-bot"]?.ongoingChat).toEqual({ botId: "bot-other", chatId: second.agentId });
    } finally { await f.close(); }
  });

  it("only fails a same-chat run for a permission its own turn asked for", async () => {
    const f = await sameChatFixture("rt-same-wait");
    try {
      const first = (await f.scheduler.runNow("bot-r", "rt-same-wait")).run;
      await f.scheduler.finished("rt-same-wait", first.agentId!, { kind: "completed" }, "First answer", "turn-1");
      const chat = f.make(first.agentId!);
      chat.agent.status = "running"; // the user's own turn
      const second = (await f.scheduler.runNow("bot-r", "rt-same-wait")).run;
      const path = join(home, "plugin-data", "paseo-bots", "routines.json");
      const records = JSON.parse(await readFile(path, "utf8"));
      records["rt-same-wait"].runs.find((entry: { id: string }) => entry.id === second.id).trigger = "schedule";
      await writeFile(path, JSON.stringify(records));
      const { PERMISSION_WAIT_MS } = await import("../server/scheduler");
      const check = async (now: number) => f.scheduler.failUnattended((await f.host.values())!.bots, (await f.scheduler.status()).routines, now);
      const status = async () => (await f.scheduler.status()).routines["rt-same-wait"]!.runs.find((entry) => entry.id === second.id)!.status;
      // The user's turn asks for approval while the run is still queued behind it: not the run's to fail.
      chat.agent.pendingPermissions = [{ id: "user-permission" }];
      const start = Date.now();
      await check(start);
      await check(start + PERMISSION_WAIT_MS * 2);
      expect(await status()).toBe("running");
      // The run's own turn asks: that one counts.
      chat.entries.find((entry) => entry.item.messageId === second.messageId)!.turnId = "turn-2";
      chat.agent.pendingPermissions = [{ id: "run-permission" }];
      await check(start + PERMISSION_WAIT_MS * 2);
      await check(start + PERMISSION_WAIT_MS * 3);
      expect(await status()).toBe("failed");
    } finally { await f.close(); }
  });

  it("cancelling a queued same-chat run withdraws only that run", async () => {
    const f = await sameChatFixture("rt-same-cancel");
    try {
      const first = (await f.scheduler.runNow("bot-r", "rt-same-cancel")).run;
      await f.scheduler.finished("rt-same-cancel", first.agentId!, { kind: "completed" }, "First answer", "turn-1");
      f.make(first.agentId!).agent.status = "running"; // the user's own turn
      const second = (await f.scheduler.runNow("bot-r", "rt-same-cancel")).run;
      const result = await f.scheduler.cancelRun("bot-r", "rt-same-cancel", second.id);
      expect(result.run.status).toBe("canceled");
      expect(f.withdrawn).toEqual([second.messageId]);
      expect(f.reloaded).toEqual([]);
      expect((await f.scheduler.status()).routines["rt-same-cancel"]!.runs.map((run) => run.status)).toEqual(["succeeded", "canceled"]);
    } finally { await f.close(); }
  });

  it("prevents concurrent manual starts while the first agent is still being created", async () => {
    const f = await fixture("rt-concurrent");
    let release!: () => void;
    let began!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const entered = new Promise<void>((resolve) => { began = resolve; });
    let creates = 0;
    f.launch.newChat = async (_bot, _routine, _prompt, agentId) => { creates++; began(); await held; return agentId; };
    try {
      const first = f.scheduler.runNow("bot-r", "rt-concurrent");
      await entered;
      const second = await f.scheduler.runNow("bot-r", "rt-concurrent");
      expect(second.run.status).toBe("skipped-busy");
      release();
      expect((await first).run.status).toBe("running");
      expect(creates).toBe(1);
      expect((await f.scheduler.status()).routines["rt-concurrent"]?.lastRunAt).toBeNull();
    } finally { release(); await f.close(); }
  });

  it("does not overlap a run waiting for permission even when its agent reports idle", async () => {
    const f = await fixture("rt-permission", { status: "idle", archivedAt: null, pendingPermissions: [{ id: "approve" }] });
    try {
      await f.scheduler.runNow("bot-r", "rt-permission");
      expect((await f.scheduler.runNow("bot-r", "rt-permission")).run.status).toBe("skipped-busy");
    } finally { await f.close(); }
  });

  /** A run waiting for approval, as if the given trigger had started it. */
  async function waitingRun(id: string, trigger: "manual" | "schedule") {
    const f = await cancelFixture(id, true);
    const { run } = await f.scheduler.runNow("bot-r", id);
    const path = join(home, "plugin-data", "paseo-bots", "routines.json");
    const records = JSON.parse(await readFile(path, "utf8"));
    records[id].runs.find((entry: { id: string }) => entry.id === run.id).trigger = trigger;
    await writeFile(path, JSON.stringify(records));
    const { PERMISSION_WAIT_MS } = await import("../server/scheduler");
    const check = async (now: number) => f.scheduler.failUnattended((await f.host.values())!.bots, (await f.scheduler.status()).routines, now);
    const latest = async () => (await f.scheduler.status()).routines[id]!.runs.find((entry) => entry.id === run.id)!;
    return { ...f, check, latest, wait: PERMISSION_WAIT_MS };
  }

  it("notifies once if a background run exceeds the approval deadline", async () => {
    const f = await sameChatFixture("rt-quiet-wait");
    const task = (await f.host.bot("bot-r"))!.routines[0]!;
    task.delivery = "report";
    const onFailure = vi.fn(async () => {});
    const { PERMISSION_WAIT_MS, RoutineScheduler } = await import("../server/scheduler");
    try {
      const run = await scheduled(f);
      f.make(run.agentId!).agent.pendingPermissions = [{ id: "approval" }];
      await f.scheduler.stop();
      const restarted = new RoutineScheduler(f.host, f.relay, { autoStart: false, onFailure });
      const check = async (now: number) => restarted.failUnattended((await f.host.values())!.bots, (await restarted.status()).routines, now);
      try {
        const start = Date.now();
        await check(start);
        expect(onFailure).not.toHaveBeenCalled();
        await check(start + PERMISSION_WAIT_MS);
        await check(start + 2 * PERMISSION_WAIT_MS);
        expect(onFailure).toHaveBeenCalledExactlyOnceWith(task, expect.objectContaining({ status: "failed", id: run.id }));
      } finally { await restarted.stop(); }
    } finally { await f.close(); }
  });

  it("fails an unattended run that nobody approves in time, so the routine can run again", async () => {
    const f = await waitingRun("rt-unattended", "schedule");
    try {
      const start = Date.now();
      await f.check(start);
      await f.check(start + f.wait - 1);
      expect((await f.latest()).status).toBe("running");
      expect(f.respondToPermission).not.toHaveBeenCalled();
      await f.check(start + f.wait);
      expect(await f.latest()).toMatchObject({ status: "failed", error: expect.stringContaining("Nobody approved this within 30 minutes") });
      expect(f.respondToPermission).toHaveBeenCalledExactlyOnceWith({ requestId: "permission-1", response: expect.objectContaining({ behavior: "deny", interrupt: true }) });
      expect((await f.scheduler.runNow("bot-r", "rt-unattended")).run.status).toBe("running");
    } finally { await f.close(); }
  });

  it("starts the wait again once a permission is answered, and leaves manual runs waiting", async () => {
    const answered = await waitingRun("rt-answered", "schedule");
    try {
      const start = Date.now();
      await answered.check(start);
      answered.agent.pendingPermissions = [];
      await answered.check(start + 1);
      answered.agent.pendingPermissions = [{ id: "permission-2" }];
      await answered.check(start + answered.wait);
      expect((await answered.latest()).status).toBe("running");
    } finally { await answered.close(); }
    const manual = await waitingRun("rt-manual", "manual");
    try {
      const start = Date.now();
      await manual.check(start);
      await manual.check(start + manual.wait * 2);
      expect((await manual.latest()).status).toBe("running");
      expect(manual.respondToPermission).not.toHaveBeenCalled();
    } finally { await manual.close(); }
  });

  it("serializes webhook secrets, rotates them and retains every routine's URL", async () => {
    const f = await fixture("rt-secrets");
    try {
      const urls = await Promise.all(Array.from({ length: 12 }, () => f.scheduler.webhookUrl("rt-secrets")));
      expect(new Set(urls.map(({ url }) => url)).size).toBe(1);
      const others = await Promise.all([f.scheduler.webhookUrl("rt-secrets-a"), f.scheduler.webhookUrl("rt-secrets-b")]);
      expect(await f.scheduler.webhookUrl("rt-secrets-a")).toEqual(others[0]);
      expect(await f.scheduler.webhookUrl("rt-secrets-b")).toEqual(others[1]);
      expect((await f.scheduler.webhookUrl("rt-secrets", true)).url).not.toBe(urls[0]!.url);
      await expect(f.scheduler.webhookUrl("../escape")).rejects.toThrow("Invalid routine ID");
    } finally { await f.close(); }
  });

  it("surfaces creation errors and can run again after failure", async () => {
    const f = await fixture("rt-error");
    f.launch.newChat = async () => { throw new Error("Provider is unavailable"); };
    try {
      expect((await f.scheduler.runNow("bot-r", "rt-error")).run).toMatchObject({ status: "failed", error: "Provider is unavailable" });
      f.launch.newChat = async (_bot, _routine, _prompt, agentId) => agentId;
      expect((await f.scheduler.runNow("bot-r", "rt-error")).run.status).toBe("running");
    } finally { await f.close(); }
  });

  it("deduplicates manual requests across concurrent calls, completion, restart and trimmed history", async () => {
    const f = await fixture("rt-receipt");
    const launch = vi.fn(async (_bot: unknown, _routine: unknown, _prompt: string, agentId: string) => agentId);
    f.launch.newChat = launch;
    try {
      const runs = await Promise.all(Array.from({ length: 5 }, () => f.scheduler.runNow("bot-r", "rt-receipt", "same-request")));
      expect(new Set(runs.map(({ run }) => run.id)).size).toBe(1);
      expect(launch).toHaveBeenCalledTimes(1);
      const first = runs[0]!.run;
      await f.scheduler.finished("rt-receipt", first.agentId!, { kind: "completed" }, "Done once");
      expect((await f.scheduler.runNow("bot-r", "rt-receipt", "same-request")).run).toMatchObject({ id: first.id, status: "succeeded" });
      await f.scheduler.stop();
      const { RoutineScheduler } = await import("../server/scheduler");
      const restarted = new RoutineScheduler(f.host, f.relay, { autoStart: false });
      try {
        expect((await restarted.runNow("bot-r", "rt-receipt", "same-request")).run.id).toBe(first.id);
        const path = join(home, "plugin-data", "paseo-bots", "routines.json");
        const records = JSON.parse(await readFile(path, "utf8"));
        records["rt-receipt"].runs = [];
        await writeFile(path, JSON.stringify(records));
        await expect(restarted.runNow("bot-r", "rt-receipt", "same-request")).rejects.toThrow("already started run");
        expect((await restarted.status()).routines["rt-receipt"]!.runs).toEqual([]);
      } finally { await restarted.stop(); }
    } finally { await f.close(); }
  });

  async function cancelFixture(id: string, permission = false) {
    const agent = { status: permission ? "idle" : "running", archivedAt: null as string | null, labels: { "paseo-bots.bot": "bot-r", "paseo-bots.routine": id }, pendingPermissions: permission ? [{ id: "permission-1" }] : [] };
    const f = await fixture(id, agent);
    const reload = vi.fn(async () => { agent.status = "idle"; return { agent }; });
    const respondToPermission = vi.fn(async (_input: unknown) => { agent.pendingPermissions = []; agent.status = "idle"; });
    f.host.attach({ agents: { ref: () => ({ refresh: async () => ({ agent }), reload, respondToPermission }) } } as never);
    return { ...f, agent, reload, respondToPermission };
  }

  it("stops a running routine once through public reload and preserves the stopped outcome", async () => {
    const f = await cancelFixture("rt-cancel");
    try {
      const { run } = await f.scheduler.runNow("bot-r", "rt-cancel");
      const results = await Promise.all(Array.from({ length: 4 }, () => f.scheduler.cancelRun("bot-r", "rt-cancel", run.id)));
      expect(results.every((result) => result.run.status === "canceled" && result.sessionReopened)).toBe(true);
      expect(f.reload).toHaveBeenCalledTimes(1);
      expect(f.respondToPermission).not.toHaveBeenCalled();
      expect((await f.scheduler.cancelRun("bot-r", "rt-cancel", run.id)).run.status).toBe("canceled");
      await f.scheduler.finished("rt-cancel", run.agentId!, { kind: "completed" }, "A later turn");
      expect((await f.scheduler.status()).routines["rt-cancel"]!.runs[0]!.status).toBe("canceled");
      expect(f.reload).toHaveBeenCalledTimes(1);
      expect((await f.host.bot("bot-r"))!.routines[0]!.enabled).toBe(true);
    } finally { await f.close(); }
  });

  it("interrupts a permission-waiting run without reopening its provider session", async () => {
    const f = await cancelFixture("rt-cancel-permission", true);
    try {
      const { run } = await f.scheduler.runNow("bot-r", "rt-cancel-permission");
      const result = await f.scheduler.cancelRun("bot-r", "rt-cancel-permission", run.id);
      expect(result).toMatchObject({ run: { status: "canceled" }, sessionReopened: false });
      expect(f.respondToPermission).toHaveBeenCalledWith(expect.objectContaining({ requestId: "permission-1", response: expect.objectContaining({ behavior: "deny", interrupt: true }) }));
      expect(f.reload).not.toHaveBeenCalled();
    } finally { await f.close(); }
  });

  it("waits for reserved agent creation before completing cancellation", async () => {
    const f = await cancelFixture("rt-cancel-launch");
    let release!: () => void;
    let entered!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    f.launch.newChat = async (_bot, _routine, _prompt, agentId) => { entered(); await held; return agentId; };
    try {
      const launching = f.scheduler.runNow("bot-r", "rt-cancel-launch");
      await started;
      const reserved = (await f.scheduler.status()).routines["rt-cancel-launch"]!.runs[0]!;
      const canceling = f.scheduler.cancelRun("bot-r", "rt-cancel-launch", reserved.id);
      expect(f.reload).not.toHaveBeenCalled();
      release();
      await launching;
      expect((await canceling).run.status).toBe("canceled");
      expect(f.reload).toHaveBeenCalledTimes(1);
      expect((await f.scheduler.status()).routines["rt-cancel-launch"]!.runs[0]!.status).toBe("canceled");
    } finally { release(); await f.close(); }
  });

  it("refuses wrong ownership and missing runs, and retries a failed stop without reporting success", async () => {
    const f = await cancelFixture("rt-cancel-errors");
    try {
      const { run } = await f.scheduler.runNow("bot-r", "rt-cancel-errors");
      await expect(f.scheduler.cancelRun("another-bot", "rt-cancel-errors", run.id)).rejects.toThrow("Routine not found");
      await expect(f.scheduler.cancelRun("bot-r", "rt-cancel-errors", "unknown")).rejects.toThrow("retained history");
      f.agent.labels["paseo-bots.bot"] = "another-bot";
      await expect(f.scheduler.cancelRun("bot-r", "rt-cancel-errors", run.id)).rejects.toThrow("original chat");
      expect(f.reload).not.toHaveBeenCalled();
      f.agent.labels["paseo-bots.bot"] = "bot-r";
      f.reload.mockRejectedValueOnce(new Error("Host disconnected"));
      await expect(f.scheduler.cancelRun("bot-r", "rt-cancel-errors", run.id)).rejects.toThrow("Host disconnected");
      expect((await f.scheduler.status()).routines["rt-cancel-errors"]!.runs[0]!.status).toBe("running");
      expect((await f.scheduler.cancelRun("bot-r", "rt-cancel-errors", run.id)).run.status).toBe("canceled");
      expect(f.reload).toHaveBeenCalledTimes(2);
    } finally { await f.close(); }
  });

  it("does not overwrite a successful completion racing cancellation", async () => {
    const f = await cancelFixture("rt-cancel-finish");
    try {
      const { run } = await f.scheduler.runNow("bot-r", "rt-cancel-finish");
      f.reload.mockImplementationOnce(async () => {
        await f.scheduler.finished("rt-cancel-finish", run.agentId!, { kind: "completed" }, "Finished before interruption");
        return { agent: f.agent };
      });
      expect((await f.scheduler.cancelRun("bot-r", "rt-cancel-finish", run.id)).run).toMatchObject({ status: "succeeded", output: "Finished before interruption" });
    } finally { await f.close(); }
  });

  it.each(["success", "disabled", "no-target", "same-chat", "failed", "canceled", "post-error", "archive-error"])(
    "archives only after posting a successful result (%s)", async (scenario) => {
      const id = "rt-archive-" + scenario;
      const f = await fixture(id);
      const config = (await f.host.bot("bot-r"))!.routines[0]!;
      if (scenario !== "disabled") config.archiveRunChat = true;
      if (scenario !== "no-target") config.resultsChatId = "results";
      const events: string[] = [];
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      f.host.attach({ agents: { ref: (chat: string) => ({
        timeline: { append: async (item: { data: { status: string } }) => {
          if (scenario === "post-error" && item.data.status === "succeeded") throw new Error("offline");
          events.push(chat + ":" + item.data.status);
        } },
        archive: async () => {
          events.push("archive:" + chat);
          if (scenario === "archive-error") throw new Error("archive failed");
        },
      }) } } as never);
      try {
        const { run } = await f.scheduler.runNow("bot-r", id);
        if (scenario === "same-chat") config.resultsChatId = run.agentId;
        await f.scheduler.finished(id, run.agentId!, scenario === "failed" ? { kind: "failed", error: { message: "failed" } }
          : scenario === "canceled" ? { kind: "canceled", reason: "stop" } : { kind: "completed" }, "Answer");
        if (scenario === "success" || scenario === "archive-error") {
          expect(events).toEqual(["results:running", "results:succeeded", "archive:" + run.agentId]);
        } else {
          expect(events.some((event) => event.startsWith("archive:"))).toBe(false);
        }
        expect(log).toHaveBeenCalledTimes(scenario.endsWith("-error") ? 1 : 0);
      } finally { log.mockRestore(); await f.close(); }
    },
  );

  it("does not let a delayed running card overwrite its final result", async () => {
    const f = await fixture("rt-card-race");
    (await f.host.bot("bot-r"))!.routines[0]!.resultsChatId = "results-chat";
    let release!: () => void;
    let entered!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const published: string[] = [];
    f.host.attach({ agents: { ref: () => ({
      refresh: async () => ({ agent: { status: "running" } }),
      timeline: { append: async (item: { data: { status: string } }) => {
        if (item.data.status === "running") { entered(); await held; }
        published.push(item.data.status);
      } },
    }) } } as never);
    try {
      const launching = f.scheduler.runNow("bot-r", "rt-card-race");
      await started;
      const run = (await f.scheduler.status()).routines["rt-card-race"]!.runs[0]!;
      const finishing = f.scheduler.finished("rt-card-race", run.agentId!, { kind: "completed" }, "Final answer");
      await vi.waitFor(async () => expect((await f.scheduler.status()).routines["rt-card-race"]!.runs[0]!.status).toBe("succeeded"));
      release();
      await Promise.all([launching, finishing]);
      expect(published).toEqual(["running", "succeeded"]);
    } finally { release(); await f.close(); }
  });

  it("retains active runs when recording missed scheduled occurrences", async () => {
    const f = await fixture("rt-retain-missed");
    const path = join(home, "plugin-data", "paseo-bots", "routines.json");
    const old = new Date(Date.now() - 48 * 3_600_000).toISOString();
    const own = (await f.host.bot("bot-r"))!.routines[0]!;
    own.schedule = { kind: "interval", minutes: 5 };
    own.createdAt = old;
    const records = JSON.parse(await readFile(path, "utf8"));
    records[own.id] = { lastRunAt: old, runs: Array.from({ length: 30 }, (_, index) => ({ id: `retained-${index}`, trigger: "manual", scheduledFor: old, startedAt: old, endedAt: index === 0 ? null : old, status: index === 0 ? "running" : "failed", agentId: index === 0 ? "still-active" : null, output: null, error: null })) };
    await writeFile(path, JSON.stringify(records));
    try {
      await (f.scheduler as unknown as { tick(): Promise<void> }).tick();
      const runs = (await f.scheduler.status()).routines[own.id]!.runs;
      expect(runs[0]).toMatchObject({ id: "retained-0", status: "running" });
      expect(runs.at(-1)?.status).toBe("skipped-missed");
      expect(runs).toHaveLength(31);
    } finally { await f.close(); }
  });

  it("releases a launch reservation if its durable write fails", async () => {
    const f = await fixture("rt-write-failure");
    const launch = vi.fn(async (_bot: unknown, _routine: unknown, _prompt: string, agentId: string) => agentId);
    f.launch.newChat = launch;
    vi.mocked(fs.rename).mockRejectedValueOnce(new Error("Disk unavailable"));
    try {
      await expect(f.scheduler.runNow("bot-r", "rt-write-failure")).rejects.toThrow("Disk unavailable");
      expect(launch).not.toHaveBeenCalled();
      expect((f.scheduler as unknown as { launching: Set<string> }).launching.size).toBe(0);
      expect((await f.scheduler.runNow("bot-r", "rt-write-failure")).run.status).toBe("running");
      expect(launch).toHaveBeenCalledTimes(1);
    } finally { await f.close(); }
  });

  it("does not resurrect its timer or dispatch work after disposal", async () => {
    const f = await fixture("rt-disposed");
    await f.scheduler.stop();
    f.host.attach({ agents: {} } as never);
    expect(f.scheduler.running).toBe(false);
    await expect(f.scheduler.runNow("bot-r", "rt-disposed")).rejects.toThrow("stopped");
    await expect(f.scheduler.webhookUrl("rt-disposed")).rejects.toThrow("stopped");
    await f.close();
  });

  it("fails closed on corrupted state without overwriting the saved history", async () => {
    const f = await fixture("rt-corruption");
    const path = join(home, "plugin-data", "paseo-bots", "routines.json");
    const before = await readFile(path, "utf8");
    try {
      await writeFile(path, '{"unfinished":');
      await expect(f.scheduler.runNow("bot-r", "rt-corruption")).rejects.toThrow("Could not read");
      expect(await readFile(path, "utf8")).toBe('{"unfinished":');
    } finally { await writeFile(path, before); await f.close(); }
  });
});
