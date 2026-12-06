package wtf.xylora.emotes;

import ai.resourcepack.engine.RPEnginePlugin;
import ai.resourcepack.engine.api.BuiltPack;
import ai.resourcepack.engine.api.Puppet;
import ai.resourcepack.engine.api.PuppetAnimation;
import ai.resourcepack.engine.api.Keyframe;
import ai.resourcepack.engine.api.PuppetOptions;
import ai.resourcepack.engine.api.event.EmoteStartEvent;
import ai.resourcepack.engine.api.event.PackBuildEvent;
import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.reflect.TypeToken;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.bukkit.Bukkit;
import org.bukkit.GameMode;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.entity.ItemDisplay;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.EntityDamageEvent;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.EntitySpawnEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerResourcePackStatusEvent;
import org.bukkit.permissions.Permission;
import org.bukkit.permissions.PermissionDefault;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.ItemStack;
import org.bukkit.potion.PotionEffectType;
import org.bukkit.profile.PlayerTextures;
import org.bukkit.scoreboard.Team;

public final class XyloraEmotes extends JavaPlugin implements Listener {
    private static final Gson JSON = new Gson();
    private final Map<String, String> allowed = new LinkedHashMap<>();
    private final Map<UUID, Session> active = new HashMap<>();
    private final Set<UUID> spawning = new HashSet<>();
    private final Map<UUID, Integer> lastStart = new HashMap<>();
    private final Map<UUID, Integer> lastDamage = new HashMap<>();
    private final Map<UUID, String> loadedPack = new HashMap<>();
    private final Map<UUID, PackRequest> requestedPack = new HashMap<>();
    private final Map<UUID, Map<UUID, Long>> otherPackLoads = new HashMap<>();
    private final Map<UUID, Integer> packAttempts = new HashMap<>();
    private final Set<UUID> packQueue = new LinkedHashSet<>();
    private final Map<String, String> skins = new HashMap<>();
    private final Set<String> pendingSkins = new HashSet<>();
    private final Map<String, Map<String, List<Keyframe>>> animationRoots = new HashMap<>();
    private final Map<Team, TeamState> teams = new HashMap<>();
    private RPEnginePlugin engine;
    private HttpServer bridge;
    private ExecutorService workers;
    private byte[] key;
    private int maxActive;
    private int cooldown;
    private int maxDuration;
    private double minTps;
    private NamespacedKey puppetPart;
    private boolean baking;
    private boolean bakeAgain;
    private String snapshotSha;
    private long lastPackSendAt;
    private long snapshotRetryAt;
    private Permission emotePermission;
    private PermissionDefault previousPermissionDefault;

    private record PackRequest(UUID id, String sha1, long sentAt) {}
    private static final class TeamState {
        final boolean previous;
        int users;
        TeamState(Team team) { previous = team.canSeeFriendlyInvisibles(); }
    }
    private static final class Session {
        final Puppet rig;
        final Location origin;
        final int started;
        final int duration;
        final boolean invisible;
        final Set<Team> teams = new HashSet<>();
        final Set<UUID> viewers = new HashSet<>();
        final Set<UUID> spectators = new HashSet<>();
        Session(Puppet rig, Player player, int duration) {
            this.rig = rig;
            origin = player.getLocation();
            started = Bukkit.getCurrentTick();
            this.duration = duration;
            invisible = player.isInvisible() && !player.hasPotionEffect(PotionEffectType.INVISIBILITY);
        }
    }

    @Override public void onEnable() {
        saveDefaultConfig();
        engine = (RPEnginePlugin) Bukkit.getPluginManager().getPlugin("RPEngine");
        puppetPart = new NamespacedKey(engine, "puppet_part");
        maxActive = getConfig().getInt("max-active", 8);
        cooldown = getConfig().getInt("cooldown-ticks", 40);
        maxDuration = getConfig().getInt("max-duration-ticks", 160);
        minTps = getConfig().getDouble("min-tps", 16);
        var emotes = getConfig().getConfigurationSection("emotes");
        if (emotes == null || maxActive < 1 || maxActive > 16 || cooldown < 20 || maxDuration < 20
                || !Double.isFinite(minTps) || minTps < 0 || minTps > 20) {
            throw new IllegalStateException("Invalid emote configuration");
        }
        for (String id : emotes.getKeys(false)) allowed.put(id, emotes.getString(id, id));
        try {
            Path file = getDataFolder().toPath().resolve("bridge.key");
            if (!Files.exists(file)) {
                byte[] bytes = new byte[32];
                new SecureRandom().nextBytes(bytes);
                Files.createFile(file, java.nio.file.attribute.PosixFilePermissions.asFileAttribute(
                        java.nio.file.attribute.PosixFilePermissions.fromString("rw-------")));
                Files.writeString(file, HexFormat.of().formatHex(bytes),
                        StandardCharsets.UTF_8);
            }
            key = Files.readString(file).trim().getBytes(StandardCharsets.UTF_8);
            if (key.length != 64) throw new IOException("Invalid emote bridge key");
            bridge = HttpServer.create(new InetSocketAddress("127.0.0.1",
                    getConfig().getInt("bridge-port", 18745)), 16);
            workers = new ThreadPoolExecutor(2, 2, 0, TimeUnit.MILLISECONDS,
                    new ArrayBlockingQueue<>(16));
            bridge.setExecutor(task -> {
                try {
                    workers.execute(task);
                } catch (RejectedExecutionException error) {
                    getLogger().warning("Emote bridge is busy or shutting down; request refused");
                    throw error;
                }
            });
            bridge.createContext("/action", this::handle);
            bridge.start();
        } catch (IOException error) {
            throw new IllegalStateException("Could not start the local emote bridge", error);
        }
        emotePermission = Bukkit.getPluginManager().getPermission("rpengine.emote");
        if (emotePermission != null) {
            previousPermissionDefault = emotePermission.getDefault();
            emotePermission.setDefault(PermissionDefault.TRUE);
        }
        Bukkit.getPluginManager().registerEvents(this, this);
        loadAnimationRoots();
        loadSkins();
        Bukkit.getScheduler().runTaskTimer(this, () -> {
            int now = Bukkit.getCurrentTick();
            for (var entry : new ArrayList<>(active.entrySet())) {
                Player player = Bukkit.getPlayer(entry.getKey());
                Session session = entry.getValue();
                if (player == null || !player.isOnline() || player.isDead()
                        || player.getGameMode() == GameMode.SPECTATOR
                        || now - session.started >= session.duration || !session.rig.isValid()
                        || !player.getWorld().equals(session.origin.getWorld())
                        || player.getLocation().distanceSquared(session.origin) > 0.0625) {
                    stop(entry.getKey());
                } else {
                    concealTeam(player, session);
                    if (!player.isInvisible()) player.setInvisible(true);
                    if (now % 10 == 0) for (UUID viewerId : session.viewers) {
                        Player viewer = Bukkit.getPlayer(viewerId);
                        if (viewer != null) concealViewer(player, session, viewer);
                    }
                }
            }
        }, 1L, 1L);
        Bukkit.getScheduler().runTaskTimer(this, this::deliverPacks, 10L, 1L);
        for (Player player : Bukkit.getOnlinePlayers()) {
            engine.packs().unmarkExternal(player.getUniqueId(), "main");
            sendPack(player);
        }
        getLogger().info("Animated emotes enabled; maximum concurrent emotes: " + maxActive);
    }

    private void loadAnimationRoots() {
        Path file = engine.getDataFolder().toPath().resolve("content/xylora/emotes/community.json");
        try {
            JsonObject animations = JSON.fromJson(Files.readString(file), JsonObject.class);
            for (var entry : animations.entrySet()) {
                JsonObject animation = entry.getValue().getAsJsonObject();
                if (!animation.has("root")) continue;
                Map<String, List<Keyframe>> root = JSON.fromJson(animation.get("root"),
                        new TypeToken<Map<String, List<Keyframe>>>() {}.getType());
                double length = animation.get("length").getAsDouble();
                for (var channel : root.entrySet()) {
                    if (!List.of("rotation", "position", "scale").contains(channel.getKey())) {
                        throw new IllegalStateException("Invalid root animation channel");
                    }
                    for (Keyframe frame : channel.getValue()) {
                        if (!Double.isFinite(frame.time) || frame.time < 0 || frame.time > length
                                || frame.value == null || frame.value.length != 3) {
                            throw new IllegalStateException("Invalid root animation keyframe");
                        }
                        for (float value : frame.value) if (!Float.isFinite(value)) {
                            throw new IllegalStateException("Invalid root animation value");
                        }
                    }
                }
                animationRoots.put(entry.getKey(), root);
            }
        } catch (IOException | JsonParseException error) {
            throw new IllegalStateException("Could not load the authored whole-body animations", error);
        }
    }

    private void loadSkins() {
        Path folder = Path.of(getConfig().getString("skin-folder",
                "/home/ubuntu/xylora/public/mcskins"));
        Path presets = getDataFolder().toPath().resolve(getConfig().getString(
                "preset-skin-folder", "../XyloraGameHub/skins")).normalize();
        try (var files = Files.list(presets)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-1");
            Set<String> hashes = new LinkedHashSet<>(getConfig().getStringList("preload-skins"));
            for (Path file : files.filter(path -> path.getFileName().toString()
                    .matches("skin[0-9]+\\.png")).sorted().toList()) {
                hashes.add(HexFormat.of().formatHex(digest.digest(Files.readAllBytes(file))));
            }
            if (hashes.size() > 96) throw new IllegalStateException("Too many preloaded skins for a web-client pack");
            for (String hash : hashes) {
                if (!hash.matches("[a-f0-9]{40}")) throw new IllegalStateException("Invalid preloaded skin hash");
                String token = registerSkin(folder.resolve(hash + ".png"));
                if (token != null) pendingSkins.add(token);
            }
        } catch (IOException error) {
            throw new IllegalStateException("Could not read the local player skins", error);
        } catch (java.security.NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-1 is unavailable for matching the server skin catalog", error);
        }
        getLogger().info("Registered " + skins.size() + " local player skins without remote downloads");
        baking = true;
        Bukkit.getScheduler().runTask(this, () -> engine.puppets().bake());
    }

    private String registerSkin(Path file) throws IOException {
        if (Files.size(file) > 131072) throw new IOException("Player skin is too large: " + file.getFileName());
        String hash = file.getFileName().toString().replace(".png", "");
        String token = engine.puppets().skin(hash, Files.readAllBytes(file), false).orElse(null);
        if (token == null) {
            getLogger().warning("Could not register local skin " + hash + "; it will not use a Steve fallback");
        } else {
            skins.put(hash, token);
        }
        return token;
    }

    private String playerSkin(Player player) {
        var url = player.getPlayerProfile().getTextures().getSkin();
        if (url == null) return null;
        String path = url.getPath();
        String hash = path.substring(path.lastIndexOf('/') + 1);
        if (!hash.matches("[a-f0-9]{40}")) return null;
        Path file = Path.of(getConfig().getString("skin-folder",
                "/home/ubuntu/xylora/public/mcskins")).resolve(hash + ".png");
        if (!Files.isRegularFile(file)) return null;
        String token;
        try {
            token = registerSkin(file);
        } catch (IOException error) {
            getLogger().log(java.util.logging.Level.WARNING, "Could not load a player's local skin", error);
            return null;
        }
        if (token != null && !engine.puppets().ready(token) && pendingSkins.add(token)) {
            if (baking) bakeAgain = true;
            else {
                baking = true;
                for (Player viewer : Bukkit.getOnlinePlayers()) {
                    engine.packs().unmarkExternal(viewer.getUniqueId(), "main");
                }
                Bukkit.getScheduler().runTaskLater(this, () -> engine.puppets().bake(), 40L);
            }
        }
        return token;
    }

    @EventHandler public void built(PackBuildEvent event) {
        if (event.pack("main").isEmpty()) return;
        pendingSkins.removeIf(skin -> engine.puppets().ready(skin));
        if (bakeAgain) {
            bakeAgain = false;
            Bukkit.getScheduler().runTaskLater(this, () -> engine.puppets().bake(), 40L);
        } else {
            baking = !pendingSkins.isEmpty();
        }
        if (!event.changed("main")) return;
        for (UUID uuid : new ArrayList<>(active.keySet())) stop(uuid);
        packAttempts.clear();
        for (Player player : Bukkit.getOnlinePlayers()) {
            engine.packs().unmarkExternal(player.getUniqueId(), "main");
            sendPack(player);
        }
    }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            byte[] given = String.valueOf(exchange.getRequestHeaders().getFirst("X-Xylora-Emotes-Key"))
                    .getBytes(StandardCharsets.UTF_8);
            if (!exchange.getRequestURI().getPath().equals("/action")
                    || !exchange.getRequestMethod().equals("POST") || !MessageDigest.isEqual(key, given)) {
                respond(exchange, 403, Map.of("error", "Emote bridge access denied."));
                return;
            }
            byte[] bytes = exchange.getRequestBody().readNBytes(2049);
            if (bytes.length > 2048) {
                respond(exchange, 413, Map.of("error", "Emote request is too large."));
                return;
            }
            JsonObject body;
            try {
                body = JSON.fromJson(new String(bytes, StandardCharsets.UTF_8), JsonObject.class);
                if (body == null || !stringField(body, "name") || !stringField(body, "op")
                        || (body.has("id") && !stringField(body, "id"))) {
                    respond(exchange, 400, Map.of("error", "Invalid emote request."));
                    return;
                }
            } catch (JsonParseException error) {
                respond(exchange, 400, Map.of("error", "Invalid emote JSON."));
                return;
            }
            String name = body.get("name").getAsString();
            String op = body.get("op").getAsString();
            String id = body.has("id") ? body.get("id").getAsString() : "";
            if (!name.matches("[A-Za-z0-9_]{3,16}")
                    || !List.of("catalog", "play", "stop").contains(op)
                    || (op.equals("play") && !allowed.containsKey(id))) {
                respond(exchange, 400, Map.of("error", "Unsupported emote request."));
                return;
            }
            CompletableFuture<Map<String, Object>> future = new CompletableFuture<>();
            Bukkit.getScheduler().runTask(this, () -> {
                if (future.isDone()) return;
                try {
                    Map<String, Object> result = action(name, op, id);
                    if (!future.complete(result) && op.equals("play") && Boolean.TRUE.equals(result.get("ok"))) {
                        Player player = Bukkit.getPlayerExact(name);
                        if (player != null) stop(player.getUniqueId());
                    }
                } catch (RuntimeException error) {
                    getLogger().log(java.util.logging.Level.SEVERE, "Emote playback failed", error);
                    future.completeExceptionally(error);
                }
            });
            try {
                Map<String, Object> result = future.get(2, TimeUnit.SECONDS);
                respond(exchange, result.containsKey("error") ? 409 : 200, result);
            } catch (TimeoutException error) {
                future.cancel(false);
                getLogger().warning("Emote request timed out waiting for the server tick");
                respond(exchange, 503, Map.of("error", "The server is busy. Try again shortly."));
            } catch (InterruptedException error) {
                future.cancel(false);
                Thread.currentThread().interrupt();
                respond(exchange, 503, Map.of("error", "Emotes are shutting down."));
            } catch (ExecutionException error) {
                respond(exchange, 503, Map.of("error", "Emote playback failed."));
            }
        }
    }

    private static boolean stringField(JsonObject body, String field) {
        return body.has(field) && body.get(field).isJsonPrimitive()
                && body.getAsJsonPrimitive(field).isString();
    }

    private static void respond(HttpExchange exchange, int status, Map<String, ?> body) throws IOException {
        byte[] bytes = JSON.toJson(body).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
    }

    private Map<String, Object> action(String name, String op, String id) {
        Player player = Bukkit.getPlayerExact(name);
        if (player == null) return Map.of("error", "Join the Minecraft server first.");
        if (op.equals("catalog")) {
            var items = new ArrayList<Map<String, String>>();
            for (var entry : allowed.entrySet()) {
                if (engine.emotes().info(entry.getKey()).isPresent()) {
                    items.add(Map.of("id", entry.getKey(), "name", entry.getValue(),
                            "category", entry.getKey().startsWith("dance_") ? "Dances" : "Gestures"));
                }
            }
            if (items.isEmpty()) return Map.of("error", "The emote animations are not loaded.");
            return Map.of("items", items);
        }
        if (op.equals("stop")) {
            stop(player.getUniqueId());
            return Map.of("ok", true);
        }
        UUID uuid = player.getUniqueId();
        int now = Bukkit.getCurrentTick();
        if (active.containsKey(uuid)) return Map.of("error", "You are already emoting.");
        if (now - lastDamage.getOrDefault(uuid, now - 201) < 200) {
            return Map.of("error", "Wait 10 seconds after taking damage before emoting.");
        }
        if (now - lastStart.getOrDefault(uuid, now - cooldown) < cooldown) {
            return Map.of("error", "Wait a moment before starting another emote.");
        }
        if (Bukkit.getTPS()[0] < minTps) {
            return Map.of("error", "Emotes are paused while the server is busy. Try again shortly.");
        }
        if (active.size() >= maxActive) return Map.of("error", "Several players are emoting. Try again in a moment.");
        if (player.isDead() || player.getGameMode() == GameMode.SPECTATOR || player.isFlying()
                || !player.isOnGround() || player.isInsideVehicle() || player.isSleeping()) {
            return Map.of("error", "Stand still on the ground to emote.");
        }
        String skin = playerSkin(player);
        if (skin == null) return Map.of("error", "Your skin has not synced. Reload the Xylora game page; no Steve substitute will be used.");
        if (baking || !engine.puppets().ready(skin)) {
            return Map.of("error", "Your animated skin is being prepared. Wait for the updated pack to load.");
        }
        BuiltPack pack = engine.packs().get("main").orElse(null);
        if (pack == null) return Map.of("error", "The emote resource pack is not ready.");
        if (!pack.sha1().equals(loadedPack.get(player.getUniqueId()))) {
            sendPack(player);
            return Map.of("error", "Wait for the emote resource pack to finish downloading, then try again.");
        }
        var animation = engine.emotes().keyframes(id).orElse(null);
        if (animation == null) return Map.of("error", "This emote animation is not loaded.");
        if (animationRoots.containsKey(id)) {
            animation = new PuppetAnimation(animation.bones(), animationRoots.get(id), animation.length(), animation.loop());
        }
        var viewers = Bukkit.getOnlinePlayers().stream()
                .filter(viewer -> pack.sha1().equals(loadedPack.get(viewer.getUniqueId()))
                        && viewer.canSee(player)).toList();
        Puppet rig;
        spawning.add(uuid);
        try {
            rig = engine.puppets().spawn(player.getLocation(), PuppetOptions.builder().skin(skin)
                    .slim(player.getPlayerProfile().getTextures().getSkinModel() == PlayerTextures.SkinModel.SLIM)
                    .audience(viewers).build()).orElse(null);
        } finally {
            spawning.remove(uuid);
        }
        if (rig == null) {
            getLogger().warning("Could not spawn the prepared personal emote rig");
            return Map.of("error", "Your animated body could not be created. Try again shortly.");
        }
        Session session = new Session(rig, player,
                animation.loop() ? maxDuration
                        : Math.min(maxDuration, Math.max(1, (int) Math.ceil(animation.length() * 20))));
        active.put(uuid, session);
        try {
            concealTeam(player, session);
            player.setInvisible(true);
            player.sendEquipmentChange(player, emptyEquipment());
            for (Player viewer : viewers) revealRig(player, session, viewer);
            rig.hold(false, player.getInventory().getItemInMainHand().clone());
            rig.hold(true, player.getInventory().getItemInOffHand().clone());
            rig.play(animation, 1, 0.1, 2);
            lastStart.put(uuid, now);
        } catch (RuntimeException error) {
            stop(uuid);
            throw error;
        }
        return Map.of("ok", true, "emote", id);
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void starting(EmoteStartEvent event) {
        event.setCancelled(true);
        event.getLead().sendMessage(org.bukkit.ChatColor.YELLOW
                + "Use B or /emotes <name> for your own animated skin.");
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void command(PlayerCommandPreprocessEvent event) {
        String[] parts = event.getMessage().trim().split("\\s+", 3);
        if (!parts[0].equalsIgnoreCase("/emote") && !parts[0].equalsIgnoreCase("/rpengine:emote")) return;
        event.setCancelled(true);
        onCommand(event.getPlayer(), getCommand("emotes"), "emotes",
                parts.length == 2 ? new String[] { parts[1] } : new String[0]);
    }

    private static Map<EquipmentSlot, ItemStack> emptyEquipment() {
        Map<EquipmentSlot, ItemStack> items = new HashMap<>();
        for (EquipmentSlot slot : List.of(EquipmentSlot.HEAD, EquipmentSlot.CHEST,
                EquipmentSlot.LEGS, EquipmentSlot.FEET, EquipmentSlot.HAND,
                EquipmentSlot.OFF_HAND)) items.put(slot, new ItemStack(Material.AIR));
        return items;
    }

    private void concealTeam(Player player, Session session) {
        Team team = player.getScoreboard().getEntryTeam(player.getName());
        if (team == null) return;
        if (session.teams.add(team)) teams.computeIfAbsent(team, TeamState::new).users++;
        if (team.canSeeFriendlyInvisibles()) team.setCanSeeFriendlyInvisibles(false);
    }

    private void revealRig(Player player, Session session, Player viewer) {
        if (!session.viewers.add(viewer.getUniqueId())) return;
        session.rig.show(viewer);
        concealViewer(player, session, viewer);
        viewer.sendEquipmentChange(player, emptyEquipment());
    }

    private void concealViewer(Player player, Session session, Player viewer) {
        Team team = viewer.getScoreboard().getEntryTeam(player.getName());
        if (team != null) {
            if (session.teams.add(team)) teams.computeIfAbsent(team, TeamState::new).users++;
            if (team.canSeeFriendlyInvisibles()) team.setCanSeeFriendlyInvisibles(false);
        }
        if (viewer.equals(player)) return;
        boolean spectator = viewer.getGameMode() == GameMode.SPECTATOR;
        if (spectator && session.spectators.add(viewer.getUniqueId())) viewer.hidePlayer(this, player);
        else if (!spectator && session.spectators.remove(viewer.getUniqueId())) {
            viewer.showPlayer(this, player);
            viewer.sendEquipmentChange(player, emptyEquipment());
        }
    }

    private void stop(UUID uuid) {
        Session session = active.remove(uuid);
        if (session == null) return;
        try {
            session.rig.remove();
        } finally {
            Player player = Bukkit.getPlayer(uuid);
            if (player != null) {
                player.setInvisible(session.invisible || player.hasPotionEffect(PotionEffectType.INVISIBILITY));
                Map<EquipmentSlot, ItemStack> items = new HashMap<>();
                for (EquipmentSlot slot : emptyEquipment().keySet()) {
                    ItemStack item = player.getInventory().getItem(slot);
                    items.put(slot, item == null ? new ItemStack(Material.AIR) : item);
                }
                player.sendEquipmentChange(player, items);
                for (UUID viewerId : session.viewers) {
                    Player viewer = Bukkit.getPlayer(viewerId);
                    if (viewer != null && !viewer.equals(player)) {
                        if (session.spectators.contains(viewerId)) viewer.showPlayer(this, player);
                        viewer.sendEquipmentChange(player, items);
                    }
                }
            }
            for (Team team : session.teams) {
                TeamState state = teams.get(team);
                if (--state.users == 0) {
                    teams.remove(team);
                    if (team.getScoreboard() != null) team.setCanSeeFriendlyInvisibles(state.previous);
                }
            }
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void allowRig(EntitySpawnEvent event) {
        if (!(event.getEntity() instanceof ItemDisplay display)
                || !display.getPersistentDataContainer().has(puppetPart, PersistentDataType.BYTE)) return;
        Set<UUID> candidates = new HashSet<>(spawning);
        candidates.addAll(active.keySet());
        for (UUID uuid : candidates) {
            Player player = Bukkit.getPlayer(uuid);
            if (player != null && player.getWorld().equals(event.getLocation().getWorld())
                    && player.getLocation().distanceSquared(event.getLocation()) <= 16) {
                event.setCancelled(false);
                return;
            }
        }
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void damaged(EntityDamageEvent event) {
        if (event.getEntity() instanceof Player player) {
            lastDamage.put(player.getUniqueId(), Bukkit.getCurrentTick());
            stop(player.getUniqueId());
        }
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void attacking(EntityDamageByEntityEvent event) {
        if (event.getDamager() instanceof Player player) stop(player.getUniqueId());
    }

    @EventHandler public void pack(PlayerResourcePackStatusEvent event) {
        UUID uuid = event.getPlayer().getUniqueId();
        PackRequest request = requestedPack.get(uuid);
        if (request == null || !event.getID().equals(request.id())) {
            if (event.getStatus() == PlayerResourcePackStatusEvent.Status.ACCEPTED
                    || event.getStatus() == PlayerResourcePackStatusEvent.Status.DOWNLOADED) {
                otherPackLoads.computeIfAbsent(uuid, ignored -> new HashMap<>())
                        .put(event.getID(), System.currentTimeMillis());
            } else {
                Map<UUID, Long> loads = otherPackLoads.get(uuid);
                if (loads != null) {
                    loads.remove(event.getID());
                    if (loads.isEmpty()) otherPackLoads.remove(uuid);
                }
            }
            return;
        }
        if (event.getStatus() == PlayerResourcePackStatusEvent.Status.SUCCESSFULLY_LOADED) {
            requestedPack.remove(uuid);
            loadedPack.put(uuid, request.sha1());
            BuiltPack pack = engine.packs().get("main").orElse(null);
            if (pack == null || !pack.sha1().equals(request.sha1())) {
                sendPack(event.getPlayer());
                return;
            }
            engine.packs().markExternal(uuid, "main");
            for (var entry : active.entrySet()) {
                Player player = Bukkit.getPlayer(entry.getKey());
                if (player != null && event.getPlayer().canSee(player)) revealRig(player, entry.getValue(), event.getPlayer());
            }
            event.getPlayer().sendMessage(org.bukkit.ChatColor.GREEN + "Emotes ready! Hold B, aim at an emote, then release B.");
        } else if (List.of(PlayerResourcePackStatusEvent.Status.DECLINED,
                PlayerResourcePackStatusEvent.Status.FAILED_DOWNLOAD,
                PlayerResourcePackStatusEvent.Status.FAILED_RELOAD,
                PlayerResourcePackStatusEvent.Status.INVALID_URL,
                PlayerResourcePackStatusEvent.Status.DISCARDED).contains(event.getStatus())) {
            loadedPack.remove(uuid);
            requestedPack.remove(uuid);
            getLogger().warning("Emote pack was not loaded: " + event.getStatus());
            if (event.getStatus() == PlayerResourcePackStatusEvent.Status.DECLINED
                    || packAttempts.getOrDefault(uuid, 0) >= 2) {
                event.getPlayer().kick(net.kyori.adventure.text.Component.text(
                        "The Xylora emote pack is required. Refresh the game page and allow server resource packs."));
            } else {
                event.getPlayer().sendMessage(org.bukkit.ChatColor.YELLOW + "The emote pack failed to load; retrying once.");
                sendPack(event.getPlayer());
            }
        }
    }

    private void sendPack(Player player) {
        packQueue.add(player.getUniqueId());
    }

    private void deliverPacks() {
        long now = System.currentTimeMillis();
        for (var entry : new ArrayList<>(otherPackLoads.entrySet())) {
            entry.getValue().entrySet().removeIf(load -> {
                if (now - load.getValue() < 120000) return false;
                getLogger().warning("Another resource-pack reload timed out; releasing its emote delivery wait");
                return true;
            });
            if (entry.getValue().isEmpty()) otherPackLoads.remove(entry.getKey());
        }
        for (var entry : new ArrayList<>(requestedPack.entrySet())) {
            if (now - entry.getValue().sentAt() < 120000) continue;
            requestedPack.remove(entry.getKey());
            Player player = Bukkit.getPlayer(entry.getKey());
            getLogger().warning("Required emote pack timed out before a successful client acknowledgement");
            if (player != null) player.kick(net.kyori.adventure.text.Component.text(
                    "The resource pack did not finish loading. Refresh the game page and rejoin."));
        }
        if (baking || requestedPack.size() >= 8 || now - lastPackSendAt < 500 || now < snapshotRetryAt) return;
        BuiltPack pack = engine.packs().get("main").orElse(null);
        if (pack == null) return;
        String url;
        try {
            url = snapshotUrl(pack);
        } catch (IOException error) {
            snapshotRetryAt = now + 5000;
            getLogger().log(java.util.logging.Level.SEVERE, "Could not publish the exact emote pack version", error);
            return;
        }
        for (UUID uuid : new ArrayList<>(packQueue)) {
            if (otherPackLoads.containsKey(uuid)) continue;
            Player player = Bukkit.getPlayer(uuid);
            packQueue.remove(uuid);
            if (player == null || !player.isOnline() || requestedPack.containsKey(uuid)
                    || pack.sha1().equals(loadedPack.get(uuid))) continue;
            UUID packId = UUID.nameUUIDFromBytes(("xylora-emotes:" + pack.sha1()).getBytes(StandardCharsets.UTF_8));
            String previous = loadedPack.remove(uuid);
            if (previous != null) player.removeResourcePack(UUID.nameUUIDFromBytes(
                    ("xylora-emotes:" + previous).getBytes(StandardCharsets.UTF_8)));
            requestedPack.put(uuid, new PackRequest(packId, pack.sha1(), now));
            packAttempts.merge(uuid, 1, Integer::sum);
            player.addResourcePack(packId, url,
                    HexFormat.of().parseHex(pack.sha1()), "Animated Xylora emotes (required)", true);
            lastPackSendAt = System.currentTimeMillis();
            break;
        }
    }

    private String snapshotUrl(BuiltPack pack) throws IOException {
        if (!pack.sha1().equals(snapshotSha)) {
            byte[] bytes = Files.readAllBytes(pack.file());
            String actual;
            try {
                actual = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-1").digest(bytes));
            } catch (java.security.NoSuchAlgorithmException error) {
                throw new IllegalStateException("SHA-1 is unavailable for publishing the emote pack", error);
            }
            if (!actual.equals(pack.sha1())) throw new IOException("The built emote pack changed before publication");
            Path folder = getDataFolder().toPath().resolve("packs");
            Files.createDirectories(folder);
            Path temporary = Files.createTempFile(folder, pack.sha1(), ".tmp");
            try {
                Files.write(temporary, bytes);
                Files.move(temporary, folder.resolve(pack.sha1() + ".zip"),
                        StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } finally {
                Files.deleteIfExists(temporary);
            }
            snapshotSha = pack.sha1();
        }
        String base = getConfig().getString("pack-url");
        return base + (base.contains("?") ? "&" : "?") + "sha1=" + pack.sha1();
    }

    @EventHandler public void joined(PlayerJoinEvent event) {
        Player player = event.getPlayer();
        Bukkit.getScheduler().runTaskLater(this, () -> {
            if (!player.isOnline()) return;
            sendPack(player);
        }, 10L);
    }

    @EventHandler public void quit(PlayerQuitEvent event) {
        UUID uuid = event.getPlayer().getUniqueId();
        stop(uuid);
        lastStart.remove(uuid);
        lastDamage.remove(uuid);
        loadedPack.remove(uuid);
        requestedPack.remove(uuid);
        otherPackLoads.remove(uuid);
        packQueue.remove(uuid);
        packAttempts.remove(uuid);
        engine.packs().unmarkExternal(uuid, "main");
        for (Session session : active.values()) {
            session.viewers.remove(uuid);
            session.spectators.remove(uuid);
            session.rig.hide(event.getPlayer());
        }
    }

    @Override public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (sender instanceof Player player && args.length == 1) {
            String id = args[0].toLowerCase(Locale.ROOT);
            for (var entry : allowed.entrySet()) {
                if (entry.getValue().equalsIgnoreCase(id) || entry.getKey().equals("dance_" + id)) id = entry.getKey();
            }
            if (allowed.containsKey(id) || id.equals("stop")) {
                var result = action(player.getName(), id.equals("stop") ? "stop" : "play", id);
                if (result.containsKey("error")) player.sendMessage(org.bukkit.ChatColor.YELLOW + result.get("error").toString());
                return true;
            }
        }
        sender.sendMessage(org.bukkit.ChatColor.AQUA + "Hold B, aim at an emote and release B. Escape cancels. /emote stop ends an emote.");
        return true;
    }

    @Override public void onDisable() {
        if (bridge != null) bridge.stop(0);
        if (workers != null) workers.shutdownNow();
        for (UUID uuid : new ArrayList<>(active.keySet())) stop(uuid);
        active.clear();
        if (emotePermission != null
                && Bukkit.getPluginManager().getPermission("rpengine.emote") == emotePermission) {
            emotePermission.setDefault(previousPermissionDefault);
        }
    }
}
