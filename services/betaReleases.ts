// Finds the release the beta channel should offer. electron-updater's own pre-release
// mode cannot: it reads the "-fr" of our stable versions as a channel of its own, and the
// Atom feed it relies on does not tell drafts, pre-releases and releases apart.

import { withAbortTimeout } from "../config/shared/fetchWithTimeout";
import { asRecord } from "../config/shared/objectValidation";
import { readResponseText } from "../config/shared/readResponseText";

const RELEASES_TIMEOUT_MS = 15_000;
const RELEASES_MAX_BYTES = 8 * 1024 * 1024;
const RELEASES_PER_PAGE = 30;

const VERSION_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

export interface PublishedRelease {
  tag: string;
  version: string;
  name: string | null;
  notes: string | null;
}

interface ParsedVersion {
  core: number[];
  pre: string[];
}

function parseVersion(version: string): ParsedVersion | null {
  const match = VERSION_RE.exec(version);
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4]?.split(".") ?? [],
  };
}

function comparePreIdentifiers(a: string, b: string): number {
  const aNumeric = /^\d+$/.test(a);
  const bNumeric = /^\d+$/.test(b);
  if (aNumeric && bNumeric) return Number(a) - Number(b);
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** Semver precedence, the order electron-updater applies to the version it is given. */
function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  for (let i = 0; i < a.core.length; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i];
  }
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const order = comparePreIdentifiers(a.pre[i], b.pre[i]);
    if (order !== 0) return order;
  }
  return a.pre.length - b.pre.length;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** The highest version among published releases that carry this platform's update file. */
export function pickNewestRelease(raw: unknown, updateFile: string): PublishedRelease | null {
  if (!Array.isArray(raw)) return null;
  let newest: { release: PublishedRelease; parsed: ParsedVersion } | null = null;
  for (const entry of raw) {
    const release = asRecord(entry);
    const tag = release?.tag_name;
    if (!release || release.draft === true || typeof tag !== "string") continue;
    const version = tag.replace(/^v/, "");
    const parsed = parseVersion(version);
    if (!parsed) continue;
    // A release is briefly public without its files when it is published by hand.
    const assets = Array.isArray(release.assets) ? release.assets : [];
    if (!assets.some((asset) => asRecord(asset)?.name === updateFile)) continue;
    if (newest && compareVersions(parsed, newest.parsed) <= 0) continue;
    newest = {
      release: { tag, version, name: textOrNull(release.name), notes: textOrNull(release.body) },
      parsed,
    };
  }
  return newest?.release ?? null;
}

export async function fetchNewestRelease(
  owner: string,
  repo: string,
  updateFile: string,
): Promise<PublishedRelease | null> {
  const url = `https://api.github.com/repos/${owner}/${repo}/releases?per_page=${RELEASES_PER_PAGE}`;
  const body = await withAbortTimeout(RELEASES_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "WFHelper" },
      signal,
    });
    if (!response.ok) throw new Error(`GitHub releases returned ${response.status}`);
    return readResponseText(response, RELEASES_MAX_BYTES);
  });
  return pickNewestRelease(JSON.parse(body), updateFile);
}
