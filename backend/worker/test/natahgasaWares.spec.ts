import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { parseNatahgasaWares, readNatahgasaWaresDoc, refreshNatahgasaWares } from '../src/services/natahgasaWares';
import type { Env } from '../src/types';
import { expectEdgeCachedDocRoute } from './edgeCachedRoute';

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

const DOC_KEY = 'natahgasa-wares:doc:v1';
const NOW = Date.parse('2026-12-19T10:00:00.000Z');
const REVISION_AT = '2026-12-18T18:23:39Z';
const testEnv = env as unknown as Env;

const originalFetch = globalThis.fetch;

// Verbatim excerpt of https://wiki.warframe.com/w/Natahgasa?action=raw (revision 2834597).
const WARES = `==Offerings==
{{UpdateMe}}
Natahgasa will have up to 9 possible offerings available.

===Wares===
{{CustomCollapsible|Wares|Natahgasa}}
;Weekly Rotation
Resets every Monday 0:00 UTC
{{Countdown
| date            = December 21, 2015 0:00:00 UTC
| looptime        = 7D
}}

{{OfferingsBox|RivenCipher.png|Veiled Riven Cipher|Veiled Riven Cipher|Chips|10000|currency2=Hydraulystic Fluid|cost2=40}}
{{OfferingsBox|RivenSplicer.png|Riven Splicer|Riven Splicer|Universal Amniotika|40|currency2=Sentient Vitalizer|cost2=500}}
{{OfferingsBox|AuraForma.png|Omni Forma|Omni Forma|Chips|315000|currency2=Universal Amniotika|cost2=70}}
{{OfferingsBox|Vosfor.png|Vosfor Cache|5 X Vosfor Cache|Sentient Vitalizer|400|currency2=Chips|cost2=10000}}
{{OfferingsBox|Kuva.png|Kuva|5 X 20000 Kuva|Chips|10000|currency2=Sentient Vitalizer|cost2=450}}

{{CustomCollapsible/End}}

{{CustomCollapsible|Possible Required Resource|resource}}
{{OfferingsBox|Ignored.png|Not A Ware|Not A Ware|Chips|1}}
{{CustomCollapsible/End}}`;

function page(wares = WARES): string {
	return `{{Character\n| name = Natahgasa\n}}\n'''Natahgasa''' is a vendor.\n\n${wares}\n\n==Patch History==\n{{ver|45}}`;
}

function apiBody(content: string, timestamp = REVISION_AT): string {
	return JSON.stringify({
		batchcomplete: true,
		query: {
			pages: [
				{
					pageid: 1649323,
					ns: 0,
					title: 'Natahgasa',
					revisions: [{ timestamp, slots: { main: { contentmodel: 'wikitext', content } } }],
				},
			],
		},
	});
}

beforeEach(async () => {
	(env as unknown as Record<string, string>).PUBLIC_BOOTSTRAP_REQUIRED = '0';
	(env as unknown as Record<string, string>).DAILY_BUDGET_ENABLED = '0';
	(env as unknown as Record<string, string>).PUBLIC_RATE_LIMIT_ENABLED = '0';
	await env.ITEM_META.delete(DOC_KEY);
	await caches.default.delete(new Request('http://example.com/v1/natahgasa-wares?v=1'));
});

afterEach(() => {
	vi.restoreAllMocks();
	globalThis.fetch = originalFetch;
});

function mockWiki(body: string | Response): ReturnType<typeof vi.fn> {
	const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input instanceof Request ? input.url : input);
		if (!url.startsWith('https://wiki.warframe.com/api.php?') || !url.includes('titles=Natahgasa')) {
			throw new Error(`Unexpected url: ${url}`);
		}
		const agent = new Headers(init?.headers).get('user-agent');
		if (agent !== 'WFHelper-worker/1.0 (+https://wfhelper.com)') throw new Error(`Unexpected user agent: ${agent}`);
		return body instanceof Response ? body : new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
	});
	globalThis.fetch = fetchMock as unknown as typeof fetch;
	return fetchMock;
}

async function readStoredDoc(): Promise<Record<string, unknown> | null> {
	const raw = await env.ITEM_META.get(DOC_KEY);
	return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
}

describe('natahgasa wares parser', () => {
	it('reads every card of the wares box with both prices', () => {
		const wares = parseNatahgasaWares(page());

		expect(wares?.map((ware) => ware.name)).toEqual([
			'Veiled Riven Cipher',
			'Riven Splicer',
			'Omni Forma',
			'5 X Vosfor Cache',
			'5 X 20000 Kuva',
		]);
		expect(wares?.[2]).toEqual({
			name: 'Omni Forma',
			link: 'Omni Forma',
			prices: [
				{ currency: 'Chips', count: 315000 },
				{ currency: 'Universal Amniotika', count: 70 },
			],
		});
		expect(wares?.[4].link).toBe('Kuva');
	});

	it('unwraps markup, reads grouped digits and defaults the first currency to Credits', () => {
		const wares = parseNatahgasaWares(
			page(`===Wares===
{{OfferingsBox|A.png|[[Riven Mod|Riven]]|'''{{Item|Riven Splicer}}'''|{{Resource|Chips}}|315,000|currency2 = Hydraulystic Fluid |cost2= 40 }}
{{OfferingsBox|B.png||Omni Forma||1,000}}
{{OfferingsBox|C.png|Kuva|Kuva|Chips|lots}}
==Next==`),
		);

		expect(wares).toEqual([
			{
				name: 'Riven Splicer',
				link: 'Riven',
				prices: [
					{ currency: 'Chips', count: 315000 },
					{ currency: 'Hydraulystic Fluid', count: 40 },
				],
			},
			{ name: 'Omni Forma', link: 'Omni Forma', prices: [{ currency: 'Credits', count: 1000 }] },
			{ name: 'Kuva', link: 'Kuva', prices: [] },
		]);
	});

	it('refuses a page whose wares box lost its cards', () => {
		expect(parseNatahgasaWares(page('===Wares===\n{{OfferingsBox|A.png|Kuva|Kuva|Chips|1}}'))).toBeNull();
		expect(parseNatahgasaWares('')).toBeNull();
	});
});

describe('natahgasa wares refresh', () => {
	it('stores the doc dated by the revision, then rebuilds at most hourly', async () => {
		const fetchMock = mockWiki(apiBody(page()));

		expect(await refreshNatahgasaWares(testEnv, { now: NOW })).toBe('built');
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const stored = await readStoredDoc();
		expect(stored).toMatchObject({ generatedAt: NOW, source: 'wiki', listedSince: Date.parse(REVISION_AT) });
		expect((stored?.wares as unknown[]).length).toBe(5);

		expect(await refreshNatahgasaWares(testEnv, { now: NOW + 60_000 })).toBe('skipped');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('keeps listedSince across unrelated edits and moves it when the wares change', async () => {
		mockWiki(apiBody(page()));
		await refreshNatahgasaWares(testEnv, { now: NOW });

		mockWiki(apiBody(page(), '2026-12-19T09:00:00Z'));
		expect(await refreshNatahgasaWares(testEnv, { now: NOW + 3_600_001 })).toBe('built');
		expect((await readStoredDoc())?.listedSince).toBe(Date.parse(REVISION_AT));

		mockWiki(apiBody(page(WARES.replace('|cost2=40}}', '|cost2=45}}')), '2026-12-21T01:00:00Z'));
		expect(await refreshNatahgasaWares(testEnv, { now: Date.parse('2026-12-21T02:00:00Z') })).toBe('built');
		expect((await readStoredDoc())?.listedSince).toBe(Date.parse('2026-12-21T01:00:00Z'));
	});

	it('keeps the last good copy when the wiki fails or stops parsing', async () => {
		mockWiki(apiBody(page()));
		await refreshNatahgasaWares(testEnv, { now: NOW });

		mockWiki(new Response('Please wait', { status: 403 }));
		expect(await refreshNatahgasaWares(testEnv, { now: NOW + 3_600_001 })).toBe('failed');
		expect((await readStoredDoc())?.generatedAt).toBe(NOW);

		mockWiki(apiBody('The page was blanked'));
		expect(await refreshNatahgasaWares(testEnv, { now: NOW + 7_200_002 })).toBe('failed');
		expect((await readStoredDoc())?.generatedAt).toBe(NOW);

		mockWiki('{"query":{"pages":[{"missing":true}]}}');
		expect(await refreshNatahgasaWares(testEnv, { now: NOW + 10_800_003 })).toBe('failed');
		expect((await readStoredDoc())?.generatedAt).toBe(NOW);
	});

	it('refuses a stored doc that lost its wares', async () => {
		await env.ITEM_META.put(
			DOC_KEY,
			JSON.stringify({ generatedAt: NOW, source: 'wiki', listedSince: NOW, wares: [{ name: 'Kuva', link: 'Kuva', prices: [] }] }),
		);

		expect(await readNatahgasaWaresDoc(testEnv)).toBeNull();
	});
});

describe('GET /v1/natahgasa-wares', () => {
	async function publish(): Promise<void> {
		mockWiki(apiBody(page()));
		await refreshNatahgasaWares(testEnv, { now: NOW });
		globalThis.fetch = originalFetch;
	}

	it('answers 404 with JSON before the first refresh publishes', async () => {
		const ctx = createExecutionContext();
		const response = await worker.fetch(new IncomingRequest('http://example.com/v1/natahgasa-wares'), env, ctx);
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(404);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toMatchObject({ ok: false, error: 'natahgasa_wares_not_ready' });
	});

	it('serves the wares with the listing date', async () => {
		await publish();

		const ctx = createExecutionContext();
		const response = await worker.fetch(new IncomingRequest('http://example.com/v1/natahgasa-wares'), env, ctx);
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(200);
		const body = (await response.json()) as { wares: Array<{ name: string }> };
		expect(body).toMatchObject({ ok: true, generatedAt: NOW, source: 'wiki', listedSince: Date.parse(REVISION_AT) });
		expect(body.wares.map((ware) => ware.name)).toContain('Riven Splicer');
	});

	it('keeps CORS, ETags and 304s on fresh and edge-cached answers', async () => {
		await publish();

		await expectEdgeCachedDocRoute('/v1/natahgasa-wares', 'http://example.com/v1/natahgasa-wares?v=1', DOC_KEY);
	});
});
