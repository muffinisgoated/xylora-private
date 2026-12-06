package wtf.xylora.gamehub;

import com.destroystokyo.paper.profile.PlayerProfile;
import com.destroystokyo.paper.profile.ProfileProperty;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabCompleter;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.event.player.AsyncPlayerPreLoginEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.InventoryHolder;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.SkullMeta;
import org.bukkit.plugin.java.JavaPlugin;

/**
 * Server-side skins. The server tells every client which skin each player wears (profile textures), so
 * everybody sees the same skin no matter what is stored in their own browser.
 * Skin files are published under /mcskins/<sha1>.png on the website; the client page maps the fake
 * textures.minecraft.net URL for that sha1 to that file (see xyloracraft-auth.js).
 */
final class SkinSystem implements Listener, CommandExecutor, TabCompleter {
    private static final String TEXTURE_BASE = "https://textures.minecraft.net/texture/";
    private static final File WEB_DIR = new File(
            System.getProperty("xylora.skins.web-dir", "/home/ubuntu/xylora/public/mcskins"));
    private static final int MAX_BYTES = 262144;
    private static final long IMPORT_COOLDOWN_MS = 15000L;

    private static final class Skin {
        final String key;
        final String name;
        final String hash;
        final boolean slim;

        Skin(String key, String name, String hash, boolean slim) {
            this.key = key;
            this.name = name;
            this.hash = hash;
            this.slim = slim;
        }
    }

    private static final class MenuHolder implements InventoryHolder {
        final Map<Integer, Skin> slots = new HashMap<>();
        Inventory inventory;

        @Override
        public Inventory getInventory() {
            return inventory;
        }
    }

    private final JavaPlugin plugin;
    private final File dataFile;
    private final File customDir;
    private final Map<String, Skin> catalog = new LinkedHashMap<>();
    private final Map<UUID, Skin> chosen = new java.util.concurrent.ConcurrentHashMap<>();
    private final Map<String, UUID> authenticatedPlayers = new java.util.concurrent.ConcurrentHashMap<>();
    private final Map<UUID, Long> lastImport = new HashMap<>();
    private YamlConfiguration data;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8))
            .followRedirects(HttpClient.Redirect.NEVER).build();

    SkinSystem(JavaPlugin plugin) {
        this.plugin = plugin;
        this.dataFile = new File(plugin.getDataFolder(), "skins.yml");
        this.customDir = new File(plugin.getDataFolder(), "skins-custom");
    }

    void enable() {
        customDir.mkdirs();
        WEB_DIR.mkdirs();
        loadCatalog();
        if (!catalog.containsKey("skin1")) {
            plugin.getLogger().severe("Default Knight skin is missing from the skin catalog.");
        }
        data = YamlConfiguration.loadConfiguration(dataFile);
        for (String id : data.getKeys(false)) {
            try {
                UUID uuid = UUID.fromString(id);
                String hash = data.getString(id + ".hash", "");
                if (hash.isEmpty()) {
                    continue;
                }
                chosen.put(uuid, new Skin(data.getString(id + ".key", "custom"), data.getString(id + ".name", "Custom"),
                        hash, data.getBoolean(id + ".slim", false)));
                ensurePublished(hash, new File(customDir, id + ".png"));
            } catch (IllegalArgumentException ignored) {
                // not a player entry
            }
        }
        plugin.getServer().getPluginManager().registerEvents(this, plugin);
        for (Player player : Bukkit.getOnlinePlayers()) {
            authenticatedPlayers.put(player.getName().toLowerCase(Locale.ROOT), player.getUniqueId());
        }
        if (plugin.getCommand("skin") != null) {
            plugin.getCommand("skin").setExecutor(this);
            plugin.getCommand("skin").setTabCompleter(this);
        }
        startWebApi();
        startPositions();
        startTalking();
        plugin.getLogger().info("Skins ready: " + catalog.size() + " preset skins.");
    }

    // presets live in plugins/XyloraGameHub/skins/ with a catalog.yml (key, name, slim)
    private void loadCatalog() {
        File dir = new File(plugin.getDataFolder(), "skins");
        File index = new File(dir, "catalog.yml");
        if (!index.exists()) {
            return;
        }
        YamlConfiguration yaml = YamlConfiguration.loadConfiguration(index);
        for (String key : yaml.getKeys(false)) {
            File png = new File(dir, key + ".png");
            if (!png.isFile()) {
                continue;
            }
            try {
                byte[] bytes = Files.readAllBytes(png.toPath());
                String hash = sha1(bytes);
                publish(hash, bytes);
                catalog.put(key, new Skin(key, yaml.getString(key + ".name", key), hash, yaml.getBoolean(key + ".slim", false)));
            } catch (Exception e) {
                plugin.getLogger().warning("Could not load preset skin " + key + ": " + e.getMessage());
            }
        }
    }

    private void ensurePublished(String hash, File source) {
        File target = new File(WEB_DIR, hash + ".png");
        if (target.exists() || !source.isFile()) {
            return;
        }
        try {
            publish(hash, Files.readAllBytes(source.toPath()));
        } catch (IOException e) {
            plugin.getLogger().warning("Could not publish skin " + hash + ": " + e.getMessage());
        }
    }

    private void publish(String hash, byte[] bytes) throws IOException {
        File target = new File(WEB_DIR, hash + ".png");
        if (target.exists()) {
            return;
        }
        File tmp = new File(WEB_DIR, hash + ".tmp");
        Files.write(tmp.toPath(), bytes);
        Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING);
    }

    private static String sha1(byte[] bytes) throws Exception {
        StringBuilder out = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-1").digest(bytes)) {
            out.append(String.format("%02x", b));
        }
        return out.toString();
    }

    // skinned profile for a lobby NPC (preset key from the catalog), or null if that preset is missing
    PlayerProfile npcProfile(String key, String name) {
        Skin skin = catalog.get(key);
        if (skin == null) {
            return null;
        }
        UUID id = UUID.nameUUIDFromBytes(("xylora-npc-" + skin.hash + name).getBytes(StandardCharsets.UTF_8));
        PlayerProfile profile = Bukkit.createProfile(id, name);
        profile.setProperty(new ProfileProperty("textures", texturesValue(id, name, skin)));
        return profile;
    }

    io.papermc.paper.datacomponent.item.ResolvableProfile npcResolvableProfile(String key, String name) {
        Skin skin = catalog.get(key);
        if (skin == null) {
            return null;
        }
        UUID id = UUID.nameUUIDFromBytes(("xylora-npc-" + skin.hash + name).getBytes(StandardCharsets.UTF_8));
        return io.papermc.paper.datacomponent.item.ResolvableProfile.resolvableProfile().uuid(id).name(name)
                .addProperty(new ProfileProperty("textures", texturesValue(id, name, skin))).build();
    }

    private String texturesValue(UUID uuid, String name, Skin skin) {
        String json = "{\"timestamp\":" + System.currentTimeMillis() + ",\"profileId\":\"" + uuid.toString().replace("-", "")
                + "\",\"profileName\":\"" + name.replace("\"", "") + "\",\"textures\":{\"SKIN\":{\"url\":\"" + TEXTURE_BASE
                + skin.hash + "\"" + (skin.slim ? ",\"metadata\":{\"model\":\"slim\"}" : "") + "}}}";
        return Base64.getEncoder().encodeToString(json.getBytes(StandardCharsets.UTF_8));
    }

    private void save(UUID uuid, Skin skin) {
        if (skin == null) {
            data.set(uuid.toString(), null);
            chosen.remove(uuid);
        } else {
            data.set(uuid + ".key", skin.key);
            data.set(uuid + ".name", skin.name);
            data.set(uuid + ".hash", skin.hash);
            data.set(uuid + ".slim", skin.slim);
            chosen.put(uuid, skin);
        }
        try {
            data.save(dataFile);
        } catch (IOException e) {
            plugin.getLogger().warning("Could not save skins.yml: " + e.getMessage());
        }
    }

    // the skin is part of the login profile, so other players already see it when the player appears
    @EventHandler(priority = EventPriority.HIGH)
    public void onPreLogin(AsyncPlayerPreLoginEvent event) {
        Skin skin = chosen.getOrDefault(event.getUniqueId(), catalog.get("skin1"));
        if (skin == null) {
            return;
        }
        PlayerProfile profile = event.getPlayerProfile();
        profile.setProperty(new ProfileProperty("textures", texturesValue(event.getUniqueId(), event.getName(), skin)));
        event.setPlayerProfile(profile);
    }

    @EventHandler
    public void onJoin(PlayerJoinEvent event) {
        Player player = event.getPlayer();
        authenticatedPlayers.put(player.getName().toLowerCase(Locale.ROOT), player.getUniqueId());
        Skin skin = chosen.getOrDefault(player.getUniqueId(), catalog.get("skin1"));
        if (skin == null) {
            return;
        }

        boolean has = player.getPlayerProfile().getProperties().stream().anyMatch(p -> p.getName().equals("textures"));
        if (!has) {
            plugin.getServer().getScheduler().runTaskLater(plugin, () -> apply(player, skin), 10L);
        }
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent event) {
        Player player = event.getPlayer();
        authenticatedPlayers.remove(player.getName().toLowerCase(Locale.ROOT), player.getUniqueId());
    }

    private void apply(Player player, Skin skin) {
        if (!player.isOnline()) {
            return;
        }
        if (skin == null) {
            skin = catalog.get("skin1");
            if (skin == null) {
                plugin.getLogger().severe("Cannot apply the default Knight skin: skin1 is missing.");
                return;
            }
        }
        PlayerProfile profile = player.getPlayerProfile();
        profile.removeProperty("textures");
        if (skin != null) {
            profile.setProperty(new ProfileProperty("textures", texturesValue(player.getUniqueId(), player.getName(), skin)));
        }
        player.setPlayerProfile(profile);
        // re-send the player to everyone so already-connected clients pick up the new skin
        for (Player other : Bukkit.getOnlinePlayers()) {
            if (!other.equals(player)) {
                other.hidePlayer(plugin, player);
            }
        }
        plugin.getServer().getScheduler().runTaskLater(plugin, () -> {
            for (Player other : Bukkit.getOnlinePlayers()) {
                if (!other.equals(player)) {
                    other.showPlayer(plugin, player);
                }
            }
        }, 3L);
    }


    private HttpServer api;
    private final Map<String, long[]> ipHits = new HashMap<>();

    // Player positions for the voice relay (proximity chat); rebuilt on the main thread twice a second
    private volatile String positionsJson = "[]";
    private org.bukkit.scheduler.BukkitTask positionsTask;

    // Names the voice relay says are talking right now; they get a mic next to their nametag
    private volatile java.util.Set<String> talkingNames = java.util.Set.of();
    private org.bukkit.scheduler.BukkitTask talkingTask;

    private void startTalking() {
        talkingTask = Bukkit.getScheduler().runTaskTimer(plugin, () -> {
            java.util.Set<String> talking = talkingNames;
            net.kyori.adventure.text.Component suffix = net.kyori.adventure.text.serializer.legacy.LegacyComponentSerializer
                    .legacySection().deserialize(" \u00a7a\uD83C\uDFA4");
            java.util.Set<String> wanted = new java.util.HashSet<>();
            for (Player p : Bukkit.getOnlinePlayers()) {
                if (talking.contains(p.getName().toLowerCase(Locale.ROOT))) {
                    wanted.add(p.getName());
                }
            }
            for (Player viewer : Bukkit.getOnlinePlayers()) {
                org.bukkit.scoreboard.Scoreboard board = viewer.getScoreboard();
                org.bukkit.scoreboard.Team team = board.getTeam("xvmic");
                if (team == null) {
                    if (wanted.isEmpty()) {
                        continue;
                    }
                    team = board.registerNewTeam("xvmic");
                    team.suffix(suffix);
                }
                for (String entry : new java.util.ArrayList<>(team.getEntries())) {
                    if (!wanted.contains(entry)) {
                        team.removeEntry(entry);
                    }
                }
                for (String name : wanted) {
                    if (!team.hasEntry(name)) {
                        team.addEntry(name);
                    }
                }
            }
        }, 20L, 4L);
    }

    private void handleTalking(HttpExchange ex) throws IOException {
        try {
            if (!ex.getRequestMethod().equals("POST")) {
                reply(ex, 405, "post only");
                return;
            }
            byte[] raw = ex.getRequestBody().readNBytes(4001);
            if (raw.length > 4000) {
                reply(ex, 413, "too large");
                return;
            }
            java.util.Set<String> names = new java.util.HashSet<>();
            for (com.google.gson.JsonElement e : com.google.gson.JsonParser.parseString(new String(raw, StandardCharsets.UTF_8)).getAsJsonArray()) {
                names.add(e.getAsString().toLowerCase(Locale.ROOT));
            }
            talkingNames = names;
            reply(ex, 200, "ok");
        } catch (RuntimeException e) {
            reply(ex, 400, "bad request");
        } finally {
            ex.close();
        }
    }

    void disable() {
        if (talkingTask != null) {
            talkingTask.cancel();
        }
        if (positionsTask != null) {
            positionsTask.cancel();
        }
        if (api != null) {
            api.stop(0);
        }
    }

    private void startPositions() {
        positionsTask = Bukkit.getScheduler().runTaskTimer(plugin, () -> {
            com.google.gson.JsonArray all = new com.google.gson.JsonArray();
            for (Player player : Bukkit.getOnlinePlayers()) {
                Location at = player.getLocation();
                JsonObject one = new JsonObject();
                one.addProperty("n", player.getName());
                one.addProperty("w", at.getWorld().getName());
                one.addProperty("x", Math.round(at.getX() * 10) / 10.0);
                one.addProperty("y", Math.round(at.getY() * 10) / 10.0);
                one.addProperty("z", Math.round(at.getZ() * 10) / 10.0);
                one.addProperty("r", Math.round(at.getYaw() * 10) / 10.0);
                one.addProperty("s", player.getGameMode() == org.bukkit.GameMode.SPECTATOR);
                all.add(one);
            }
            positionsJson = all.toString();
        }, 20L, 2L);
    }

    private void handlePositions(HttpExchange ex) throws IOException {
        try {
            byte[] out = positionsJson.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
        } finally {
            ex.close();
        }
    }

    // The game page posts the skin selected in Edit Profile here (Caddy: /api/mcskin -> 127.0.0.1:18741)
    private void startWebApi() {
        try {
            int port = Integer.parseInt(System.getProperty("xylora.skins.api-port", "18741"));
            api = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), port), 16);
            api.createContext("/api/mcskin", this::handleApi);
            api.createContext("/positions", this::handlePositions);
            api.createContext("/talking", this::handleTalking);
            api.setExecutor(java.util.concurrent.Executors.newFixedThreadPool(2));
            api.start();
        } catch (IOException e) {
            plugin.getLogger().warning("Skin web API not started: " + e.getMessage());
        }
    }

    private void reply(HttpExchange ex, int code, String text) throws IOException {
        byte[] out = text.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "text/plain");
        ex.sendResponseHeaders(code, out.length);
        ex.getResponseBody().write(out);
        ex.close();
    }

    private void handleApi(HttpExchange ex) throws IOException {
        try {
            if (!ex.getRequestMethod().equals("POST")) {
                reply(ex, 405, "post only");
                return;
            }
            String ip = ex.getRequestHeaders().getFirst("X-Forwarded-For");
            ip = ip == null ? "local" : ip.split(",")[0].trim();
            long now = System.currentTimeMillis();
            synchronized (ipHits) {
                long[] hit = ipHits.computeIfAbsent(ip, k -> new long[] {now, 0});
                if (now - hit[0] > 60000) {
                    hit[0] = now;
                    hit[1] = 0;
                }
                if (++hit[1] > 12) {
                    reply(ex, 429, "slow down");
                    return;
                }
                if (ipHits.size() > 5000) {
                    ipHits.clear();
                }
            }
            byte[] raw = ex.getRequestBody().readNBytes(40001);
            if (raw.length > 40000) {
                reply(ex, 413, "too large");
                return;
            }
            JsonObject json = JsonParser.parseString(new String(raw, StandardCharsets.UTF_8)).getAsJsonObject();
            String name = json.get("name").getAsString();
            if (!name.matches("[A-Za-z0-9_]{3,16}")) {
                reply(ex, 400, "bad name");
                return;
            }
            UUID uuid = authenticatedPlayers.get(name.toLowerCase(Locale.ROOT));
            if (uuid == null) {
                reply(ex, 409, "join the server before syncing your skin");
                return;
            }
            Skin skin = null;
            if (!json.has("reset")) {
                byte[] abgr = Base64.getDecoder().decode(json.get("data").getAsString());
                if (abgr.length != 16384) {
                    reply(ex, 400, "bad skin");
                    return;
                }
                boolean slim = json.has("model") && json.get("model").getAsInt() == 1;
                BufferedImage image = new BufferedImage(64, 64, BufferedImage.TYPE_INT_ARGB);
                for (int i = 0; i < 4096; i++) {
                    int a = abgr[i * 4] & 255, b = abgr[i * 4 + 1] & 255, g = abgr[i * 4 + 2] & 255, r = abgr[i * 4 + 3] & 255;
                    image.setRGB(i % 64, i / 64, (a << 24) | (r << 16) | (g << 8) | b);
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                ImageIO.write(image, "png", out);
                byte[] png = out.toByteArray();
                String hash = sha1(png);
                publish(hash, png);
                Files.write(new File(customDir, uuid + ".png").toPath(), png);
                skin = new Skin("custom", "Imported skin", hash, slim);
            }
            final Skin chosenSkin = skin;
            Skin before = chosen.get(uuid);
            boolean same = before == null ? chosenSkin == null : chosenSkin != null && before.hash.equals(chosenSkin.hash) && before.slim == chosenSkin.slim;
            if (!same) {
                plugin.getServer().getScheduler().runTask(plugin, () -> {
                    save(uuid, chosenSkin);
                    Player online = Bukkit.getPlayer(uuid);
                    if (online != null) {
                        apply(online, chosenSkin);
                    }
                });
            }
            reply(ex, 200, "ok");
        } catch (Exception e) {
            reply(ex, 400, "error");
        }
    }

    private Skin find(String text) {
        String q = text.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        for (Skin skin : catalog.values()) {
            if (skin.key.replaceAll("[^a-z0-9]", "").equals(q) || skin.name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "").equals(q)) {
                return skin;
            }
        }
        return null;
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!(sender instanceof Player player)) {
            sender.sendMessage("Players only.");
            return true;
        }
        if (args.length == 0) {
            openMenu(player);
            return true;
        }
        String sub = args[0].toLowerCase(Locale.ROOT);
        if (sub.equals("list")) {
            player.sendMessage(ChatColor.GREEN + "Skins: " + ChatColor.WHITE + "default, "
                    + String.join(", ", catalog.values().stream().map(s -> s.name).toList()));
            player.sendMessage(ChatColor.GRAY + "Use /skin <name>, /skin import <image link>, or /skin to open the menu.");
        } else if (sub.equals("reset") || sub.equals("default") || sub.equals("normal")) {
            save(player.getUniqueId(), null);
            apply(player, null);
            player.sendMessage(ChatColor.GREEN + "Skin reset to Knight.");
        } else if (sub.equals("import") || sub.equals("url") || sub.equals("custom")) {
            if (args.length < 2) {
                Skin mine = customOf(player.getUniqueId());
                if (mine != null) {
                    save(player.getUniqueId(), mine);
                    apply(player, mine);
                    player.sendMessage(ChatColor.GREEN + "Wearing your imported skin.");
                } else {
                    player.sendMessage(ChatColor.YELLOW + "Usage: /skin import <direct link to a 64x64 skin .png> [slim|classic]");
                }
                return true;
            }
            importSkin(player, args[1], args.length > 2 ? args[2].toLowerCase(Locale.ROOT) : "auto");
        } else {
            Skin skin = find(String.join(" ", args));
            if (skin == null) {
                player.sendMessage(ChatColor.RED + "No skin with that name. Use /skin list.");
                return true;
            }
            wear(player, skin);
        }
        return true;
    }

    private void wear(Player player, Skin skin) {
        save(player.getUniqueId(), skin);
        apply(player, skin);
        player.sendMessage(ChatColor.GREEN + "You are now wearing " + skin.name + ". Everyone can see it.");
    }

    private Skin customOf(UUID uuid) {
        File file = new File(customDir, uuid + ".png");
        if (!file.isFile()) {
            return null;
        }
        try {
            byte[] bytes = Files.readAllBytes(file.toPath());
            BufferedImage image = ImageIO.read(new ByteArrayInputStream(bytes));
            return new Skin("custom", "Imported skin", sha1(bytes), image != null && detectSlim(image));
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {
        List<String> out = new ArrayList<>();
        if (args.length == 1) {
            out.add("list");
            out.add("reset");
            out.add("import");
            catalog.values().forEach(s -> out.add(s.key));
            out.removeIf(s -> !s.startsWith(args[0].toLowerCase(Locale.ROOT)));
        } else if (args.length == 3 && args[0].equalsIgnoreCase("import")) {
            out.add("slim");
            out.add("classic");
        }
        return out;
    }

    private void openMenu(Player player) {
        MenuHolder holder = new MenuHolder();
        List<Skin> entries = new ArrayList<>(catalog.values());
        Skin mine = customOf(player.getUniqueId());
        int rows = Math.max(2, (entries.size() + 2 + 8) / 9 + 1);
        Inventory inventory = Bukkit.createInventory(holder, Math.min(54, rows * 9), "Choose your skin");
        holder.inventory = inventory;
        int slot = 0;
        ItemStack reset = new ItemStack(Material.BARRIER);
        var rm = reset.getItemMeta();
        rm.setDisplayName(ChatColor.YELLOW + "Default skin (Knight)");
        reset.setItemMeta(rm);
        inventory.setItem(slot, reset);
        holder.slots.put(slot++, null);
        List<Skin> all = new ArrayList<>(entries);
        if (mine != null) {
            all.add(mine);
        }
        Skin current = chosen.get(player.getUniqueId());
        for (Skin skin : all) {
            if (slot >= inventory.getSize() - 9) {
                break;
            }
            inventory.setItem(slot, head(player, skin, current != null && current.hash.equals(skin.hash)));
            holder.slots.put(slot++, skin);
        }
        ItemStack help = new ItemStack(Material.PAPER);
        var hm = help.getItemMeta();
        hm.setDisplayName(ChatColor.AQUA + "Import your own skin");
        hm.setLore(List.of(ChatColor.GRAY + "/skin import <link to a .png>", ChatColor.GRAY + "64x64 skin, classic or slim arms"));
        help.setItemMeta(hm);
        inventory.setItem(inventory.getSize() - 5, help);
        player.openInventory(inventory);
    }

    private ItemStack head(Player viewer, Skin skin, boolean selected) {
        ItemStack item = new ItemStack(Material.PLAYER_HEAD);
        SkullMeta meta = (SkullMeta) item.getItemMeta();
        UUID id = UUID.nameUUIDFromBytes(("xylora-skin-" + skin.hash).getBytes(StandardCharsets.UTF_8));
        PlayerProfile profile = Bukkit.createProfile(id, "skin");
        profile.setProperty(new ProfileProperty("textures", texturesValue(id, "skin", skin)));
        meta.setPlayerProfile(profile);
        meta.setDisplayName((selected ? ChatColor.GREEN + "✔ " : ChatColor.WHITE + "") + skin.name);
        meta.setLore(List.of(ChatColor.GRAY + (skin.slim ? "Slim arms" : "Classic arms"), ChatColor.YELLOW + "Click to wear"));
        item.setItemMeta(meta);
        return item;
    }

    @EventHandler
    public void onClick(InventoryClickEvent event) {
        if (!(event.getInventory().getHolder() instanceof MenuHolder holder)) {
            return;
        }
        event.setCancelled(true);
        if (!(event.getWhoClicked() instanceof Player player) || event.getClickedInventory() != event.getInventory()) {
            return;
        }
        int slot = event.getSlot();
        if (!holder.slots.containsKey(slot)) {
            return;
        }
        Skin skin = holder.slots.get(slot);
        player.closeInventory();
        if (skin == null) {
            save(player.getUniqueId(), null);
            apply(player, null);
            player.sendMessage(ChatColor.GREEN + "Skin reset to Knight.");
        } else {
            wear(player, skin);
        }
    }

    @EventHandler
    public void onDrag(InventoryDragEvent event) {
        if (event.getInventory().getHolder() instanceof MenuHolder) {
            event.setCancelled(true);
        }
    }

    // classic arms are 4px wide, slim arms 3px: the extra column is transparent on slim skins
    private static boolean detectSlim(BufferedImage image) {
        if (image.getHeight() < 64) {
            return false;
        }
        for (int x = 54; x <= 55; x++) {
            for (int y = 20; y < 32; y++) {
                if ((image.getRGB(x, y) >>> 24) != 0) {
                    return false;
                }
            }
        }
        return true;
    }

    private void importSkin(Player player, String link, String model) {
        long now = System.currentTimeMillis();
        Long last = lastImport.get(player.getUniqueId());
        if (last != null && now - last < IMPORT_COOLDOWN_MS) {
            player.sendMessage(ChatColor.RED + "Please wait a few seconds before importing again.");
            return;
        }
        lastImport.put(player.getUniqueId(), now);
        player.sendMessage(ChatColor.GRAY + "Downloading your skin...");
        UUID uuid = player.getUniqueId();
        plugin.getServer().getScheduler().runTaskAsynchronously(plugin, () -> {
            String error = null;
            Skin result = null;
            try {
                byte[] raw = download(link);
                BufferedImage image = ImageIO.read(new ByteArrayInputStream(raw));
                if (image == null) {
                    throw new IllegalArgumentException("That link is not a PNG image.");
                }
                int w = image.getWidth(), h = image.getHeight();
                if (w != 64 || (h != 64 && h != 32)) {
                    throw new IllegalArgumentException("Skins must be 64x64 (found " + w + "x" + h + ").");
                }
                // re-encode so nothing but pixels is kept
                BufferedImage clean = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
                clean.getGraphics().drawImage(image, 0, 0, null);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                ImageIO.write(clean, "png", out);
                byte[] png = out.toByteArray();
                boolean slim = model.equals("slim") || (!model.equals("classic") && detectSlim(clean));
                String hash = sha1(png);
                Files.write(new File(customDir, uuid + ".png").toPath(), png);
                publish(hash, png);
                result = new Skin("custom", "Imported skin", hash, slim);
            } catch (IllegalArgumentException e) {
                error = e.getMessage();
            } catch (Exception e) {
                error = "Could not download that skin. Use a direct link to the .png image.";
            }
            String finalError = error;
            Skin finalResult = result;
            plugin.getServer().getScheduler().runTask(plugin, () -> {
                if (finalError != null) {
                    player.sendMessage(ChatColor.RED + finalError);
                    return;
                }
                save(uuid, finalResult);
                apply(player, finalResult);
                player.sendMessage(ChatColor.GREEN + "Skin imported (" + (finalResult.slim ? "slim" : "classic")
                        + " arms). Everyone can see it. If the arms look wrong use /skin import <link> slim|classic.");
            });
        });
    }

    private byte[] download(String link) throws Exception {
        URI uri = URI.create(link.trim());
        for (int hop = 0; hop < 4; hop++) {
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) {
                throw new IllegalArgumentException("Use a direct https link to a .png image.");
            }
            for (InetAddress address : InetAddress.getAllByName(uri.getHost())) {
                if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                        || address.isSiteLocalAddress() || address.isMulticastAddress()
                        || (address.getAddress().length == 16 && (address.getAddress()[0] & 0xfe) == 0xfc)) {
                    throw new IllegalArgumentException("That link is not allowed.");
                }
            }
            HttpResponse<InputStream> response = http.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(12))
                    .header("User-Agent", "Mozilla/5.0 XyloraSkins").GET().build(), HttpResponse.BodyHandlers.ofInputStream());
            int code = response.statusCode();
            if (code >= 300 && code < 400 && response.headers().firstValue("location").isPresent()) {
                response.body().close();
                uri = uri.resolve(response.headers().firstValue("location").get());
                continue;
            }
            if (code != 200) {
                response.body().close();
                throw new IllegalArgumentException("The link returned an error (" + code + ").");
            }
            try (InputStream in = response.body()) {
                byte[] bytes = in.readNBytes(MAX_BYTES + 1);
                if (bytes.length > MAX_BYTES) {
                    throw new IllegalArgumentException("That file is too large for a skin.");
                }
                return bytes;
            }
        }
        throw new IllegalArgumentException("Too many redirects.");
    }
}
