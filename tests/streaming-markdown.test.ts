import { describe, expect, it } from "vitest";
import { splitStreamingMarkdown } from "../client/chat/stream/reveal";

describe("splitStreamingMarkdown", () => {
  it("keeps a single paragraph active and handles empty text", () => {
    expect(splitStreamingMarkdown("Only one paragraph.")).toEqual({ stable: "", active: "Only one paragraph." });
    expect(splitStreamingMarkdown("")).toEqual({ stable: "", active: "" });
  });

  it("splits at the last top-level blank-line boundary", () => {
    expect(splitStreamingMarkdown("First paragraph.\n\nSecond paragraph.")).toEqual({
      stable: "First paragraph.\n\n",
      active: "Second paragraph.",
    });
    expect(splitStreamingMarkdown("One\n\nTwo\n\nThree")).toEqual({
      stable: "One\n\nTwo\n\n",
      active: "Three",
    });
  });

  it("never splits at blank lines inside an open backtick fence", () => {
    expect(splitStreamingMarkdown("Intro\n\n```ts\nconst a = 1;\n\nconst b = 2;")).toEqual({
      stable: "Intro\n\n",
      active: "```ts\nconst a = 1;\n\nconst b = 2;",
    });
    expect(splitStreamingMarkdown("Intro\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\nOutro")).toEqual({
      stable: "Intro\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n",
      active: "Outro",
    });
  });

  it("tracks tilde fences and requires a matching closing fence", () => {
    expect(splitStreamingMarkdown("Intro\n\n~~~md\nline\n\nline\n~~~\n\nOutro")).toEqual({
      stable: "Intro\n\n~~~md\nline\n\nline\n~~~\n\n",
      active: "Outro",
    });
    expect(splitStreamingMarkdown("Before\n\n````md\ncode\n```\n\nstill code\n````\n\nAfter")).toEqual({
      stable: "Before\n\n````md\ncode\n```\n\nstill code\n````\n\n",
      active: "After",
    });
  });

  it("keeps a fenced block with no top-level boundary active", () => {
    expect(splitStreamingMarkdown("```\ncode\n```")).toEqual({ stable: "", active: "```\ncode\n```" });
  });
});
