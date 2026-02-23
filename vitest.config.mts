import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config';

export default defineWorkersConfig({
	test: {
		poolOptions: {
			workers: {
				wrangler: { configPath: './wrangler.test.jsonc' },
				miniflare: {
					serviceBindings: {
						OTEL_COLLECTOR: 'mock-collector',
					},
					workers: [
						{
							name: 'mock-collector',
							modules: true,
							scriptPath: './test/mock-collector.js',
						},
					],
				},
			},
		},
	},
});
