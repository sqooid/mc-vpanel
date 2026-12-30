import type { LogLine } from '#lib/types.js';
import { getSnapshot, subscribe } from '#lib/server/process.js';
import type { RequestHandler } from './$types';

// Coalesce log lines into batches so a chatty startup (Forge/NeoForge modpacks can emit tens of
// thousands of lines) doesn't flood EventSource with one event per line.
const FLUSH_MS = 50;
const FLUSH_MAX = 200;

export const GET: RequestHandler = ({ params, url, request }) => {
	const includeLogs = url.searchParams.get('logs') !== '0';
	const encoder = new TextEncoder();
	let cleanup = () => {};

	const stream = new ReadableStream({
		start(controller) {
			let closed = false;
			const send = (event: string, data: unknown) => {
				if (closed) return;
				try {
					controller.enqueue(
						encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
					);
				} catch {
					closed = true;
				}
			};

			send('snapshot', getSnapshot(params.name, includeLogs));

			const pending: LogLine[] = [];
			let flushTimer: NodeJS.Timeout | null = null;
			const flushLogs = () => {
				if (flushTimer) {
					clearTimeout(flushTimer);
					flushTimer = null;
				}
				if (closed || pending.length === 0) return;
				send('logs', pending.splice(0, pending.length));
			};
			const queueLog = (line: LogLine) => {
				pending.push(line);
				if (pending.length >= FLUSH_MAX) flushLogs();
				else if (!flushTimer) flushTimer = setTimeout(flushLogs, FLUSH_MS);
			};

			const unsubscribe = subscribe(params.name, {
				onLog: includeLogs ? queueLog : undefined,
				onState: (state) => send('state', state)
			});
			const heartbeat = setInterval(() => {
				if (!closed) {
					try {
						controller.enqueue(encoder.encode(': ping\n\n'));
					} catch {
						closed = true;
					}
				}
			}, 15_000);

			cleanup = () => {
				if (closed) return;
				closed = true;
				unsubscribe();
				clearInterval(heartbeat);
				if (flushTimer) {
					clearTimeout(flushTimer);
					flushTimer = null;
				}
				try {
					controller.close();
				} catch {
					// already closed
				}
			};
			request.signal.addEventListener('abort', cleanup);
		},
		cancel() {
			cleanup();
		}
	});

	return new Response(stream, {
		headers: {
			'content-type': 'text/event-stream',
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive',
			'x-accel-buffering': 'no'
		}
	});
};
