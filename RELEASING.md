# Releasing Keylay

The release process exists to make one guarantee checkable by strangers: **the code running at `app.keylay.org` is byte-identical to a tagged, hash-published commit in this repo.** Everything below serves that guarantee.

## Quick checklist (the whole release in one place)

Do these in order. Each step is expanded in the sections below; this list exists so you don't have to hold the details in your head between releases.

1. **Changelog.** Add a `## [X.Y.Z] — Unreleased` entry to `CHANGELOG.md` covering everything shipping. Fastest path: ask Claude to draft it from the diff since the last tag (`git diff v<last-tag> HEAD`), then review and tighten. A script can't do this well — it can list changed files but not judge which changes matter or why — but a model reading the diff produces a solid first draft, turning this from a blank page into a review.
2. **Test.** Main workflow on two real devices, 3× including one reconnect; run the `tests/` suite if set up.
3. **Tag it** — bumps versions, stamps the changelog, commits, signs the tag, writes the hash row into `website/verify.html`:
   ```bash
   tools/release.sh X.Y.Z
   ```
   When it finishes it PRINTS the `SHA-256 index.html` and a ready-to-post **Nostr/X note** with the values filled in. Copy both — you need them in steps 6 and 8.
4. **Push:**
   ```bash
   git push origin main --follow-tags
   ```
5. **Deploy** (tag-checkout on the server — `git pull` will NOT work there, see the Deploy section):
   ```bash
   ssh <server>
   sudo -u keylay git -C /home/keylay/relay fetch --tags
   sudo -u keylay git -C /home/keylay/relay checkout vX.Y.Z
   sudo -u keylay pm2 restart keylay    # ONLY if server.js changed this release (relay runs under pm2, not a keylay systemd unit)
   ```
   Since 0.10.0 the relay on this server listens on port 15395 and the proxy forwards there (see "The relay's port on this server" in the Deploy section). A relay started on any other port is unreachable through the proxy.
6. **Verify live == release:**
   ```bash
   curl -s https://app.keylay.org/ | sha256sum   # must equal the SHA-256 index.html from step 3
   ```
7. **Upload the site:** `website/verify.html` (plus any other changed pages) to keylay.org.
8. **Publish the hash out-of-band** — post the Nostr/X note from step 3 (release.sh printed it filled in) from the Keylay npub. This is the step that makes the release independently verifiable; do not skip it.
9. **Reconcile the security page** if this release fixed or opened any findings (see the website reconciliation doc).

## Why hashes are published, and where

The relay never sees plaintext, so the remaining trust surface is code delivery: GitHub (the repo and the account controlling it) and the app server. A hash published only on GitHub is circular — whoever can tamper with a release can tamper with the hash next to it. So each release's fingerprint is published on channels with different failure modes:

1. **The git tag itself** — the tag message embeds the SHA-256 of `index.html` and `server.js`. If the tag is GPG-signed, the hashes are signed.
2. **keylay.org/verify.html** — different hosting and credentials than GitHub.
3. **Nostr** — a note from the Keylay npub. This is the strongest channel: it is signed by a key only you hold, replicated across relays you don't control, and independent of both GitHub and your web host.
4. **X** — weakest (platform-controlled), but adds one more place an attacker must simultaneously falsify.

An attacker must now compromise all channels at once, or serve a targeted per-load swap — which is exactly what the README tells high-threat users to defeat by running a verified local copy.

## One-time setup (recommended): tag signing

```bash
gpg --full-generate-key                      # RSA 4096 or Ed25519, contact@keylay.org
gpg --list-secret-keys --keyid-format=long   # note the key ID after rsa4096/ or ed25519/
git config --global user.signingkey <KEYID>
gpg --armor --export <KEYID> > keylay-signing-key.asc   # upload to keylay.org
```

Publish the key's fingerprint (`gpg --fingerprint <KEYID>`) on verify.html and in a Nostr note. Once the key exists, `tools/release.sh` signs tags automatically; until then it creates annotated (unsigned) tags and says so.

## Per-release process

**Before running the script:**

1. All changes for the release are in the working tree, tested end-to-end (two browsers, real relay round-trip; run the Playwright tests).
2. `CHANGELOG.md` has a `## [X.Y.Z] — Unreleased` entry covering everything shipping.
3. `PLANNED_FEATURES.md` (the repo copy) is the **public plan** — written for readers. The project-root copy is private working notes and never ships; move ideas from notes to plan by rewriting them in public register, not by copying.
4. Cross-check the public roadmap trio once per release: `PLANNED_FEATURES.md` ↔ README Roadmap ↔ keylay.org status section. These have drifted before; reviewers diff them.

**Run it:**

```bash
tools/release.sh 0.7.1
```

The script bumps versions (package.json, index.html footer, console banner), stamps the changelog date, shows you `git status` and asks before committing, commits everything, tags (signed if configured, hashes embedded in the tag message), and inserts the release row into `../website/verify.html`.

**After the script:**

```bash
git push origin main --follow-tags
```

### Deploy topology — authoritative paths (do not guess these)

- **App (relay + served `index.html`): `/home/keylay/relay`.** This is the git checkout of the relay repo *and* what the reverse proxy serves. The app lives here — **not** under `public_html`. Deployed by tag-checkout (below); the process manager entry is the pm2 process `keylay`.
- **Website: repo `/home/keylay/keylay-website`** (remote `git@github.com:KeylayBTC/website.git`) → `rsync` into the web root **`/home/keylay/public_html`**.
- **The two deploys own separate trees and must never cross.** The website sync uses `rsync --delete`, so it MUST carry `--exclude /app/` and be dry-run first, so it can never delete anything the app owns. Note the loose end: `release-deploy.sh` also `cp`s the app's `index.html` into `public_html/app/`. If nothing actually serves from `public_html/app/`, that copy is legacy and should be removed to end the confusion; until that's confirmed, the `--exclude /app/` guard stays as insurance.

Deploy. On the server, the static `index.html` is served from **`/home/keylay/relay`**, and this box deploys by checking out the release **tag** — it runs in detached-HEAD / tag-deploy mode, so **`git pull` will fail there** ("You are not currently on a branch"). Fetch the new tag and check it out:

```bash
ssh <server>
sudo -u keylay git -C /home/keylay/relay fetch --tags
sudo -u keylay git -C /home/keylay/relay checkout v<version>   # e.g. v0.8.0 — this is what rewrites index.html on disk
```

The static file is served by the reverse proxy reading from disk, so the checkout alone publishes the new `index.html` — no restart needed for a client-only release. Restart the relay **only when `server.js` changed** this release (restarting drops any live sessions):

```bash
sudo -u keylay pm2 restart keylay && sudo -u keylay pm2 status   # only if server.js changed
sudo -u keylay pm2 logs keylay --lines 20 --nostream            # check the startup lines
# The relay runs under pm2 as user keylay; pm2 itself is started at boot by the
# pm2-keylay.service systemd unit. There is no keylay.service on this server.
```

**The relay's port on this server.** Since 0.10.0 the relay listens on `127.0.0.1:15395` (its default), and every Apache site on this server whose `/ws` route reaches the relay forwards there; before 0.10.0 both used 8080. Only one program can hold a port, so any `/ws` route that pointed at 8080 was reaching this relay. pm2 keeps `PORT=15395` in its saved environment, so an ordinary `pm2 restart keylay` keeps the port. Check after any restart: the startup line must say `listening on 127.0.0.1:15395`.

How the move was done (0.10.0), and how to undo it. The sites are Debian-style Apache files in `/etc/apache2/sites-available/`. Only the files listed in `FILES` are edited, and only their `ws://` addresses; every other site is left alone.

```bash
# Look first: which site files send /ws to the relay, and what listens where.
sudo grep -rnE '(127\.0\.0\.1|localhost):(8080|15395)' /etc/apache2 2>/dev/null
sudo ss -ltnp | grep -E ':(8080|15395) '
sudo cat /proc/$(pgrep -u keylay -f server.js | head -1)/environ | tr '\0' '\n' | grep -E '^(PORT|HOST|TRUST_PROXY|TRUST_PROXY_HEADER)='
# Move: list the site files whose /ws line points at 8080, keep copies, restart the relay
# on 15395 (with any setting the environment check printed), change only ws:// addresses, test, reload.
cd /etc/apache2/sites-available
FILES='<the site files with a ws:// line on 8080>'
sudo mkdir -p /root/apache-before-0.10.0 && sudo cp $FILES /root/apache-before-0.10.0/
sudo -u keylay -H env PORT=15395 pm2 restart keylay --update-env
sudo sed -i -E 's#ws://(127\.0\.0\.1|localhost):8080/#ws://127.0.0.1:15395/#g' $FILES
sudo apache2ctl configtest && sudo systemctl reload apache2
sudo -u keylay -H pm2 save
# Undo: put the copies back, reload, and run the relay on 8080 again.
sudo sh -c 'cp /root/apache-before-0.10.0/*.conf /etc/apache2/sites-available/' && sudo apache2ctl configtest && sudo systemctl reload apache2
sudo -u keylay -H env PORT=8080 pm2 restart keylay --update-env && sudo -u keylay -H pm2 save
```

The `sed` changes only `ws://` addresses, so a site that sends its whole site (`http://`) to some port is never touched.

Verify the live app is the release, from any machine:

```bash
curl -s https://app.keylay.org/ | sha256sum
# must equal the published SHA-256 of index.html — if it doesn't, STOP:
# either the deploy didn't land or something in the path is rewriting HTML
```

> A hash mismatch with a correct deploy means a proxy/CDN is transforming the HTML (minification, script injection, email obfuscation). Those features must stay off for app.keylay.org — the whole verification story depends on byte-identical serving.

Upload `website/verify.html` (and any other changed site pages) to keylay.org.

**Publish the fingerprint out-of-band.** This is not optional — it is the channel independent of both GitHub and the web host, so it is what actually lets a stranger detect a swapped release. `tools/release.sh` prints this note with the version, commit, and hash already filled in; copy it straight from the terminal. Post it to Nostr (from the Keylay npub) and to X:

> Keylay v<version> released.
> commit `<full commit hash>`
> SHA-256 index.html: `<hash>`
> Verify: https://keylay.org/verify.html — instructions included. Run it locally, trust no host.

The Nostr note is the one that matters; link it from verify.html afterward so site visitors can hop to the independently-signed copy. Post it **after** the live hash check in step 6 passes, so the hash you broadcast is provably what is being served.

## What a user verifies, end to end

```bash
git clone https://github.com/keylaybtc/keylay && cd keylay
git checkout v0.7.1
git tag -v v0.7.1                      # if signed: checks GPG signature + shows embedded hashes
sha256sum index.html                   # equals the hash on verify.html and the Nostr note
curl -s https://app.keylay.org/ | sha256sum   # equals the same — hosted app is the tagged code
```

Any mismatch anywhere in that chain is a red flag, and that's the point.
