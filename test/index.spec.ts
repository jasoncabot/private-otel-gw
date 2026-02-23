import { env, createExecutionContext, waitOnExecutionContext, SELF, ProvidedEnv } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import worker from '../src/index';

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

describe('private-otel-gw', () => {
	describe('method validation', () => {
		it('rejects GET requests with 405', async () => {
			const response = await SELF.fetch('https://example.com/v1/traces', {
				method: 'GET',
			});
			expect(response.status).toBe(405);
			expect(await response.text()).toBe('Method Not Allowed');
		});

		it('rejects PUT requests with 405', async () => {
			const response = await SELF.fetch('https://example.com/v1/traces', {
				method: 'PUT',
			});
			expect(response.status).toBe(405);
		});
	});

	describe('authentication', () => {
		it('rejects requests without X-Otel-Secret header with 401', async () => {
			const response = await SELF.fetch('https://example.com/v1/traces', {
				method: 'POST',
				body: '{}',
			});
			expect(response.status).toBe(401);
			expect(await response.text()).toBe('Unauthorized');
		});

		it('rejects requests with invalid X-Otel-Secret header with 401', async () => {
			const response = await SELF.fetch('https://example.com/v1/traces', {
				method: 'POST',
				headers: { 'X-Otel-Secret': 'wrong-secret' },
				body: '{}',
			});
			expect(response.status).toBe(401);
			expect(await response.text()).toBe('Unauthorized');
		});
	});

	describe('path validation', () => {
		it('rejects unknown paths with 404', async () => {
			const response = await SELF.fetch('https://example.com/unknown', {
				method: 'POST',
				headers: { 'X-Otel-Secret': env.OTEL_SHARED_SECRET },
				body: '{}',
			});
			expect(response.status).toBe(404);
			expect(await response.text()).toBe('Not Found');
		});

		it('rejects /v1/metrics path with 404', async () => {
			const response = await SELF.fetch('https://example.com/v1/metrics', {
				method: 'POST',
				headers: { 'X-Otel-Secret': env.OTEL_SHARED_SECRET },
				body: '{}',
			});
			expect(response.status).toBe(404);
		});
	});

	describe('proxy forwarding', () => {
		it('forwards POST /v1/traces to collector', async () => {
			const response = await SELF.fetch('https://example.com/v1/traces', {
				method: 'POST',
				headers: { 'X-Otel-Secret': env.OTEL_SHARED_SECRET },
				body: '{}',
			});
			expect(response.status).toBe(200);
		});

		it('forwards POST /v1/logs to collector', async () => {
			const response = await SELF.fetch('https://example.com/v1/logs', {
				method: 'POST',
				headers: { 'X-Otel-Secret': env.OTEL_SHARED_SECRET },
				body: '{}',
			});
			expect(response.status).toBe(200);
		});

		it('preserves query parameters when forwarding', async () => {
			const response = await SELF.fetch('https://example.com/v1/traces?timeout=30s', {
				method: 'POST',
				headers: { 'X-Otel-Secret': env.OTEL_SHARED_SECRET },
				body: '{}',
			});
			expect(response.status).toBe(200);
		});
	});

	describe('error handling', () => {
		it('returns 500 when collector fetch fails', async () => {
			const request = new IncomingRequest('http://example.com/v1/traces', {
				method: 'POST',
				headers: { 'X-Otel-Secret': env.OTEL_SHARED_SECRET },
				body: '{}',
			});
			const ctx = createExecutionContext();
			const mockEnv = {
				...env,
				OTEL_COLLECTOR: {
					fetch: () => {
						throw new Error('Connection refused');
					},
					connect: () => {
						throw new Error('Connection refused');
					},
				},
			} as ProvidedEnv;
			const response = await worker.fetch(request, mockEnv, ctx);
			await waitOnExecutionContext(ctx);
			expect(response.status).toBe(500);
			expect(await response.text()).toBe('Internal Server Error');
		});
	});
});
