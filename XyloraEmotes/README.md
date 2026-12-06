# Xylora animated emotes

This addon keeps Leaf and supplies server-visible player animations through
RP Engine 0.3.0 display entities and a required resource pack. It does not make
Forge, Fabric or ordinary Java client mods compatible with Eaglercraft.

## Playing

The Xylora launcher enables automatic server-pack downloads for its own server
entry, so **Animated Xylora emotes** downloads after joining. Other saved
servers keep their pack preferences. Other clients must accept the required
pack manually. Downloads are paced at one send per 500 wall-clock milliseconds,
with at most eight pending loads; low TPS does not multiply that interval by ten
server ticks. A failed
download is retried once; declining or repeatedly failing the pack disconnects
the player with instructions to refresh. Playback requires a real successful
acknowledgement of the exact pack version. While focused
in the game, hold **B**, move the mouse toward a selection, and release **B**.
The center does nothing; **Escape** cancels. The wheel includes Wave, Clap,
Point, Facepalm, Cry and Stop, plus five imported animations: Caramel,
Club Dance, Kick Dance, Backflip and Potion Dance. Scroll or press Q/E while holding B
to switch paged Dances/Gestures lists. Every eight-slot page includes Stop;
empty slots do nothing. `/emotes` shows help; `/emote wave` and
`/emotes wave` play Wave; `/emote stop` stops
playback. Stand still on the ground to begin. Damage stops an emote and blocks
new ones for ten seconds. Movement also cancels playback.
Use F5 to view your animated body in third person.

Limits are eight simultaneous players, a two-second cooldown and an
eight-second maximum duration. New emotes pause while the one-minute TPS is
below `min-tps` (16 by default). These are safeguards, not a guarantee of TPS
with 54 players. Personal rigs use the local Eagler PNG, at the player's
position, through RP Engine's public Puppet API; missing skins never fall back
to Steve. The normal body and equipped items are visually hidden during playback,
then restored without changing inventory contents or potion effects. A team's
friendly-invisible flag is temporarily disabled while its wearer emotes and
restored after its last wearer stops. The animated rig shows the player's skin
and held items, not their equipped armour or cape. This is a server-visible
avatar replacement, not a native Eagler player-bone renderer modification.
Normal viewers retain the real player's entity/hitbox, so emotes do not make
players unhittable or remove them from the tab list. Spectators need a scoped
entity hide because their client can see invisible bodies. Attacking stops
playback, as does taking damage.

Only viewers with the exact pack loaded receive the rig, preventing missing
model textures. Presets and the current roster are registered before a shared
pack bake; do not preload the entire historical skin directory, because
thousands of model JSONs can stall an Eagler resource reload past its connection
timeout. `preload-skins` may contain up to 96 preset/current-roster hashes.
Joining alone does not register skins or rebuild the shared pack. A player's
first emote with a previously unprepared skin triggers a batched pack update;
repeated requests for an already-pending skin do not schedule another bake.
That necessary update still stops old animations and updates viewers before
playback resumes. This does not guarantee a single lifetime download when
new skin models are introduced.

Xylora Visuals is now opt-in with `/visuals on`, after the required emote pack
loads; `/visuals off` remains available. Its former automatic join download
overlapped the emote reload and prevented successful acknowledgements on Eagler.
It must not automatically start a second pack while the required pack loads.

## Building and testing

Use Java 25 with the Leaf 26.3 server libraries, its patched server jar and the
RP Engine jar on the compiler classpath:

```sh
CP="$(find "$LEAF_DIR/libraries" -name '*.jar' -printf '%p:')"
javac -cp "${CP}${LEAF_DIR}/versions/26.3/leaf-26.3.jar:${RP_ENGINE_JAR}" \
  -d build/classes src/main/java/wtf/xylora/emotes/XyloraEmotes.java
jar --create --file build/XyloraEmotes-1.0.0.jar \
  -C build/classes . -C src/main/resources .
node tools/convert-emotes.cjs
node --test /home/ubuntu/xylorav2/tests/minecraft-emotes.test.cjs
```

Animation sources, licenses and conversion limitations are in
[emotes/CREDITS.txt](emotes/CREDITS.txt). Keep the original sources, converter
and licenses with any redistributed resource pack. All community motions are
imported Emotecraft assets, not procedural guesses. The converter samples the
original per-axis easing at 60 Hz, preserves the old whole-player torso convention,
and retargets rotation order, coordinate signs and root translation units.
Modern PAL files with custom bone hierarchies (including the current Let's Groove)
are deliberately excluded rather than flattened incorrectly. Display interpolation
and unsupported bending still differ from native Emotecraft; browser playback
must be checked before deploying a newly converted bundle.
The old BetterModel Roll is no longer offered: its hip/waist/chest hierarchy
cannot be faithfully represented by RP Engine's single body bone.

## Deployment

Back up affected web files first. Add `RPEngine.jar` and
`XyloraEmotes-1.0.0.jar` to the live server's plugins directory; do not replace
the existing Leaf or gameplay plugin jars. Install the authored animation
content and BetterModel player rig under `plugins/RPEngine/content`.

Write RP Engine settings **before its first startup**: `host.mode: none`,
`sync.url: ""`, `edit.enabled: false`, `telemetry.enabled: false`,
`update-check: false`, `default-bundle: ""`, all `send` switches false, and
`emotes.bake-on-join: false`. Only the addon sends the required pack. Ordinary
player cache retention is bounded to one day and 64 rigs. Registered local skins
share the one-day expiry but bypass the ordinary 64-rig cap; refresh only presets,
current-roster and selected skins, not historical uploads. Set `skin-folder` to the shared public
Eagler PNG directory. `preset-skin-folder` is relative to this addon's data
folder, or may be an absolute catalog directory.

The addon action API binds only `127.0.0.1:18745`. Its generated `bridge.key`
must remain private (0600); never put it in browser code. Port 18743 is used
by the existing voice service and must not be reused.

Register `lib/minecraft-emotes.js` with the existing `readVoiceToken` helper
in the web server. Add the deferred `g26-emotes.js` script to the core client
and bump the wrapper's core version. The web route authenticates the player
name from the login token. Pack requests with `sha1` serve the addon's immutable
`packs/<sha1>.zip` snapshots, not the changing `output/main.zip`; the addon verifies
the bytes and publishes atomically before advertising each version. Retain
snapshots while clients may still be downloading them. Unversioned requests
remain compatible with the current `output/main.zip` endpoint.
In Caddy, route `/api/mc-emotes` to the Minecraft web bridge (18721), not the
general API server (18722). Route `/apps/xc/xylora-emotes*.zip` there too, ahead
of the immutable static-assets handler, with CORS and `Cache-Control: no-store`.
The versioned v4 URL includes the exact SHA-1 query to avoid cached failures
and races between a resource-pack announcement and a subsequent skin bake.

The web bridge paces authenticated backend admissions to two per second, with
at most 40 waiting and a 20-second queue deadline. Disconnected waits are
cancelled; server-list status requests bypass this queue. The backend retry
deadline starts at admission, not before password entry or queueing. Test with
`node --test /home/ubuntu/xylorav2/tests/minecraft-admission.test.cjs`.

Warn players, save, then gracefully restart only the affected Minecraft and
web services. Check both plugins enabled, all ten offered IDs loaded, the pack route,
an authenticated wheel action, display cleanup and normal login afterward.
Never install the isolated `EmoteProbe` test plugin in production.

For rollback, restore the backed-up web files, stop Minecraft, move only the
two newly installed plugin jars out of the plugin loader directory, and
restart the affected services. Preserve worlds, inventories, existing plugins,
and the Leaf rollback archive.
