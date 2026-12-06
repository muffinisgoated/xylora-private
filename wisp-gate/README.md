> [!NOTE]
> This this is [deployWisp](https://github.com/rhenryw/deployWisp) but routed through [Xray](https://github.com/XTLS/Xray-core), this increases latency by about 35% but is much harder to detect, so it works for more websites

# deployRay
Easily deploy XTLS/Xray-core to replace traditional wisp servers

The TCP receive queue drains buffered records on upstream EOF/close before
signaling EOF to Wisp. Only a client-initiated stream close discards queued data;
dropping it on upstream close can truncate TLS records and HTTP responses.
Canceled streams destroy their upstream sockets, rather than only half-closing
them. A SOCKS connection completing after cancellation is destroyed immediately,
so navigation cannot leave an orphaned upstream connection. Failed SOCKS
connections are logged explicitly before their errors propagate to Wisp.

For an isolated relay instance, `WISP_HOST`/`WISP_PORT` select the listener and
`SOCKS_HOST`/`SOCKS_PORT` select its SOCKS5 upstream. Defaults preserve the existing
deployment. Bind diagnostic listeners and unauthenticated SOCKS upstreams to
`127.0.0.1`; do not change the production instance to test another outbound path.

### Main-browser relay

The main browser has a separate `xylora-browser-wisp.service`, bound to
`127.0.0.1:8082` and exposed through the same-origin `/browser-wisp/` route.
Its SOCKS5 upstream is `127.0.0.1:40000`, provided by
`xylora-browser-warp.service` using the official client in `WarpProxy` mode with
MASQUE. Both services start on boot and have CPU and memory limits. WARP's
effective memory limit is 512 MiB, persisted through `systemctl set-property`;
the initial 256 MiB limit stalled the daemon and caused an OOM restart under
real concurrent browser traffic. The Wisp relay's effective limit is 384 MiB,
also persisted with `systemctl set-property`; its initial 160 MiB limit likewise
caused an OOM restart and terminated active browser connections.

The WARP service has no Linux capabilities, no tunnel devices, no system D-Bus
access, and private state/log mounts. It must not change system routes or DNS.
The existing app relay on port 8080 and Xray on port 10001 remain separate.
Check actual egress, not just daemon status:

```bash
curl --socks5-hostname 127.0.0.1:40000 https://www.cloudflare.com/cdn-cgi/trace
```

The result should contain `warp=on`; the same request without the proxy should
contain `warp=off`. The main browser's `?transport=libcurl` option uses the
original transport and relay; `?engine=2` also preserves the legacy path.

#### ⭐️ if you use!

[![Join Our Discord](https://img.shields.io/badge/Join%20Our-Discord-purple)](https://discord.gg/redlv) [![maintenance-status](https://img.shields.io/badge/maintenance-passively--maintained-yellowgreen.svg)](https://github.com/rhenryw/deployWisp/commits/main/)

## An easily deployable repo for [Xray by XTLS](https://github.com/XTLS/Xray-core) through [WCJ by Hg Workshop](https://github.com/MercuryWorkshop/wisp-client-js)

Why Xray?
---

Xray uses VLESS to make traffic MUCH more undetectable than traditional wisp. It's a little slower, but more secure and harder to detect. It also uses compiled Golang binaries so it's heavily optimized.

How to use:
---


START WITH A FRESH UBUNTU SERVER


Point your desired domain/subdomain to the server that you want to install WISP on (Using an `A` record, you can run `hostname -I` if you don't know the IP)

Then run
```bash
curl -fsSL https://raw.githubusercontent.com/rhenryw/deployRay/refs/heads/main/install.sh | bash -s yourdomain.tld --port 8080

```
Replace `yourdomain.tld` with your domain or subdomain. If you need an SSL cert (non-proxied through CloudFlare or `Strict` SSL) run with the `-c` flag:

```bash
curl -fsSL https://raw.githubusercontent.com/rhenryw/deployRay/refs/heads/main/install.sh | bash -s yourdomain.tld -c --port 8080

```

It will install and start by itself!

It's that easy!

Your brand new shiny wisp server will be at `wss://domain.tld/wisp` or `wss://your.domain.tld/wisp`

To test
---
Go to [Websocket Tester](https://piehost.com/websocket-tester)

Enter `wss://yourdomain.tld/wisp` and hit connect, if it says 

```
- Connection failed, see your browser's developer console for reason and error code.
- Connection closed
```

Open an issue

NOTE: This has only been tested on newer ubuntu and debian
