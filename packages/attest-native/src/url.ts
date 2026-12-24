import { AttestError } from "./errors";

// React Native's built-in URL does not implement pathname/search/protocol and does no
// percent-encoding, so @attest-toolkit/native parses URLs itself and never touches globalThis.URL.

export interface ParsedUrl {
  origin: string;
  path: string;
  query: string;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const HTTP_PREFIX = /^(https?):\/\//i;

// WHATWG percent-encode sets (ASCII part; every non-ASCII code point is always encoded).
// Extended with the characters Android (OkHttp) and iOS (NSURL) re-encode, so the signed PATH
// equals the bytes on the wire.
const PATH_SET = new Set(' "#<>?`{}|^[]');
const QUERY_SET = new Set(" \"#<>{}|^`[]'");
const ENCODER = new TextEncoder();
const HEX2 = /^[0-9a-fA-F]{2}$/;

function reject(message: string): AttestError {
  return new AttestError("E_UNSUPPORTED", message);
}

function hex(byte: number): string {
  return "%" + byte.toString(16).toUpperCase().padStart(2, "0");
}

// Keeps existing %XX sequences exactly; a "%" not followed by two hex digits becomes %25.
function encode(s: string, set: Set<string>): string {
  let out = "";
  let i = 0;
  for (const ch of s) {
    const at = i;
    i += ch.length;
    if (ch === "%" && !HEX2.test(s.slice(at + 1, at + 3))) {
      out += "%25";
      continue;
    }
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x20 || cp === 0x7f || cp > 0x7f || set.has(ch)) {
      for (const b of ENCODER.encode(ch)) {
        out += hex(b);
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function hasBlankOrControl(s: string): boolean {
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 0x20 || cp === 0x7f) {
      return true;
    }
  }
  return false;
}

export function parseHttpUrl(input: string): ParsedUrl {
  const m = HTTP_PREFIX.exec(input);
  if (!m) {
    throw reject("@attest-toolkit/native: only http(s) URLs are supported");
  }
  if (input.includes("\\")) {
    throw reject("@attest-toolkit/native: a backslash is not allowed in a URL");
  }
  const rest = input.slice(m[0].length);
  const hash = rest.indexOf("#");
  const noFragment = hash === -1 ? rest : rest.slice(0, hash);
  const end = noFragment.search(/[/?]/);
  const authority = end === -1 ? noFragment : noFragment.slice(0, end);
  const tail = end === -1 ? "" : noFragment.slice(end);
  if (authority === "" || hasBlankOrControl(authority)) {
    throw reject("@attest-toolkit/native: the URL has no valid host");
  }
  if (authority.includes("@")) {
    throw reject("@attest-toolkit/native: a URL with user info is not allowed");
  }
  const q = tail.indexOf("?");
  const rawPath = q === -1 ? tail : tail.slice(0, q);
  const rawQuery = q === -1 ? "" : tail.slice(q);
  for (const seg of rawPath.split("/")) {
    const dots = seg.replace(/%2e/gi, ".");
    if (dots === "." || dots === "..") {
      throw reject("@attest-toolkit/native: a URL path with dot segments is not allowed");
    }
  }
  return {
    origin: m[1]!.toLowerCase() + "://" + authority,
    path: encode(rawPath === "" ? "/" : rawPath, PATH_SET),
    query: rawQuery === "" ? "" : "?" + encode(rawQuery.slice(1), QUERY_SET),
  };
}

/** `input` may be a URL object (its `toString()` is used). On React Native, pass strings. */
export function resolveInput(input: string | { toString(): string }, baseUrl: string): ParsedUrl {
  const s = typeof input === "string" ? input : input.toString();
  if (SCHEME.test(s)) {
    return parseHttpUrl(s);
  }
  return parseHttpUrl(s.startsWith("/") ? baseUrl + s : baseUrl + "/" + s);
}

/** Throws E_NOT_CONFIGURED for anything but an http(s) URL without a trailing "/", "?" or "#". */
export function validateBaseUrl(baseUrl: string): void {
  const bad = () =>
    new AttestError(
      "E_NOT_CONFIGURED",
      "configure: baseUrl must be an http(s) URL without a trailing slash, query or fragment",
    );
  // An unset environment variable gives undefined at run time.
  if (typeof baseUrl !== "string" || baseUrl.endsWith("/") || /[?#]/.test(baseUrl)) {
    throw bad();
  }
  try {
    parseHttpUrl(baseUrl);
  } catch {
    throw bad();
  }
}
