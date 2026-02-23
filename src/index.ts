const ALLOWED_PATHS = new Set(['/v1/traces', '/v1/logs']);

export default {
	async fetch(request, env, ctx): Promise<Response> {
		if (request.method !== 'POST') {
			return new Response('Method Not Allowed', { status: 405 });
		}

		const secret = request.headers.get('X-Otel-Secret');
		if (secret !== env.OTEL_SHARED_SECRET) {
			console.warn('Invalid or missing X-Otel-Secret header');
			return new Response('Unauthorized', { status: 401 });
		}
		console.log('X-Otel-Secret verified');

		const url = new URL(request.url);

		if (!ALLOWED_PATHS.has(url.pathname)) {
			return new Response('Not Found', { status: 404 });
		}

		const target = new URL(`${env.COLLECTOR_ORIGIN}${url.pathname}${url.search}`);

		const proxyRequest = new Request(target, {
			method: 'POST',
			headers: request.headers,
			body: request.body,
		});

		try {
			console.log('Forwarding OTel request to', target.toString());
			const response = await env.OTEL_COLLECTOR.fetch(proxyRequest);
			return new Response(response.body, {
				status: response.status,
				headers: response.headers,
			});
		} catch (error) {
			console.error('Error forwarding OTel request:', error);
			return new Response('Internal Server Error', { status: 500 });
		}
	},
} satisfies ExportedHandler<Env>;
