package wtf.xylora.gamehub;

import java.io.DataInputStream;
import java.io.File;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.zip.GZIPInputStream;
import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.GameMode;
import org.bukkit.GameRule;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.Particle;
import org.bukkit.Sound;
import org.bukkit.World;
import org.bukkit.block.data.BlockData;
import org.bukkit.boss.BarColor;
import org.bukkit.boss.BarStyle;
import org.bukkit.boss.BossBar;
import org.bukkit.entity.BlockDisplay;
import org.bukkit.entity.EntityType;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.Action;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.EntityDamageEvent;
import org.bukkit.event.entity.FoodLevelChangeEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.event.player.PlayerChangedWorldEvent;
import org.bukkit.event.player.PlayerDropItemEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerMoveEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerSwapHandItemsEvent;
import org.bukkit.event.player.PlayerToggleSprintEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.potion.PotionEffect;
import org.bukkit.potion.PotionEffectType;
import org.bukkit.scoreboard.Scoreboard;
import org.bukkit.scoreboard.Team;

final class PropHunt implements Listener {
    static final String WORLD = "xylora_prophunt";
    private static final String VOTE_TITLE = "§6§lPick a Map";
    private static final String BLOCK_TITLE = "§a§lChoose Your Block";
    private static final int MIN_PLAYERS = 3;
    private static final int VOTE_SECONDS = 25, HIDE_SECONDS = 60, HUNT_SECONDS = 900, WHISTLE_EVERY = 60;
    private static final int[] MAP_SLOTS = {10, 11, 12, 14, 15, 16};
    private static final int[] BLOCK_SLOTS = {2, 3, 4, 5, 6, 11, 12, 13, 14, 15};

    private enum Phase { IDLE, VOTING, HIDING, HUNTING, ENDING }

    private static final class GameMap {
        final String name;
        final Material icon;
        final List<Location> spawns = new ArrayList<>();
        final List<Material> props = new ArrayList<>();
        GameMap(String name, Material icon) {
            this.name = name;
            this.icon = icon;
        }
    }

    private final XyloraGameHub plugin;
    private final Random random = new Random();
    private final List<GameMap> maps = new ArrayList<>();
    private final Set<UUID> players = new LinkedHashSet<>();
    private final Set<UUID> matchPlayers = new HashSet<>();
    private final Set<UUID> hunters = new HashSet<>();
    private final Set<UUID> hiders = new HashSet<>();
    private final Set<UUID> spectators = new HashSet<>();
    private final Set<UUID> locked = new HashSet<>();
    private final Map<UUID, Long> lockStamp = new HashMap<>();
    private final Map<UUID, Integer> votes = new HashMap<>();
    private final Map<UUID, Material> choice = new HashMap<>();
    private final Map<UUID, BlockDisplay> displays = new HashMap<>();
    private final Map<UUID, Team> oldTeams = new HashMap<>();
    private final BossBar bar = Bukkit.createBossBar("Prop Hunt", BarColor.GREEN, BarStyle.SOLID);
    private Phase phase = Phase.IDLE;
    private int seconds;
    private int elapsed;
    private GameMap current;
    private Location waiting;
    private boolean ready;

    PropHunt(XyloraGameHub plugin) {
        this.plugin = plugin;
        Bukkit.getScheduler().runTask(plugin, this::buildWorld);
        Bukkit.getScheduler().runTaskTimer(plugin, this::tick, 40L, 20L);
        Bukkit.getScheduler().runTaskTimer(plugin, this::syncProps, 40L, 1L);
    }

    boolean isActive(Player p) {
        return players.contains(p.getUniqueId());
    }

    private boolean inWorld(Player p) {
        return p.getWorld().getName().equals(WORLD);
    }

    // ---------- world / maps ----------

    private void buildWorld() {
        World w = plugin.createVoidWorld(WORLD);
        if (w == null) {
            plugin.getLogger().severe("Prop Hunt world could not be created.");
            return;
        }
        w.setGameRule(GameRule.DO_DAYLIGHT_CYCLE, false);
        w.setGameRule(GameRule.DO_MOB_SPAWNING, false);
        w.setGameRule(GameRule.DO_WEATHER_CYCLE, false);
        w.setTime(6000);
        File marker = new File(plugin.getDataFolder(), "prophunt.maps-v2");
        boolean build = !marker.exists();
        try {
            GameMap metro = new GameMap("Metro Station", Material.POLISHED_ANDESITE);
            loadMetro(w, metro, build);
            maps.add(metro);
            String[] names = {"Medieval Village", "Desert Bazaar", "Frozen Village", "Industrial Yard", "Suburb Park"};
            Material[] icons = {Material.STONE_BRICKS, Material.SANDSTONE, Material.PACKED_ICE, Material.IRON_BLOCK, Material.OAK_DOOR};
            for (int i = 0; i < names.length; i++) {
                int ox = 1000 * (i + 1);
                MapKit kit = switch (i) {
                    case 0 -> MapBuilders.medieval(w, ox, 0, !build);
                    case 1 -> MapBuilders.desert(w, ox, 0, !build);
                    case 2 -> MapBuilders.frozen(w, ox, 0, !build);
                    case 3 -> MapBuilders.industrial(w, ox, 0, !build);
                    default -> MapBuilders.suburb(w, ox, 0, !build);
                };
                GameMap gm = new GameMap(names[i], icons[i]);
                gm.spawns.addAll(kit.spawns(160));
                gm.props.addAll(kit.props);
                maps.add(gm);
                plugin.getLogger().info("Prop Hunt map " + names[i] + ": " + gm.spawns.size() + " spawns");
            }
            File wm = new File(plugin.getDataFolder(), "prophunt.waiting-v2");
            boolean wb = !wm.exists();
            buildWaitingRoom(w, wb);
            if (wb) {
                plugin.getDataFolder().mkdirs();
                wm.createNewFile();
            }
            if (build) {
                plugin.getDataFolder().mkdirs();
                marker.createNewFile();
            }
            ready = true;
        } catch (Exception e) {
            plugin.getLogger().log(java.util.logging.Level.SEVERE, "Prop Hunt setup failed", e);
        }
    }

    private void loadMetro(World w, GameMap map, boolean build) throws Exception {
        try (InputStream raw = plugin.getResource("prophunt/metro.bin");
                DataInputStream in = new DataInputStream(new GZIPInputStream(raw))) {
            in.readInt(); in.readInt(); in.readInt();
            int pc = in.readInt();
            BlockData[] palette = new BlockData[pc];
            for (int i = 0; i < pc; i++) {
                byte[] b = new byte[in.readUnsignedShort()];
                in.readFully(b);
                try {
                    palette[i] = Bukkit.createBlockData(new String(b));
                } catch (IllegalArgumentException e) {
                    palette[i] = null;
                }
            }
            int n = in.readInt();
            for (int i = 0; i < n; i++) {
                int x = in.readUnsignedByte(), y = in.readUnsignedByte(), z = in.readUnsignedByte();
                BlockData d = palette[in.readUnsignedShort()];
                if (build && d != null) {
                    w.getBlockAt(x, 64 + y, z).setBlockData(d, false);
                }
            }
            int s = in.readInt();
            for (int i = 0; i < s; i++) {
                map.spawns.add(new Location(w, in.readUnsignedByte() + 0.5, 64 + in.readUnsignedByte(),
                        in.readUnsignedByte() + 0.5));
            }
            int plen = in.readUnsignedShort();
            byte[] pb = new byte[plen];
            in.readFully(pb);
            for (String name : new String(pb).split(",")) {
                Material m = Material.matchMaterial(name);
                if (m != null && m.isBlock()) {
                    map.props.add(m);
                }
            }
        }
    }

    private void fill(World w, int x1, int y1, int z1, int x2, int y2, int z2, Material m) {
        for (int x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) {
            for (int y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
                for (int z = Math.min(z1, z2); z <= Math.max(z1, z2); z++) {
                    w.getBlockAt(x, y, z).setType(m, false);
                }
            }
        }
    }

    private void box(World w, int ox, int oy, int oz, int sx, int sy, int sz, Material wall, Material post, Material glass) {
        fill(w, ox, oy, oz, ox + sx - 1, oy + sy - 1, oz + sz - 1, wall);
        fill(w, ox + 1, oy + 1, oz + 1, ox + sx - 2, oy + sy - 2, oz + sz - 2, Material.AIR);
        for (int[] c : new int[][] {{0, 0}, {sx - 1, 0}, {0, sz - 1}, {sx - 1, sz - 1}}) {
            fill(w, ox + c[0], oy, oz + c[1], ox + c[0], oy + sy - 1, oz + c[1], post);
        }
        fill(w, ox + 2, oy + 2, oz, ox + sx - 3, oy + 2, oz, glass);
        fill(w, ox + 2, oy + 2, oz + sz - 1, ox + sx - 3, oy + 2, oz + sz - 1, glass);
        fill(w, ox + sx / 2, oy + 1, oz, ox + sx / 2, oy + 2, oz, Material.AIR);
    }

    private void scatterSpawns(World w, GameMap map, int x0, int z0, int sx, int sz, int y, int count) {
        Random r = new Random(7);
        for (int tries = 0; tries < 20000 && map.spawns.size() < count; tries++) {
            int x = x0 + 2 + r.nextInt(sx - 4), z = z0 + 2 + r.nextInt(sz - 4);
            if (w.getBlockAt(x, y, z).isEmpty() && w.getBlockAt(x, y + 1, z).isEmpty()
                    && !w.getBlockAt(x, y - 1, z).isEmpty()) {
                map.spawns.add(new Location(w, x + 0.5, y, z + 0.5));
            }
        }
    }

    private void walls(World w, int x0, int z0, int sx, int sz, int y, int h) {
        fill(w, x0 - 1, y, z0 - 1, x0 + sx, y + h, z0 - 1, Material.BARRIER);
        fill(w, x0 - 1, y, z0 + sz, x0 + sx, y + h, z0 + sz, Material.BARRIER);
        fill(w, x0 - 1, y, z0, x0 - 1, y + h, z0 + sz - 1, Material.BARRIER);
        fill(w, x0 + sx, y, z0, x0 + sx, y + h, z0 + sz - 1, Material.BARRIER);
    }

    private void buildWaitingRoom(World w, boolean build) {
        int x0 = 3000, z0 = 0, y = 100, s = 25, c = s / 2;
        waiting = new Location(w, x0 + c + 0.5, y + 1, z0 + c + 0.5, 0f, 0f);
        if (!build) {
            return;
        }
        fill(w, x0 - 2, y - 3, z0 - 2, x0 + s + 1, y + 14, z0 + s + 1, Material.AIR);
        fill(w, x0, y - 2, z0, x0 + s - 1, y + 10, z0 + s - 1, Material.DEEPSLATE_TILES);
        fill(w, x0 + 1, y, z0 + 1, x0 + s - 2, y + 9, z0 + s - 2, Material.AIR);
        for (int x = 0; x < s; x++) {
            for (int z = 0; z < s; z++) {
                int d = Math.max(Math.abs(x - c), Math.abs(z - c));
                Material floor = d <= 2 ? Material.SEA_LANTERN
                        : d == 3 ? Material.GOLD_BLOCK
                        : d <= 6 ? (((x + z) & 1) == 0 ? Material.POLISHED_DIORITE : Material.SMOOTH_QUARTZ)
                        : (((x + z) & 1) == 0 ? Material.POLISHED_DEEPSLATE : Material.DEEPSLATE_TILES);
                w.getBlockAt(x0 + x, y - 1, z0 + z).setType(floor, false);
                boolean ring = (x - c) % 4 == 0 && (z - c) % 4 == 0 && d > 3;
                w.getBlockAt(x0 + x, y + 10, z0 + z).setType(ring ? Material.SEA_LANTERN : Material.DARK_PRISMARINE, false);
            }
        }
        for (int i = 0; i < s; i += 6) {
            for (int[] e : new int[][] {{i, 0}, {i, s - 1}, {0, i}, {s - 1, i}}) {
                fill(w, x0 + e[0], y, z0 + e[1], x0 + e[0], y + 9, z0 + e[1], Material.QUARTZ_PILLAR);
            }
        }
        for (int i = 1; i < s - 1; i++) {
            if (i % 6 == 0) {
                continue;
            }
            for (int[] e : new int[][] {{i, 0}, {i, s - 1}, {0, i}, {s - 1, i}}) {
                fill(w, x0 + e[0], y, z0 + e[1], x0 + e[0], y + 1, z0 + e[1], Material.DEEPSLATE_BRICKS);
                fill(w, x0 + e[0], y + 2, z0 + e[1], x0 + e[0], y + 7, z0 + e[1], Material.LIGHT_BLUE_STAINED_GLASS);
                fill(w, x0 + e[0], y + 8, z0 + e[1], x0 + e[0], y + 9, z0 + e[1], Material.DEEPSLATE_BRICKS);
            }
        }
        BlockData[] seat = {
            Bukkit.createBlockData("minecraft:quartz_stairs[facing=south]"),
            Bukkit.createBlockData("minecraft:quartz_stairs[facing=north]"),
            Bukkit.createBlockData("minecraft:quartz_stairs[facing=east]"),
            Bukkit.createBlockData("minecraft:quartz_stairs[facing=west]")};
        for (int i = -4; i <= 4; i += 2) {
            w.getBlockAt(x0 + c + i, y, z0 + 2).setBlockData(seat[0], false);
            w.getBlockAt(x0 + c + i, y, z0 + s - 3).setBlockData(seat[1], false);
            w.getBlockAt(x0 + 2, y, z0 + c + i).setBlockData(seat[2], false);
            w.getBlockAt(x0 + s - 3, y, z0 + c + i).setBlockData(seat[3], false);
        }
        for (int[] cn : new int[][] {{2, 2}, {s - 3, 2}, {2, s - 3}, {s - 3, s - 3}}) {
            fill(w, x0 + cn[0] - 1, y, z0 + cn[1] - 1, x0 + cn[0] + 1, y, z0 + cn[1] + 1, Material.MOSS_BLOCK);
            w.getBlockAt(x0 + cn[0], y + 1, z0 + cn[1]).setType(Material.FLOWERING_AZALEA, false);
            w.getBlockAt(x0 + cn[0] - 1, y + 1, z0 + cn[1]).setType(Material.POTTED_OXEYE_DAISY, false);
            w.getBlockAt(x0 + cn[0] + 1, y + 1, z0 + cn[1]).setType(Material.POTTED_CORNFLOWER, false);
        }
        fill(w, x0 + c - 1, y, z0 + 5, x0 + c + 1, y, z0 + 5, Material.BOOKSHELF);
        fill(w, x0 + c - 1, y + 1, z0 + 5, x0 + c + 1, y + 1, z0 + 5, Material.BOOKSHELF);
        fill(w, x0 + c - 1, y, z0 + s - 6, x0 + c + 1, y, z0 + s - 6, Material.BOOKSHELF);
        fill(w, x0 + c - 1, y + 1, z0 + s - 6, x0 + c + 1, y + 1, z0 + s - 6, Material.BOOKSHELF);
        fill(w, x0 + c - 4, y, z0 + c - 4, x0 + c + 4, y, z0 + c - 4, Material.LIGHT_BLUE_CARPET);
        fill(w, x0 + c - 4, y, z0 + c + 4, x0 + c + 4, y, z0 + c + 4, Material.LIGHT_BLUE_CARPET);
        for (int dx = -8; dx <= 8; dx += 8) {
            for (int dz = -8; dz <= 8; dz += 8) {
                if (dx == 0 && dz == 0) {
                    continue;
                }
                fill(w, x0 + c + dx, y + 7, z0 + c + dz, x0 + c + dx, y + 9, z0 + c + dz, Material.IRON_CHAIN);
                w.getBlockAt(x0 + c + dx, y + 6, z0 + c + dz).setBlockData(Bukkit.createBlockData("minecraft:lantern[hanging=true]"), false);
            }
        }
    }

    // ---------- joining / leaving ----------

    private final Map<UUID, UUID> invites = new HashMap<>();
    private final Map<UUID, Long> inviteTimes = new HashMap<>();

    void command(Player p, String[] args) {
        String sub = args.length > 0 ? args[0].toLowerCase() : "join";
        if (sub.equals("leave")) {
            leave(p, true);
        } else if (sub.equals("invite")) {
            if (args.length < 2) {
                p.sendMessage(ChatColor.YELLOW + "Usage: " + ChatColor.WHITE + "/prophunt invite <user>");
                return;
            }
            Player t = Bukkit.getPlayerExact(args[1]);
            if (t == null || t.equals(p)) {
                p.sendMessage(ChatColor.RED + "That player is not online.");
                return;
            }
            if (players.contains(t.getUniqueId())) {
                p.sendMessage(ChatColor.RED + t.getName() + " is already in Prop Hunt.");
                return;
            }
            invites.put(t.getUniqueId(), p.getUniqueId());
            inviteTimes.put(t.getUniqueId(), System.currentTimeMillis());
            p.sendMessage(ChatColor.GREEN + "Invited " + t.getName() + " to Prop Hunt.");
            t.sendMessage(net.kyori.adventure.text.Component.text(p.getName() + " invited you to Prop Hunt. ",
                    net.kyori.adventure.text.format.NamedTextColor.GOLD)
                    .append(net.kyori.adventure.text.Component.text("[Click to join]",
                            net.kyori.adventure.text.format.NamedTextColor.GREEN)
                            .clickEvent(net.kyori.adventure.text.event.ClickEvent.runCommand("/prophunt accept"))));
            t.sendMessage(ChatColor.GRAY + "Or type /prophunt accept (expires in 2 minutes).");
            if (!players.contains(p.getUniqueId())) {
                join(p);
            }
        } else if (sub.equals("accept")) {
            Long at = inviteTimes.get(p.getUniqueId());
            if (at == null || System.currentTimeMillis() - at > 120000L) {
                p.sendMessage(ChatColor.RED + "You have no pending Prop Hunt invite.");
                return;
            }
            invites.remove(p.getUniqueId());
            inviteTimes.remove(p.getUniqueId());
            join(p);
        } else if (sub.equals("spectate") || sub.equals("spec")) {
            spectate(p);
        } else if (sub.equals("join")) {
            join(p);
        } else {
            p.sendMessage(ChatColor.YELLOW + "Usage: " + ChatColor.WHITE + "/prophunt <join|leave|spectate|invite <user>|accept>");
        }
    }

    void spectate(Player p) {
        UUID id = p.getUniqueId();
        if (!players.contains(id)) {
            join(p);
            if (!players.contains(id)) {
                return;
            }
        }
        if (current == null || (phase != Phase.HIDING && phase != Phase.HUNTING)) {
            p.sendMessage(ChatColor.RED + "There is no match to spectate right now.");
            return;
        }
        if (matchPlayers.contains(id) && (hiders.contains(id) || hunters.contains(id))) {
            p.sendMessage(ChatColor.RED + "You are in this match - you can't spectate.");
            return;
        }
        spectators.add(id);
        p.getInventory().clear();
        p.teleport(current.spawns.get(random.nextInt(current.spawns.size())).clone().add(0, 4, 0));
        p.setGameMode(GameMode.SPECTATOR);
        p.sendMessage(ChatColor.AQUA + "Spectating " + current.name + ". Use the hotbar scroll / teleport menu to follow players. "
                + ChatColor.GRAY + "/prophunt leave to exit.");
    }

    void join(Player p) {
        if (!ready || waiting == null) {
            p.sendMessage(ChatColor.RED + "Prop Hunt is still loading. Try again in a moment.");
            return;
        }
        if (players.contains(p.getUniqueId())) {
            return;
        }
        if (!plugin.teleportToGame(p, "prophunt", waiting, GameMode.ADVENTURE, true)) {
            return;
        }
        players.add(p.getUniqueId());
        resetPlayer(p);
        bar.addPlayer(p);
        p.sendTitle(ChatColor.GOLD + "PROP HUNT", ChatColor.GRAY + "Hide as a block - or hunt them down", 5, 50, 10);
        if (phase == Phase.HIDING || phase == Phase.HUNTING || phase == Phase.ENDING) {
            p.sendMessage(ChatColor.YELLOW + "A match is already in progress. You'll join the next one - hang tight!");
            p.sendMessage(net.kyori.adventure.text.Component.text("Want to watch? ", net.kyori.adventure.text.format.NamedTextColor.GRAY)
                    .append(net.kyori.adventure.text.Component.text("[Click to spectate]", net.kyori.adventure.text.format.NamedTextColor.AQUA)
                            .clickEvent(net.kyori.adventure.text.event.ClickEvent.runCommand("/prophunt spectate"))));
        } else {
            p.sendMessage(ChatColor.GREEN + "Joined Prop Hunt. The match starts automatically with 3+ players. "
                    + ChatColor.GRAY + "Invite a friend: /prophunt invite <user>  |  Leave: /prophunt leave");
            if (phase == Phase.VOTING) {
                giveVoteItem(p);
                openVote(p);
            }
        }
        refreshVotes();
    }

    private void resetPlayer(Player p) {
        p.getInventory().clear();
        p.getActivePotionEffects().forEach(e -> p.removePotionEffect(e.getType()));
        p.setHealth(20.0);
        p.setFoodLevel(20);
        p.setAllowFlight(false);
        p.setGameMode(GameMode.ADVENTURE);
    }

    void leave(Player p, boolean toLobby) {
        if (!players.contains(p.getUniqueId())) {
            return;
        }
        cleanup(p);
        if (toLobby) {
            plugin.sendToLobby(p);
        }
    }

    private void cleanup(Player p) {
        UUID id = p.getUniqueId();
        players.remove(id);
        votes.remove(id);
        locked.remove(id);
        spectators.remove(id);
        setCamera(p, false);
        choice.remove(id);
        BlockDisplay d = displays.remove(id);
        if (d != null) {
            d.remove();
        }
        restoreTeam(p);
        p.removePotionEffect(PotionEffectType.INVISIBILITY);
        if (inWorld(p)) {
            p.getInventory().clear();
        }
        bar.removePlayer(p);
        boolean wasHider = hiders.remove(id);
        boolean wasHunter = hunters.remove(id);
        matchPlayers.remove(id);
        if ((wasHider || wasHunter) && (phase == Phase.HIDING || phase == Phase.HUNTING)) {
            p.sendMessage(ChatColor.GRAY + "You left the match.");
            checkEnd();
        }
        refreshVotes();
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onQuit(PlayerQuitEvent e) {
        if (players.contains(e.getPlayer().getUniqueId())) {
            cleanup(e.getPlayer());
        }
    }

    @EventHandler
    public void onWorldChange(PlayerChangedWorldEvent e) {
        if (e.getFrom().getName().equals(WORLD) && players.contains(e.getPlayer().getUniqueId())) {
            cleanup(e.getPlayer());
        }
    }

    @EventHandler
    public void onJoin(PlayerJoinEvent e) {
        Player p = e.getPlayer();
        setCamera(p, false);
        Bukkit.getScheduler().runTaskLater(plugin, () -> {
            if (p.isOnline() && inWorld(p) && !players.contains(p.getUniqueId())) {
                p.getInventory().clear();
                p.removePotionEffect(PotionEffectType.INVISIBILITY);
                plugin.sendToLobby(p);
            }
        }, 60L);
    }

    void shutdown() {
        for (BlockDisplay d : displays.values()) {
            d.remove();
        }
        displays.clear();
        for (Player p : Bukkit.getOnlinePlayers()) {
            if (players.contains(p.getUniqueId())) {
                p.getInventory().clear();
                p.removePotionEffect(PotionEffectType.INVISIBILITY);
                restoreTeam(p);
            }
            setCamera(p, false);
        }
        bar.removeAll();
    }

    // ---------- state machine ----------

    private List<Player> online(Set<UUID> ids) {
        List<Player> out = new ArrayList<>();
        for (UUID id : ids) {
            Player p = Bukkit.getPlayer(id);
            if (p != null && p.isOnline()) {
                out.add(p);
            }
        }
        return out;
    }

    private void broadcast(String msg) {
        for (Player p : online(players)) {
            p.sendMessage(msg);
        }
    }

    private void tick() {
        try {
            tickInner();
        } catch (Exception e) {
            plugin.getLogger().log(java.util.logging.Level.SEVERE, "Prop Hunt tick failed in " + phase, e);
            if (phase == Phase.HIDING || phase == Phase.HUNTING) {
                end(true);
            }
        }
    }

    private void tickInner() {
        if (!ready) {
            return;
        }
        switch (phase) {
            case IDLE -> {
                bar.setTitle(ChatColor.GOLD + "Prop Hunt " + ChatColor.GRAY + "- waiting for players (" + players.size() + "/3)");
                bar.setProgress(1.0);
                if (players.size() >= MIN_PLAYERS) {
                    startVoting();
                } else if (players.size() >= 1) {
                    for (Player p : online(players)) {
                        p.sendActionBar(net.kyori.adventure.text.Component.text(ChatColor.YELLOW
                                + "Waiting for players (" + players.size() + "/3) - invite friends: /prophunt invite <user>"));
                    }
                }
            }
            case VOTING -> {
                if (players.size() < MIN_PLAYERS) {
                    phase = Phase.IDLE;
                    votes.clear();
                    for (Player p : online(players)) {
                        p.closeInventory();
                    }
                    broadcast(ChatColor.RED + "Not enough players. Waiting for more...");
                    return;
                }
                seconds--;
                bar.setTitle(ChatColor.GOLD + "Pick a map - " + seconds + "s");
                bar.setProgress(Math.max(0.0, seconds / (double) VOTE_SECONDS));
                if (seconds <= 0) {
                    startHiding();
                }
            }
            case HIDING -> {
                seconds--;
                if (seconds <= 5 && seconds > 0) {
                    for (Player p : online(players)) {
                        p.playSound(p.getLocation(), Sound.BLOCK_NOTE_BLOCK_HAT, 1f, 1f);
                        p.sendActionBar(net.kyori.adventure.text.Component.text(ChatColor.YELLOW + "Hunt starts in " + seconds));
                    }
                }
                bar.setTitle(ChatColor.GREEN + "Hide! " + ChatColor.WHITE + seconds + "s " + ChatColor.GRAY + "(" + current.name + ")");
                bar.setProgress(Math.max(0.0, seconds / (double) HIDE_SECONDS));
                if (seconds <= 0) {
                    startHunting();
                }
            }
            case HUNTING -> {
                seconds--;
                elapsed++;
                bar.setTitle(ChatColor.RED + "Hunt " + ChatColor.WHITE + String.format("%d:%02d", seconds / 60, seconds % 60)
                        + ChatColor.GRAY + " - " + hiders.size() + " props left");
                bar.setProgress(Math.max(0.0, seconds / (double) HUNT_SECONDS));
                if (elapsed % WHISTLE_EVERY == 0 && seconds > 0) {
                    whistle();
                }
                if (seconds <= 0) {
                    end(true);
                }
            }
            case ENDING -> {
                seconds--;
                if (seconds <= 0) {
                    phase = Phase.IDLE;
                    matchPlayers.clear();
                    hiders.clear();
                    hunters.clear();
                }
            }
        }
    }

    private void startVoting() {
        phase = Phase.VOTING;
        seconds = VOTE_SECONDS;
        votes.clear();
        for (Player p : online(players)) {
            giveVoteItem(p);
            openVote(p);
            p.sendMessage(ChatColor.GOLD + "A match is starting! Pick a map within " + VOTE_SECONDS + " seconds.");
        }
    }

    private void giveVoteItem(Player p) {
        p.getInventory().setItem(4, named(Material.COMPASS, ChatColor.GOLD + "Vote for a map"));
    }

    private ItemStack named(Material m, String name, String... lore) {
        ItemStack item = new ItemStack(m);
        ItemMeta meta = item.getItemMeta();
        meta.setDisplayName(name);
        if (lore.length > 0) {
            meta.setLore(List.of(lore));
        }
        item.setItemMeta(meta);
        return item;
    }

    private void border(Inventory inv, Material m) {
        ItemStack pane = named(m, " ");
        for (int i = 0; i < inv.getSize(); i++) {
            inv.setItem(i, pane);
        }
    }

    private void openVote(Player p) {
        Inventory inv = Bukkit.createInventory(null, 27, VOTE_TITLE);
        fillVote(inv, p);
        p.openInventory(inv);
    }

    private void fillVote(Inventory inv, Player viewer) {
        border(inv, Material.BLACK_STAINED_GLASS_PANE);
        int total = players.size();
        Integer mine = votes.get(viewer.getUniqueId());
        String[] blurbs = {"Big station with tunnels", "Open farm with houses", "Crates and steel beams",
            "Stone keep, market and stalls", "Sandstone town with alleys", "Frozen village with ice"};
        for (int i = 0; i < maps.size(); i++) {
            int count = 0;
            for (int v : votes.values()) {
                if (v == i) {
                    count++;
                }
            }
            ItemStack counter = named(count > 0 ? Material.LIME_DYE : Material.GRAY_DYE,
                    ChatColor.YELLOW + "" + count + " out of " + total + " picked");
            counter.setAmount(Math.max(1, count));
            inv.setItem(MAP_SLOTS[i] - 9, counter);
            ItemStack item = named(maps.get(i).icon, ChatColor.GREEN + "" + ChatColor.BOLD + maps.get(i).name,
                    ChatColor.GRAY + blurbs[i], "", mine != null && mine == i
                            ? ChatColor.GREEN + "\u2714 Your vote" : ChatColor.YELLOW + "Click to vote");
            if (mine != null && mine == i) {
                ItemMeta m = item.getItemMeta();
                m.setEnchantmentGlintOverride(true);
                item.setItemMeta(m);
            }
            inv.setItem(MAP_SLOTS[i], item);
        }
        inv.setItem(22, named(Material.CLOCK, ChatColor.GOLD + "Voting ends in " + Math.max(0, seconds) + "s",
                ChatColor.GRAY + "Most votes wins, ties are random"));
    }

    private void refreshVotes() {
        for (Player p : online(players)) {
            if (VOTE_TITLE.equals(p.getOpenInventory().getTitle())) {
                fillVote(p.getOpenInventory().getTopInventory(), p);
            }
        }
    }

    private void startHiding() {
        int[] tally = new int[maps.size()];
        for (int v : votes.values()) {
            tally[v]++;
        }
        int best = 0;
        List<Integer> top = new ArrayList<>();
        for (int c : tally) {
            best = Math.max(best, c);
        }
        for (int i = 0; i < tally.length; i++) {
            if (tally[i] == best) {
                top.add(i);
            }
        }
        current = maps.get(top.get(random.nextInt(top.size())));
        matchPlayers.clear();
        matchPlayers.addAll(players);
        List<Player> list = online(matchPlayers);
        if (list.size() < MIN_PLAYERS) {
            phase = Phase.IDLE;
            votes.clear();
            for (Player p : list) {
                p.closeInventory();
                p.sendMessage(ChatColor.RED + "Not enough players - match cancelled.");
            }
            return;
        }
        Collections.shuffle(list, random);
        int hunterCount = list.size() >= 8 ? 3 : list.size() >= 5 ? 2 : 1;
        hunters.clear();
        hiders.clear();
        choice.clear();
        for (int i = 0; i < list.size(); i++) {
            (i < hunterCount ? hunters : hiders).add(list.get(i).getUniqueId());
        }
        phase = Phase.HIDING;
        seconds = HIDE_SECONDS;
        elapsed = 0;
        for (Player p : list) {
            p.closeInventory();
            p.getInventory().clear();
            if (hunters.contains(p.getUniqueId())) {
                p.sendTitle(ChatColor.RED + "HUNTER", ChatColor.GRAY + "Wait here - props are hiding", 5, 50, 10);
                p.sendMessage(ChatColor.RED + "You are a hunter on " + current.name + ". Hunting starts in " + HIDE_SECONDS + "s.");
            } else {
                Location s = current.spawns.get(random.nextInt(current.spawns.size()));
                p.teleport(s);
                p.setGameMode(GameMode.ADVENTURE);
                p.addPotionEffect(new PotionEffect(PotionEffectType.INVISIBILITY, PotionEffect.INFINITE_DURATION, 0, false, false));
                hideName(p);
                setCamera(p, true);
                p.getInventory().setItem(0, named(Material.CHEST, ChatColor.AQUA + "Change block"));
                p.getInventory().setItem(1, named(Material.IRON_BARS, ChatColor.YELLOW + "Lock in place",
                        ChatColor.GRAY + "Or press CTRL while walking"));
                p.sendTitle(ChatColor.GREEN + "HIDE!", ChatColor.GRAY + "Choose a block - " + HIDE_SECONDS + "s", 5, 50, 10);
                p.sendMessage(ChatColor.GREEN + "Map: " + current.name + ". Pick a block, then " + ChatColor.YELLOW
                        + "press CTRL to lock in place" + ChatColor.GREEN + " so you blend in.");
                p.sendMessage(ChatColor.AQUA + "Tip: press F5 once for a third-person view of your block.");
                openBlockMenu(p);
            }
        }
        bar.setColor(BarColor.GREEN);
    }

    private void openBlockMenu(Player p) {
        Inventory inv = Bukkit.createInventory(null, 27, BLOCK_TITLE);
        border(inv, Material.GREEN_STAINED_GLASS_PANE);
        List<Material> props = current.props;
        Material cur = choice.get(p.getUniqueId());
        for (int i = 0; i < Math.min(10, props.size()); i++) {
            Material m = props.get(i);
            ItemStack it = named(m, ChatColor.GREEN + pretty(m), ChatColor.GRAY + "Common on this map",
                    "", m == cur ? ChatColor.GREEN + "\u2714 Selected" : ChatColor.YELLOW + "Click to become this block");
            if (m == cur) {
                ItemMeta meta = it.getItemMeta();
                meta.setEnchantmentGlintOverride(true);
                it.setItemMeta(meta);
            }
            inv.setItem(BLOCK_SLOTS[i], it);
        }
        inv.setItem(22, named(Material.CLOCK, ChatColor.GOLD + "Hide time left: " + Math.max(0, seconds) + "s",
                ChatColor.GRAY + "Then press CTRL to lock in place"));
        p.openInventory(inv);
    }

    private String pretty(Material m) {
        String s = m.name().toLowerCase().replace('_', ' ');
        return Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    private void setBlock(Player p, Material m) {
        UUID id = p.getUniqueId();
        choice.put(id, m);
        BlockDisplay d = displays.get(id);
        if (d == null || !d.isValid()) {
            d = (BlockDisplay) p.getWorld().spawnEntity(propLocation(p), EntityType.BLOCK_DISPLAY);
            d.setTeleportDuration(2);
            displays.put(id, d);
        }
        d.setBlock(m.createBlockData());
        p.sendActionBar(net.kyori.adventure.text.Component.text(
                ChatColor.YELLOW + "You are a " + pretty(m) + " - press CTRL to lock in place"));
    }

    private Location propLocation(Player p) {
        Location l = p.getLocation();
        return new Location(l.getWorld(), l.getX() - 0.5, l.getY(), l.getZ() - 0.5);
    }

    private void toggleLock(Player p) {
        UUID id = p.getUniqueId();
        BlockDisplay d = displays.get(id);
        if (d == null || !hiders.contains(id)) {
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lockStamp.getOrDefault(id, 0L) < 400L) {
            return;
        }
        lockStamp.put(id, now);
        if (locked.remove(id)) {
            p.sendActionBar(net.kyori.adventure.text.Component.text(ChatColor.YELLOW + "Unlocked - you can move"));
            return;
        }
        Location l = p.getLocation();
        int bx = l.getBlockX(), bz = l.getBlockZ();
        int by = (int) Math.floor(l.getY() + 0.01);
        for (int i = 0; i < 4 && by > l.getWorld().getMinHeight()
                && !l.getWorld().getBlockAt(bx, by - 1, bz).getType().isSolid(); i++) {
            by--;
        }
        Location snap = new Location(l.getWorld(), bx + 0.5, by, bz + 0.5, l.getYaw(), l.getPitch());
        p.teleport(snap);
        d.teleport(new Location(l.getWorld(), bx, by, bz));
        locked.add(id);
        p.sendActionBar(net.kyori.adventure.text.Component.text(
                ChatColor.GREEN + "Locked in place - press SHIFT or CTRL to move again"));
    }

    private void setCamera(Player p, boolean far) {
        org.bukkit.attribute.AttributeInstance a = p.getAttribute(org.bukkit.attribute.Attribute.CAMERA_DISTANCE);
        if (a != null) {
            a.setBaseValue(far ? 9.0 : a.getDefaultValue());
        }
    }

    private final Map<UUID, Location> lastPos = new HashMap<>();
    private final Map<UUID, Integer> stillTicks = new HashMap<>();

    private void syncProps() {
        for (Map.Entry<UUID, BlockDisplay> e : displays.entrySet()) {
            Player p = Bukkit.getPlayer(e.getKey());
            BlockDisplay d = e.getValue();
            if (p == null || !d.isValid() || locked.contains(e.getKey())) {
                continue;
            }
            Location now = p.getLocation();
            Location prev = lastPos.get(e.getKey());
            boolean still = prev != null && prev.getWorld() == now.getWorld() && prev.distanceSquared(now) < 0.0004;
            lastPos.put(e.getKey(), now);
            int t = still ? stillTicks.merge(e.getKey(), 1, Integer::sum) : 0;
            if (!still) {
                stillTicks.remove(e.getKey());
            }
            if (t >= 20) {
                d.teleport(new Location(now.getWorld(), Math.floor(now.getX()), Math.round(now.getY()), Math.floor(now.getZ())));
            } else {
                d.teleport(propLocation(p));
            }
        }
    }

    private void startHunting() {
        phase = Phase.HUNTING;
        seconds = HUNT_SECONDS;
        elapsed = 0;
        for (Player p : online(hiders)) {
            p.closeInventory();
            if (!choice.containsKey(p.getUniqueId())) {
                setBlock(p, current.props.get(random.nextInt(Math.min(10, current.props.size()))));
            }
            p.getInventory().setItem(0, null);
        }
        for (Player p : online(hunters)) {
            p.teleport(current.spawns.get(random.nextInt(current.spawns.size())));
            ItemStack sword = named(Material.IRON_SWORD, ChatColor.RED + "Hunter blade");
            ItemMeta m = sword.getItemMeta();
            m.setUnbreakable(true);
            sword.setItemMeta(m);
            p.getInventory().setItem(0, sword);
            p.sendTitle(ChatColor.RED + "HUNT!", ChatColor.GRAY + "Find the props - 15 minutes", 5, 40, 10);
        }
        broadcast(ChatColor.GOLD + "The hunt begins! Props whistle every minute.");
        bar.setColor(BarColor.RED);
    }

    private void whistle() {
        float[] pitches = {1.2f, 1.6f, 1.0f};
        for (Player h : online(hiders)) {
            Location src = h.getLocation().add(0, 1, 0);
            src.getWorld().spawnParticle(Particle.NOTE, src, 6, 0.4, 0.4, 0.4, 1.0);
            for (Player listener : online(players)) {
                if (listener.getWorld() != src.getWorld()) {
                    continue;
                }
                Location at = listener.getLocation();
                double dist = at.distance(src);
                float volume = (float) Math.max(0.04, Math.min(1.0, 1.15 - dist / 120.0));
                // played a few blocks away in the source's direction so far-away props still sound directional
                org.bukkit.util.Vector dir = src.toVector().subtract(at.toVector());
                if (dir.lengthSquared() > 0.01) {
                    dir.normalize().multiply(Math.min(dist, 4.0));
                }
                Location play = at.clone().add(dir);
                for (int i = 0; i < pitches.length; i++) {
                    final float pitch = pitches[i];
                    Bukkit.getScheduler().runTaskLater(plugin, () -> {
                        if (listener.isOnline()) {
                            listener.playSound(play, Sound.BLOCK_NOTE_BLOCK_FLUTE, volume, pitch);
                        }
                    }, i * 6L);
                }
            }
        }
        broadcast(ChatColor.YELLOW + "\u266a The props whistle! \u266a");
    }

    private void checkEnd() {
        if (phase != Phase.HIDING && phase != Phase.HUNTING) {
            return;
        }
        if (hiders.isEmpty()) {
            end(false);
        } else if (hunters.isEmpty()) {
            end(true);
        }
    }

    private void end(boolean hidersWin) {
        phase = Phase.ENDING;
        seconds = 10;
        bar.setTitle(ChatColor.GOLD + "Match over");
        bar.setProgress(1.0);
        broadcast(hidersWin ? ChatColor.GREEN + "The props survived! Props win!" : ChatColor.RED + "All props were found! Hunters win!");
        for (BlockDisplay d : displays.values()) {
            d.remove();
        }
        displays.clear();
        locked.clear();
        choice.clear();
        for (Player p : online(players)) {
            p.closeInventory();
            restoreTeam(p);
            setCamera(p, false);
            spectators.remove(p.getUniqueId());
            resetPlayer(p);
            p.teleport(waiting);
            p.sendTitle(hidersWin ? ChatColor.GREEN + "PROPS WIN" : ChatColor.RED + "HUNTERS WIN", "", 5, 50, 10);
        }
        bar.setColor(BarColor.YELLOW);
    }

    private void eliminate(Player victim, Player by) {
        UUID id = victim.getUniqueId();
        hiders.remove(id);
        locked.remove(id);
        BlockDisplay d = displays.remove(id);
        if (d != null) {
            d.remove();
        }
        victim.removePotionEffect(PotionEffectType.INVISIBILITY);
        setCamera(victim, false);
        restoreTeam(victim);
        victim.getInventory().clear();
        victim.setHealth(20.0);
        victim.setGameMode(GameMode.SPECTATOR);
        spectators.add(id);
        victim.sendTitle(ChatColor.RED + "FOUND!", ChatColor.GRAY + "You are now spectating", 5, 40, 10);
        broadcast(ChatColor.RED + victim.getName() + ChatColor.GRAY + " was found by " + ChatColor.RED + by.getName()
                + ChatColor.GRAY + ". " + hiders.size() + " props left.");
        checkEnd();
    }

    private void hideName(Player p) {
        Scoreboard sb = Bukkit.getScoreboardManager().getMainScoreboard();
        Team prev = sb.getEntryTeam(p.getName());
        if (prev != null) {
            oldTeams.put(p.getUniqueId(), prev);
        }
        Team t = sb.getTeam("ph_hidden");
        if (t == null) {
            t = sb.registerNewTeam("ph_hidden");
            t.setOption(Team.Option.NAME_TAG_VISIBILITY, Team.OptionStatus.NEVER);
        }
        t.addEntry(p.getName());
    }

    private void restoreTeam(Player p) {
        Scoreboard sb = Bukkit.getScoreboardManager().getMainScoreboard();
        Team t = sb.getTeam("ph_hidden");
        if (t != null) {
            t.removeEntry(p.getName());
        }
        Team prev = oldTeams.remove(p.getUniqueId());
        if (prev != null) {
            prev.addEntry(p.getName());
        }
    }

    // ---------- events ----------

    @EventHandler
    public void onSprint(PlayerToggleSprintEvent e) {
        if (phase != Phase.HIDING && phase != Phase.HUNTING) {
            return;
        }
        if (e.isSprinting() || locked.contains(e.getPlayer().getUniqueId())) {
            toggleLock(e.getPlayer());
        }
    }

    @EventHandler
    public void onSneak(org.bukkit.event.player.PlayerToggleSneakEvent e) {
        if (e.isSneaking() && locked.contains(e.getPlayer().getUniqueId())) {
            toggleLock(e.getPlayer());
        }
    }

    @EventHandler
    public void onMove(PlayerMoveEvent e) {
        Player p = e.getPlayer();
        if (locked.contains(p.getUniqueId()) && e.getTo() != null
                && (e.getFrom().getX() != e.getTo().getX() || e.getFrom().getY() != e.getTo().getY()
                        || e.getFrom().getZ() != e.getTo().getZ())) {
            Location t = e.getFrom().clone();
            t.setYaw(e.getTo().getYaw());
            t.setPitch(e.getTo().getPitch());
            e.setTo(t);
        } else if (inWorld(p) && e.getTo() != null && e.getTo().getY() < 0 && waiting != null) {
            p.teleport(waiting);
        }
    }

    @EventHandler
    public void onInteract(PlayerInteractEvent e) {
        Player p = e.getPlayer();
        if (!inWorld(p)) {
            return;
        }
        e.setCancelled(true);
        if (e.getAction() == Action.PHYSICAL || e.getItem() == null) {
            return;
        }
        Material m = e.getItem().getType();
        if (m == Material.COMPASS && phase == Phase.VOTING) {
            openVote(p);
        } else if (m == Material.CHEST && phase == Phase.HIDING && hiders.contains(p.getUniqueId())) {
            openBlockMenu(p);
        } else if (m == Material.IRON_BARS) {
            toggleLock(p);
        }
    }

    @EventHandler
    public void onClick(InventoryClickEvent e) {
        if (!(e.getWhoClicked() instanceof Player p) || !inWorld(p)) {
            return;
        }
        e.setCancelled(true);
        String title = e.getView().getTitle();
        ItemStack it = e.getCurrentItem();
        if (it == null || e.getClickedInventory() != e.getView().getTopInventory()) {
            return;
        }
        if (VOTE_TITLE.equals(title) && phase == Phase.VOTING) {
            for (int i = 0; i < maps.size(); i++) {
                if (e.getSlot() == MAP_SLOTS[i]) {
                    votes.put(p.getUniqueId(), i);
                    p.sendMessage(ChatColor.GREEN + "You voted for " + maps.get(i).name + ".");
                    refreshVotes();
                }
            }
        } else if (BLOCK_TITLE.equals(title) && phase == Phase.HIDING && hiders.contains(p.getUniqueId())
                && it.getType() != Material.AIR) {
            setBlock(p, it.getType());
            p.closeInventory();
        }
    }

    @EventHandler
    public void onDrag(InventoryDragEvent e) {
        if (e.getWhoClicked() instanceof Player p && inWorld(p)) {
            e.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGH)
    public void onDamage(EntityDamageEvent e) {
        if (!(e.getEntity() instanceof Player victim) || !inWorld(victim)) {
            return;
        }
        e.setCancelled(true);
        if (e instanceof EntityDamageByEntityEvent ev && ev.getDamager() instanceof Player hunter
                && phase == Phase.HUNTING && hunters.contains(hunter.getUniqueId())
                && hiders.contains(victim.getUniqueId())) {
            double hp = victim.getHealth() - 4.0;
            victim.getWorld().playSound(victim.getLocation(), Sound.ENTITY_PLAYER_HURT, 1f, 1f);
            if (hp <= 0) {
                eliminate(victim, hunter);
            } else {
                victim.setHealth(hp);
            }
        }
    }

    @EventHandler
    public void onFood(FoodLevelChangeEvent e) {
        if (e.getEntity() instanceof Player p && inWorld(p)) {
            e.setCancelled(true);
        }
    }

    @EventHandler
    public void onBreak(BlockBreakEvent e) {
        if (inWorld(e.getPlayer())) {
            e.setCancelled(true);
        }
    }

    @EventHandler
    public void onPlace(BlockPlaceEvent e) {
        if (inWorld(e.getPlayer())) {
            e.setCancelled(true);
        }
    }

    @EventHandler
    public void onDrop(PlayerDropItemEvent e) {
        if (inWorld(e.getPlayer())) {
            e.setCancelled(true);
        }
    }

    @EventHandler
    public void onSwap(PlayerSwapHandItemsEvent e) {
        if (inWorld(e.getPlayer())) {
            e.setCancelled(true);
        }
    }
}
