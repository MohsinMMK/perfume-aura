# Rebuild the server

Use this only when the VPS is lost or cannot be trusted. For a bad release use
[Operations](OPERATIONS.md#storefront-deployment-and-recovery); for a database
mistake on a healthy server use the
[PostgreSQL runbook](../deploy/postgres-vps/RUNBOOK.md).

It restores Perfume Aura only. The other projects on the VPS need their own
plans. Every step changes live systems, so get the owner's yes first. The owner
enters all passwords, keys and codes, and changes DNS. Never paste a secret into
chat, a log or this public repository.

**What is proven (2026-12-26):** only parts, on a local computer with throwaway
containers and made-up data. An encrypted backup copy was restored into an empty
database, with the rows written after the backup; the owner password was reset;
both poolers accepted logins; and a new backup passed. The Caddy example and the
storefront deploy user's `probe` were tested the same way. Not proven: a copy
taken from the live server, the bootstrap script itself (only its SQL ran), the
backup timers, and everything else here.

## Keep these off the server

Without the first two, all accounts, orders, stock and prices saved in Ops are
gone for good. The owner keeps them in a password manager or an encrypted drive,
never in GitHub.

| Keep | Where it is on the VPS | If it is missing |
|---|---|---|
| Backup copy (below) | volume `perfume-aura-pgbackrest-repo` | No data: use [No usable backup](#no-usable-backup) |
| Backup passphrase | `repo1-cipher-pass` in `/etc/perfume-aura-postgres/secrets/pgbackrest.conf` | The backup copy cannot be opened |
| Both app env files | `/etc/khanect/perfume-aura-ops.env`, `/etc/khanect/perfume-aura-storefront.env` | Make every key again from the env examples. A new auth secret signs everyone out; Ops authenticator codes and saved Google tokens stop working |
| Database settings | `/etc/perfume-aura-postgres/compose.env` and `secrets/` | Can be made again (step 5) |
| Server-only files | See below | Must be written again |

These exist only on the server. Copy them once, and put the parts without
secrets into this repository:

- the Perfume Aura blocks of the Caddy config;
- the Ops deploy command behind the `perfume-deploy` user, and `khanect rollback`;
- `/usr/local/libexec/perfume-aura-seed-owner`;
- the firewall (UFW) rules and the SSH settings.

**Take a backup copy** as root on the VPS. The lock keeps a scheduled backup from
changing the files during the copy:

```bash
umask 077
copy=/root/perfume-aura-pgbackrest-$(date -u +%Y%m%d).tar
flock -w 7200 /run/perfume-aura-postgres-backup.lock \
  docker run --rm --network none --user root \
  -v perfume-aura-pgbackrest-repo:/repo:ro --entrypoint tar \
  perfume-aura-postgres:18.6-pgbackrest-2.60.0 -C /repo -cf - . > "$copy" \
  && sha256sum "$copy"
```

If it reports that a file changed, run it again. Move the file off the VPS over
private SSH, compare the checksum, then delete it from the VPS. The copy is
encrypted, but keep it private. It is only as new as the day it was taken: weekly
is enough before sales open, daily once orders come in.

## 1. Choose the way back

1. Ask the hosting provider whether the VPS can be repaired. Do not erase its
   disk while that is possible.
2. Look for a provider backup of the whole VPS. Restoring one replaces every
   project on it, so all their owners must agree. If one is restored, go to
   [Accept](#11-accept); if your own backup copy is newer, restore the database
   from it (step 5).
3. Otherwise use a new server and the steps below.
4. If someone may have broken in, replace every password and key instead of
   reusing the saved ones.

Before starting, set the GitHub variables `VPS_OPS_AUTO_DEPLOY_ENABLED` and
`VPS_STOREFRONT_AUTO_DEPLOY_ENABLED` to `false`, so no merge deploys halfway.

## 2. Prepare the server

Linux x64, at least the size of the old one
([Current state](CURRENT_STATE.md#live-system)). Install:

- Docker Engine with the Compose plugin, Caddy, Tailscale, UFW, `git`, `flock`,
  `curl` and the PostgreSQL 18 `psql` client;
- Node `26.15.1` in `/opt/perfume-aura-node`, owned by root, and pnpm `12.30.1`.

Set Docker's log limits in `/etc/docker/daemon.json` (`json-file`, 10 MB × 3,
compressed). Then close the server:

```bash
ufw default deny incoming
ufw allow in on tailscale0 to any port 22 proto tcp
for range in $(curl -fsS https://www.cloudflare.com/ips-v4) $(curl -fsS https://www.cloudflare.com/ips-v6); do
  ufw allow from "$range" to any port 80,443 proto tcp comment 'Cloudflare'
done
```

Join Tailscale and open a second SSH session through it. The owner turns off key
expiry for the server in the Tailscale admin page; otherwise SSH and deploys stop
when the key runs out. Only when the session works, run `ufw enable`. Keep the provider's console open until you have logged in again.

## 3. Put the files back

Use the commit that was live: its SHA is in
[Current state](CURRENT_STATE.md#live-system). A newer one could change the
database during step 6.

```bash
umask 022
git clone https://github.com/MohsinMMK/perfume-aura.git /srv/perfume-aura
cd /srv/perfume-aura && git checkout --detach <live-sha>
pnpm install --frozen-lockfile --ignore-scripts
chown -R root:root /srv/perfume-aura && chmod -R go-w /srv/perfume-aura
install -d -m 0755 /srv/khanect/stacks/perfume-aura-ops /srv/khanect/stacks/perfume-aura-storefront
install -m 0644 deploy/ops-vps/compose.yaml /srv/khanect/stacks/perfume-aura-ops/compose.yaml
install -m 0644 deploy/storefront-vps/compose.yaml /srv/khanect/stacks/perfume-aura-storefront/compose.yaml
install -d -m 0700 /srv/khanect/data/perfume-aura-storefront
```

Put both env files back in `/etc/khanect/`, `root:root` and mode `0600`. If they
are lost, fill in [the Ops example](../apps/ops/.env.example) and
[the storefront example](../apps/storefront/.env.example); Operations names the
values each one needs.

## 4. Create the app networks

The database connects to two networks that belong to the apps, so create the app
containers now without starting them. Find each image's digest:

```bash
docker pull ghcr.io/mohsinmmk/perfume-aura-ops:<live-sha>
docker pull ghcr.io/mohsinmmk/perfume-aura-storefront:<live-sha>
docker image inspect --format '{{index .RepoDigests 0}}' \
  ghcr.io/mohsinmmk/perfume-aura-ops:<live-sha> \
  ghcr.io/mohsinmmk/perfume-aura-storefront:<live-sha>
```

- In the Ops env file set `PERFUME_AURA_OPS_IMAGE` (the full name with
  `@sha256:`) and `PERFUME_AURA_OPS_SOURCE_SHA`.
- Write `/srv/khanect/data/perfume-aura-storefront/current.env`, mode `0600`,
  with `PERFUME_AURA_STOREFRONT_IMAGE` and `PERFUME_AURA_STOREFRONT_SOURCE_SHA`.

```bash
ops() { docker compose --env-file /etc/khanect/perfume-aura-ops.env -f /srv/khanect/stacks/perfume-aura-ops/compose.yaml "$@"; }
shop() { docker compose --env-file /srv/khanect/data/perfume-aura-storefront/current.env -f /srv/khanect/stacks/perfume-aura-storefront/compose.yaml "$@"; }
ops create && shop create
```

## 5. Restore the database

1. Make the secrets group, folder and files as in
   [the secrets guide](../deploy/postgres-vps/secrets/README.md), and
   `/etc/perfume-aura-postgres/compose.env` from
   [its example](../deploy/postgres-vps/.env.example). Use saved files where you
   have them. New passwords also work, but all four must differ.
   `pgbackrest.conf` must hold the **old** passphrase.
2. Build the image, then create the container without starting it:

   ```bash
   db() { docker compose --env-file /etc/perfume-aura-postgres/compose.env -f /srv/perfume-aura/deploy/postgres-vps/compose.yaml "$@"; }
   db config --quiet
   db build --pull postgres
   db create postgres
   ```

   Do not start PostgreSQL and do not run `stanza-create`: a start would make an
   empty database where the restore must go.
3. Check the copy's checksum, load it and look inside:

   ```bash
   docker run --rm -i --network none --user root \
     -v perfume-aura-pgbackrest-repo:/repo --entrypoint tar \
     perfume-aura-postgres:18.6-pgbackrest-2.60.0 -C /repo -xpf - < <backup-copy>.tar
   db run --rm --no-deps -T --user postgres --entrypoint pgbackrest postgres \
     --config=/run/secrets/pgbackrest_config --stanza=perfume_aura info
   ```

   It must say `status: ok` and list a full backup. `unable to load info file`
   with unreadable characters means the passphrase is wrong.
4. Restore, then start:

   ```bash
   db run --rm --no-deps -T --user postgres --entrypoint bash postgres -ceu '
     mkdir -p -m 0700 "$PGDATA"
     pgbackrest --config=/run/secrets/pgbackrest_config --stanza=perfume_aura restore'
   db up -d --wait postgres
   db exec -T --user postgres postgres psql -X -At -U perfume_aura_owner -d perfume_aura \
     -c 'SELECT pg_is_in_recovery()' \
     -c 'SELECT count(*) FROM drizzle.__drizzle_migrations'
   ```

   Expect `f`, then the number of `.sql` files in `packages/db/drizzle`. If it
   says `t`, recovery is still running: wait and ask again. Do not add
   `--archive-mode=off` here (the runbook's drill does): it would switch backups
   off on the live database.

Keep the off-server copy unchanged until the new server is accepted.

## 6. Reset passwords, roles and poolers

The restore brings back the old database passwords. If the owner password file is
new, set that password first. This works without knowing the old one, and assumes
the file holds only letters and digits (`openssl rand -hex 32`):

```bash
{ printf "SET log_min_duration_statement = -1; SET log_min_error_statement = 'panic'; ALTER ROLE perfume_aura_owner PASSWORD '"
  tr -d '\n' < /etc/perfume-aura-postgres/secrets/postgres-superuser-password
  printf "';\n"; } |
  db exec -T --user postgres postgres psql -X -q -v ON_ERROR_STOP=1 -U perfume_aura_owner -d perfume_aura
```

Then run the bootstrap command in the
[runbook, section 2](../deploy/postgres-vps/RUNBOOK.md#2-bring-up-an-empty-rehearsal-target),
with three values changed:

- the port in `DATABASE_URL_DIRECT` is `POSTGRES_OWNER_LOOPBACK_PORT` from `compose.env`;
- `PERFUME_AURA_TRUSTED_NODE=/opt/perfume-aura-node/bin/node`;
- `PERFUME_AURA_BOOTSTRAP_GIT_COMMIT` is the live SHA from step 3.

It sets the three app passwords from their files, reapplies the grants and starts
both poolers. If those passwords are new, put them in the app env files:
`DATABASE_URL` in both, and `STOREFRONT_PAYMENT_FINALIZER_DATABASE_URL` in the
storefront's.

## 7. Turn backups back on

Run `check` and a full backup, then install the backup timers, all as in the
[runbook, section 3](../deploy/postgres-vps/RUNBOOK.md#3-test-backup-recovery-before-any-cutover).
Leave out its rehearsal write. `failed_count` must stay `0`. Take a new
off-server copy the same day.

## 8. Start the apps

```bash
ops up -d --force-recreate --wait --wait-timeout 150 app
shop up -d --force-recreate --wait --wait-timeout 150 app
curl -fsS http://127.0.0.1:3020/api/health/version
curl -fsS http://127.0.0.1:3031/api/health/version
```

Both must show the live SHA.

## 9. Caddy and DNS

This example is **rebuilt from the docs, not copied from the server**. Prefer the
saved config if there is one.

```caddyfile
perfumeaura.com {
	reverse_proxy 127.0.0.1:3031 {
		header_up X-Forwarded-For {header.CF-Connecting-IP}
		header_up X-Real-IP {header.CF-Connecting-IP}
		lb_try_duration 10s
		lb_try_interval 250ms
	}
}

www.perfumeaura.com {
	redir https://perfumeaura.com{uri} 308
}

checkout.perfumeaura.com {
	redir https://perfumeaura.com/checkout 308
}

app.perfumeaura.com {
	reverse_proxy 127.0.0.1:3020 {
		header_up X-Forwarded-For {header.CF-Connecting-IP}
		header_up X-Real-IP {header.CF-Connecting-IP}
		lb_try_duration 10s
		lb_try_interval 250ms
	}
}
```

1. Run `caddy validate --config /etc/caddy/Caddyfile`, then reload Caddy.
   [Cloudflare edge](OPERATIONS.md#cloudflare-edge) explains each rule.
2. In Cloudflare the owner changes only the address of the two A records, apex
   and `app`, to the new server, still proxied. Mail does not run on the VPS:
   leave every mail, verification and other record alone.
3. Caddy can get its certificates only after that change. If it cannot, the owner
   makes a free Cloudflare Origin CA certificate for these names and each block
   gets `tls <certificate> <key>`. Keep the SSL mode at Full (strict).

## 10. Reconnect GitHub

The old deploy keys cannot be read back from GitHub, so make a new key pair for
each app. With the owner's yes, change in GitHub:

| Name | New value |
|---|---|
| Variable `VPS_OPS_TAILSCALE_IP` | The new server's Tailscale address |
| Secret `VPS_OPS_KNOWN_HOSTS` | Its SSH host key, read on the server itself |
| Secrets `VPS_STOREFRONT_SSH_KEY`, `VPS_OPS_SSH_KEY` | The new private keys |

Tailscale must let `tag:ci` reach the new server over SSH.

**Storefront.** Everything is in `deploy/storefront-vps/`:

```bash
cd /srv/perfume-aura/deploy/storefront-vps
useradd --system --create-home --shell /bin/bash perfume-storefront-deploy
install -d -m 0755 /usr/local/libexec
install -m 0755 deploy-root.sh /usr/local/libexec/perfume-aura-storefront-deploy-root
install -m 0755 deploy-ssh.sh /usr/local/libexec/perfume-aura-storefront-deploy-ssh
install -m 0440 sudoers /etc/sudoers.d/perfume-aura-storefront && visudo -c
```

Put the public key in that user's `~/.ssh/authorized_keys`, in a root-owned file
the user can read but not change, as one line:

```text
restrict,command="/usr/local/libexec/perfume-aura-storefront-deploy-ssh" <public-key>
```

**Do not lock yourself out:** `sshd.conf` adds an `AllowUsers` line, and once one
exists only listed users can log in. List your own admin user too, run `sshd -t`,
reload SSH, and test a new admin login before closing the old one. Then `probe`
as the deploy user must answer `perfume-aura-storefront-deploy-ready`, and any
other command must be refused.

**Ops.** Its deploy command is not in this repository. GitHub calls
`perfume-deploy` with `deploy <sha> <digest>`. Put the saved command back, or
write one modelled on the storefront's two scripts. Until then leave
`VPS_OPS_AUTO_DEPLOY_ENABLED` at `false` and update Ops by hand: change the two
image values from step 4 and run step 8's `ops` line.

Set each enable variable back to `true` only after its probe passes, then prove
one scoped release with the workflow's `deploy_target`.

## 11. Accept

1. Run both [public acceptance commands](OPERATIONS.md#production-acceptance).
2. The owner signs in to Ops and checks recent orders, stock and prices against
   what they remember. Anything newer than the backup copy must be entered again.
3. Sign in on the storefront and receive one real email.
4. If checkout was open, compare Cashfree and Shiprocket with Ops for the missing
   hours before taking orders, then install the
   [maintenance timer](OPERATIONS.md#observability-configuration-and-activation).
5. Update [Current state](CURRENT_STATE.md) and [the blockers](../BLOCKERS.md),
   then remove the old server from Tailscale.

## No usable backup

The website still comes back, because its pages and the 114 perfumes are in this
repository. Customer accounts, orders, stock, photos and Ops settings do not.

1. Do steps 2 to 4, then parts 1 and 2 of step 5. If the old passphrase is lost,
   make a new one and save it off the server at once.
2. Start empty as in the
   [runbook, section 2](../deploy/postgres-vps/RUNBOOK.md#2-bring-up-an-empty-rehearsal-target):
   `up`, `stanza-create`, `check`, then the bootstrap with the values from step 6.
3. Create the Ops owner. The server's helper is not in this repository; it runs
   [seed-owner.ts](../apps/ops/scripts/seed-owner.ts) with the loopback owner
   connection and the Ops `BETTER_AUTH_SECRET`. The owner types the password.
4. [Load the perfumes](OPERATIONS.md#launch-perfumes-and-prices-in-ops). Its "never
   again" is about a database that already has them. Until this is done the
   website shows "Price pending".
5. Enter the Ops settings, stock and delivery PINs again.
6. Continue from step 7, and tell customers to sign up again.
