import { NATAHGASA_WARES_DOC_KEY } from '../constants';
import { logEvent } from './logging';
import type { Env } from '../types';
import { getJsonFromKv } from '../utils';
import { withAbortTimeout } from '../../../../config/shared/fetchWithTimeout';
import {
	NATAHGASA_MAX_PAGE_CHARS,
	NATAHGASA_MIN_WARES,
	NATAHGASA_PAGE_API_URL,
	natahgasaRevisionFrom,
	nextNatahgasaListedSince,
	parseNatahgasaWares,
	parseNatahgasaWaresDoc,
	type NatahgasaRevision,
	type NatahgasaWaresDoc,
} from '../../../../config/shared/natahgasaWares';
import { toFiniteNumber } from '../../../../config/shared/numeric';

export { parseNatahgasaWares };

// The world state and DE's export carry no rotation for Natahgasa, so the wiki's
// player-reported list is the only source. The API answer also dates the revision,
// which is how the app tells this week's list from last week's.

// A spoofed browser user agent is answered with a 403 challenge page; this one passes.
const WIKI_USER_AGENT = 'WFHelper-worker/1.0 (+https://wfhelper.com)';
const FETCH_TIMEOUT_MS = 10_000;
const REBUILD_INTERVAL_MS = 60 * 60 * 1000;
const DOC_TTL_SEC = 30 * 24 * 60 * 60;

type WikiWaresDoc = NatahgasaWaresDoc & { source: 'wiki' };

async function fetchRevision(): Promise<NatahgasaRevision | null> {
	try {
		return await withAbortTimeout(FETCH_TIMEOUT_MS, async (signal) => {
			const response = await fetch(NATAHGASA_PAGE_API_URL, {
				headers: { 'user-agent': WIKI_USER_AGENT, accept: 'application/json' },
				signal,
			});
			if (!response.ok) return null;
			const declared = toFiniteNumber(response.headers.get('content-length'));
			if (declared != null && declared > NATAHGASA_MAX_PAGE_CHARS) return null;
			const text = await response.text();
			return text.length > NATAHGASA_MAX_PAGE_CHARS ? null : natahgasaRevisionFrom(JSON.parse(text));
		});
	} catch {
		return null;
	}
}

async function readStoredDoc(env: Env): Promise<WikiWaresDoc | null> {
	const doc = parseNatahgasaWaresDoc(await getJsonFromKv(env.ITEM_META, NATAHGASA_WARES_DOC_KEY));
	return doc && doc.wares.length >= NATAHGASA_MIN_WARES ? { ...doc, source: 'wiki' } : null;
}

/** Rebuilds the wiki-sourced ware list, at most hourly. `listedSince` only moves when
 *  the wares themselves change, so an unrelated page edit cannot make last week's
 *  list look current. A failed fetch or parse keeps the stored copy. */
export async function refreshNatahgasaWares(
	env: Env,
	options: { now?: number; force?: boolean } = {},
): Promise<'built' | 'skipped' | 'failed'> {
	const now = options.now ?? Date.now();
	const existing = await readStoredDoc(env);
	if (!options.force && existing && now - existing.generatedAt < REBUILD_INTERVAL_MS && existing.generatedAt <= now) {
		return 'skipped';
	}

	const revision = await fetchRevision();
	const wares = revision ? parseNatahgasaWares(revision.content) : null;
	if (!revision || !wares) {
		logEvent({
			type: 'cron',
			route: 'natahgasa-wares:refresh',
			status: 204,
			error: revision ? 'wiki_unparsed' : 'wiki_unavailable',
		});
		return 'failed';
	}

	const listedSince = nextNatahgasaListedSince(existing, wares, revision.timestamp, now);
	const doc: WikiWaresDoc = { generatedAt: now, source: 'wiki', listedSince, wares };
	const body = JSON.stringify(doc);
	await env.ITEM_META.put(NATAHGASA_WARES_DOC_KEY, body, { expirationTtl: DOC_TTL_SEC });
	logEvent({ type: 'cron', route: 'natahgasa-wares:refresh', status: 200, count: wares.length, bytes: body.length });
	return 'built';
}

/** Validated stored doc for the public route; null while nothing has published. */
export async function readNatahgasaWaresDoc(env: Env): Promise<WikiWaresDoc | null> {
	return readStoredDoc(env);
}
