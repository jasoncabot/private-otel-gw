# private-otel-gw

A minimal Cloudflare Worker that acts as an OTLP gateway, receiving
OpenTelemetry traces and logs from [Cloudflare's automatic OTel export](https://developers.cloudflare.com/workers/observability/exporting-opentelemetry-data/)
and forwarding them to a **private** OTel collector via [Workers VPC](https://developers.cloudflare.com/workers-vpc/).

## Architecture

```
┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐      ┌─────────────────────┐
│    Any Worker    │      │ CF Observability │      │ private-otel-gw  │      │   cloudflared    │      │  Private Collector  │
│  (auto-traced)   │ ───▶ │    Pipeline      │ ───▶ │  (this Worker)   │ ───▶ │     Tunnel       │ ───▶ │   (not publicly     │
│                  │      │                  │      │ POST /v1/traces  │      │                  │      │   addressable)      │
│                  │      │                  │      │ POST /v1/logs    │      │                  │      │                     │
└──────────────────┘      └──────────────────┘      └──────────────────┘      └──────────────────┘      └─────────────────────┘
                                                           │                         │
                                                           └─────── Workers VPC ─────┘
```

Cloudflare's OTel export requires a **public OTLP/HTTP endpoint**. This Worker
provides that public endpoint while keeping your actual collector private,
reachable only through a Cloudflare Tunnel + Workers VPC.

## Prerequisites

- A Cloudflare account on the Workers Paid plan
- An OTel collector running in your private network (a simple Go receiver is
  included in `./collector/main.go`, or use `otel-collector`, Grafana Alloy, etc.)
- [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)
  installed on the machine running the collector

## Setup

### 1. Create a Cloudflare Tunnel

```sh
# Install cloudflared (macOS)
brew install cloudflared

# Authenticate via browser (opens login page, select your account)
cloudflared tunnel login

# Create the tunnel
cloudflared tunnel create otel-collector-tunnel
```

Save the `TUNNEL_ID` from the output. Credentials are stored in `~/.cloudflared/<TUNNEL_ID>.json`.

### 2. Add a route for your collector's IP

```sh
cloudflared tunnel route ip add 127.0.0.1/32 otel-collector-tunnel
```

### 3. Run the tunnel on your collector machine

Copy the credentials file to the collector machine and run:

```sh
scp ~/.cloudflared/<TUNNEL_ID>.json user@collector:~/.cloudflared/

# On the collector machine
cloudflared tunnel run otel-collector-tunnel
```

### 4. Create the Workers VPC service

```sh
npx wrangler vpc service create otel-collector-svc \
  --type http \
  --tunnel-id <TUNNEL_ID> \
  --ipv4 127.0.0.1 \
  --http-port 4318
```

Save the returned service ID for use in `wrangler.jsonc`.

### 5. Deploy

```sh
npm install

# Set the shared secret for authenticating OTel requests
npx wrangler secret put OTEL_SHARED_SECRET
# Enter a strong random value when prompted (e.g., output of `openssl rand -hex 32`)

npx wrangler deploy
```

### 6. Create OTel destinations in the Cloudflare dashboard

1. Go to **Workers & Pages > Observability > Destinations**
   ([dashboard link](https://dash.cloudflare.com/?to=/:account/workers-and-pages/observability/destinations)).
2. Add a **Traces** destination:
   - **Name**: `private-traces`
   - **OTLP Endpoint**: `https://private-otel-gw.<your-subdomain>.workers.dev/v1/traces`
   - **Custom Headers**: Add `X-Otel-Secret` with a value matching `OTEL_SHARED_SECRET` set in step 5
3. Add a **Logs** destination:
   - **Name**: `private-logs`
   - **OTLP Endpoint**: `https://private-otel-gw.<your-subdomain>.workers.dev/v1/logs`
   - **Custom Headers**: Add `X-Otel-Secret` with the same value as above

### 7. Enable OTel export on your other Workers

This is **not** the `private-otel-gw` worker itself, but instead any other worker that you would like to export traces/logs to your private collector.

In any Worker's `wrangler.jsonc`:

```jsonc
{
	"observability": {
		"traces": {
			"enabled": true,
			"destinations": ["private-traces"],
			"head_sampling_rate": 0.05,
		},
		"logs": {
			"enabled": true,
			"destinations": ["private-logs"],
			"head_sampling_rate": 1,
		},
	},
}
```

Redeploy and traces/logs will flow through this gateway to your private
collector.

## Notes

- The gateway itself has observability enabled so you can monitor its own
  health in the CF dashboard.
- The gateway validates the `X-Otel-Secret` header against `OTEL_SHARED_SECRET`.
  Requests without a matching header receive a `401 Unauthorized` response.
