import { describe, expect, it } from "vitest";
import { repairJson } from "../../src/engine/llm/repair";

describe("repairJson", () => {
  it("parses clean JSON unchanged", () => {
    expect(repairJson('{"a":1,"b":[1,2]}')).toEqual({ a: 1, b: [1, 2] });
    expect(repairJson("[1,2,3]")).toEqual([1, 2, 3]);
  });

  it("strips code fences", () => {
    expect(repairJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(repairJson('```\n{"a": 1}\n```')).toEqual({ a: 1 });
  });

  it("extracts the first balanced object from surrounding prose", () => {
    expect(repairJson('Sure! Here you go: {"a": {"b": 2}} Hope that helps {not json}')).toEqual({ a: { b: 2 } });
  });

  it("is not fooled by braces inside strings", () => {
    expect(repairJson('prefix {"a": "x } y { z", "b": 1} suffix')).toEqual({ a: "x } y { z", b: 1 });
  });

  it("removes trailing commas", () => {
    expect(repairJson('{"a": [1, 2, ], "b": {"c": 1,},}')).toEqual({ a: [1, 2], b: { c: 1 } });
  });

  it("keeps commas inside strings", () => {
    expect(repairJson('{"a": "x,}", }')).toEqual({ a: "x,}" });
  });

  it("converts single-quoted strings", () => {
    expect(repairJson("{'a': 'hello', 'b': ['x', 'y']}")).toEqual({ a: "hello", b: ["x", "y"] });
    expect(repairJson("{'a': 'it\\'s'}")).toEqual({ a: "it's" });
    expect(repairJson(`{'a': 'say "hi"'}`)).toEqual({ a: 'say "hi"' });
  });

  it("leaves apostrophes inside double-quoted strings alone", () => {
    expect(repairJson(`{"a": "it's fine"}`)).toEqual({ a: "it's fine" });
  });

  it("escapes raw newlines inside strings", () => {
    expect(repairJson('{"a": "line1\nline2"}')).toEqual({ a: "line1\nline2" });
  });

  it("closes truncated output", () => {
    expect(repairJson('{"a": [1, 2, {"b": 3')).toEqual({ a: [1, 2, { b: 3 }] });
    expect(repairJson('{"a": "unfinished')).toEqual({ a: "unfinished" });
  });

  it("skips a leading non-JSON brace group", () => {
    expect(repairJson('{see below} {"a": 1}')).toEqual({ a: 1 });
  });

  it("returns null when irreparable", () => {
    expect(repairJson("")).toBeNull();
    expect(repairJson("no json here")).toBeNull();
    expect(repairJson('{"a": }')).toBeNull();
    expect(repairJson('{"a" 1}')).toBeNull();
    expect(repairJson("null")).toBeNull();
    expect(repairJson("42")).toBeNull();
  });
});
