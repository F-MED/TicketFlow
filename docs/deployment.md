# Single-host deployment plan

Target a small Linux VM with persistent local storage, Docker Compose v2, and a host Nginx proxy. Run one application replica. A short maintenance window is acceptable for this demo. No cloud account, payment credentials or hosted database are required.

## 1. Qualify the commit

Review changes, run `npm ci --ignore-scripts` and `npm run verify` with Node 24 and Playwright Chromium installed. Require the Quality and Security workflows on the branch. Check the CodeQL results in GitHub's Security tab and review the npm audit artifact. Code scanning for a private repository depends on the account's GitHub Code Security entitlement. Keep a record of the commit, runtime image digest, coverage and deployment time.

## 2. Rehearse locally

```sh
docker compose config --quiet
docker compose up -d --build --wait
curl --fail http://127.0.0.1:3000/health
docker compose logs --tail 40 web
```

Open **http://127.0.0.1:3000**. That exact origin is configured for local Compose. Reserve A7 and check another private browser cannot reserve it. Simulate a decline, then approve. Restart with `docker compose restart web` and verify My tickets still contains the order. Use `docker compose down` to stop the service while keeping the named volume.

## 3. Prepare the host

- Point the chosen DNS name to the VM. Allow only HTTP, HTTPS and restricted administrative access. Keep port 3000 bound to loopback. Install a trusted certificate with automatic renewal.
- Use a dedicated checkout and a stable Compose project name, e.g. `COMPOSE_PROJECT_NAME=ticketflow`. Copy [the proxy example](../deploy/nginx.conf) into the Nginx HTTP configuration and update the hostname and certificate paths. Validate with `nginx -t` before reloading. Adjust the example request limit for shared addresses.
- Set the following variables on the host. Replace the sample domain everywhere. Use an origin with no trailing slash. Keep release tags in the deployment record.

```sh
export COMPOSE_PROJECT_NAME=ticketflow
export PUBLIC_ORIGIN=https://tickets.example.com
export CAPACITY=12
export RELEASE=$(git rev-parse --short=12 HEAD)
docker compose build --pull web
docker compose up -d --no-build --wait --wait-timeout 60
curl --fail "$PUBLIC_ORIGIN/health"
```

The runtime image uses the unprivileged node user and contains the compiled application and static assets. The volume mounts at `/data`. The host must support writes there by the container user. The application validates the public origin and enables the Secure cookie flag for HTTPS.

## 4. Operate and recover

- Monitor the health URL, response times, 5xx counts, available disk, container restarts and proxy 429 responses. Investigate sustained errors before admitting more users. Avoid logging cookies or bodies.
- Back up before upgrades and daily while keeping orders. From a protected backup directory use the following commands with the same Compose project settings. Stop writes first to capture the database and any accompanying WAL files together. Encrypt the archive off-host and restrict access. Test a restoration to a separate volume periodically.

```sh
backup="backup-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -m 700 "$backup"
docker compose stop web
docker compose cp web:/data/. "$backup/"
docker compose start web
```

- Inspect the restored copy with `PRAGMA integrity_check` and `PRAGMA foreign_key_check` using SQLite. Confirm order counts and the last known booking. The target is at most one backup interval of lost data if the disk fails.
- If readiness or booking fails after release, stop traffic, set `RELEASE` to the previous locally retained image tag and run `docker compose up -d --no-build --wait`. For an incompatible schema, restore the verified backup into a fresh volume before the rollback. Preserve the failed volume for investigation. Recheck health, admission, holds and checkout before reopening traffic.
- Schema version 1 initializes an empty store. Future migrations must check `user_version`, run transactionally, and be tested on a copy. Do not use a shared network filesystem or multiple replicas against this SQLite file.

## Configuration

| Variable      | Node default                      | Purpose                                                    |
| ------------- | --------------------------------- | ---------------------------------------------------------- |
| HOST          | 127.0.0.1                         | Bind address, set to 0.0.0.0 inside the container          |
| PORT          | 3000                              | Internal HTTP port                                         |
| DB_PATH       | data/ticketflow.sqlite            | SQLite path, use :memory: for disposable testing           |
| CAPACITY      | 12                                | Positive integer for concurrent shopping sessions per date |
| PUBLIC_ORIGIN | HTTP origin from the request host | Set explicitly behind the TLS proxy                        |
