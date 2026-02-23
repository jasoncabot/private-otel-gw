export default {
	async fetch() {
		console.log('mock-collector: received request');
		return new Response('OK', { status: 200 });
	},
};
