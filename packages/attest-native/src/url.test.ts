import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseHttpUrl, resolveInput } from "./url";

const vectors = JSON.parse(
  readFileSync(new URL("../../../test-vectors/hashing.json", import.meta.url), "utf8"),
) as { vectors: { id: string; path: string }[] };
const k8 = vectors.vectors.find((v) => v.id === "encoded-path-query")!;

describe("parseHttpUrl", () => {
  it("encodes the K8 input to the vector path byte for byte", () => {
    const u = parseHttpUrl("https://api.example.com/pay/café x?to=a%2Fb&n=1");
    expect(u.path + u.query).toBe(k8.path);
  });

  it("keeps existing %XX sequences, and writes new ones in uppercase hex", () => {
    const u = parseHttpUrl("https://h.example/a%2Fb%2fc/é?q=%2F&r=é");
    expect(u.path).toBe("/a%2Fb%2fc/%C3%A9");
    expect(u.query).toBe("?q=%2F&r=%C3%A9");
  });

  it("encodes the path and query sets differently", () => {
    const u = parseHttpUrl('https://h.example/a"<>`{} b?x="<>`{}');
    expect(u.path).toBe("/a%22%3C%3E%60%7B%7D%20b");
    expect(u.query).toBe("?x=%22%3C%3E%60%7B%7D");
  });

  it.each([
    ["|", "%7C"],
    ["^", "%5E"],
    ["[", "%5B"],
    ["]", "%5D"],
  ])("encodes %s as %s in the path and the query", (ch, enc) => {
    const u = parseHttpUrl(`https://h.example/a${ch}b?q=${ch}`);
    expect(u.path).toBe(`/a${enc}b`);
    expect(u.query).toBe(`?q=${enc}`);
  });

  it.each([
    ["{", "%7B"],
    ["}", "%7D"],
    ["`", "%60"],
    ["'", "%27"],
  ])("encodes %s as %s in the query", (ch, enc) => {
    expect(parseHttpUrl(`https://h.example/p?q=${ch}`).query).toBe(`?q=${enc}`);
  });

  it("encodes a lone % and a % without two hex digits as %25, and keeps valid %XX", () => {
    expect(parseHttpUrl("https://h.example/a%b%zz%2f?x=%&y=%zz&z=%2f")).toMatchObject({
      path: "/a%25b%25zz%2f",
      query: "?x=%25&y=%25zz&z=%2f",
    });
    expect(parseHttpUrl("https://h.example/%").path).toBe("/%25");
    expect(parseHttpUrl("https://h.example/%4").path).toBe("/%254");
  });

  it("drops the fragment, lowercases the scheme, defaults the path", () => {
    const u = parseHttpUrl("HTTPS://Api.example.com#frag");
    expect(u).toEqual({ origin: "https://Api.example.com", path: "/", query: "" });
    expect(parseHttpUrl("http://h.example/p?a=1#f")).toEqual({
      origin: "http://h.example",
      path: "/p",
      query: "?a=1",
    });
  });

  it.each([
    "ftp://h.example/x",
    "https://u:p@h.example/x",
    "https://h.example/a/../b",
    "https://h.example/a/./b",
    "https://h.example/a/%2e%2E/b",
    "https://h.example/a/%2e/b",
    "https://h.example/a\\b",
    "https://h.example/a?x=\\",
    "https:///nohost",
    "not a url",
  ])("rejects %s with E_UNSUPPORTED and no URL in the message", (s) => {
    let err: unknown;
    try {
      parseHttpUrl(s);
    } catch (e) {
      err = e;
    }
    expect(err).toMatchObject({ code: "E_UNSUPPORTED" });
    expect((err as Error).message).not.toContain("h.example");
  });
});

describe("resolveInput", () => {
  const base = "https://api.example.com/v1";
  it("resolves as the spec says", () => {
    expect(resolveInput("/pay?x=1", base)).toEqual({
      origin: "https://api.example.com",
      path: "/v1/pay",
      query: "?x=1",
    });
    expect(resolveInput("pay?x=1", base).path).toBe("/v1/pay");
    expect(resolveInput("https://o.example/a", base).origin).toBe("https://o.example");
    expect(resolveInput({ toString: () => "https://o.example/b?c=1" }, base).path).toBe("/b");
  });
});
