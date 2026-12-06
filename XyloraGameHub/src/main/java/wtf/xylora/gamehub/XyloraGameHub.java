package wtf.xylora.gamehub;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import net.minecraft.server.v1_12_R1.BlockPosition;
import net.minecraft.server.v1_12_R1.PacketPlayOutBlockBreakAnimation;
import org.bukkit.Bukkit;
import org.bukkit.Color;
import org.bukkit.ChatColor;
import org.bukkit.Chunk;
import org.bukkit.GameMode;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.Particle;
import org.bukkit.World;
import org.bukkit.WorldCreator;
import org.bukkit.boss.BarColor;
import org.bukkit.boss.BarStyle;
import org.bukkit.boss.BossBar;
import org.bukkit.block.Block;
import org.bukkit.craftbukkit.v1_12_R1.entity.CraftPlayer;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Entity;
import org.bukkit.entity.EntityType;
import org.bukkit.entity.Player;
import org.bukkit.entity.Villager;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.event.block.Action;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPhysicsEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.entity.EntityChangeBlockEvent;
import org.bukkit.event.entity.EntityDamageEvent;
import org.bukkit.event.entity.EntitySpawnEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.event.player.PlayerChangedWorldEvent;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.player.PlayerDropItemEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerRespawnEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.inventory.meta.LeatherArmorMeta;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.configuration.file.YamlConfiguration;

public final class XyloraGameHub extends JavaPlugin implements Listener {
    private static final String LOBBY_NAME = "xylora_lobby";
    private static final String ONEBLOCK_NAME = "xylora_oneblock";
    private static final String HUB_VERSION_KEY = "hub-version";
    private static final String ONEBLOCK_LAYOUT_KEY = "layout-version";
    private static final String ONEBLOCK_PROGRESSION_KEY = "progression-version";
    private static final String ONEBLOCK_VOID_FALL_KEY = "void-fall-version";
    private static final String ONEBLOCK_STABLE_BLOCKS_KEY = "stable-blocks-version";
    private static final String ISLAND_MEMBERS_KEY = "members";
    private static final String SURVIVAL_NPC_NAME = "§2§lSURVIVAL";
    private static final String ONEBLOCK_NPC_NAME = "§2§lONEBLOCK";
    private static final String NAVIGATOR_TITLE = ChatColor.DARK_AQUA + "Xylora Navigator";
    private static final String NAVIGATOR_NAME = ChatColor.AQUA + "" + ChatColor.BOLD + "Xylora Navigator";
    private static final String DESTINATION_HUB = ChatColor.DARK_GREEN + "Spawn Hub";
    private static final String DESTINATION_SURVIVAL = ChatColor.GREEN + "Survival";
    private static final String DESTINATION_ONEBLOCK = ChatColor.YELLOW + "OneBlock";
    private static final String JOIN_TITLE = ChatColor.DARK_GREEN + "" + ChatColor.BOLD + "XYLORACRAFT";
    private static final String JOIN_SUBTITLE = ChatColor.GREEN + "OAK FOREST";
    private static final int[] ONEBLOCK_LEVEL_STARTS = {0, 25, 50, 100, 150, 225, 300, 400, 500, 650};
    private static final String[] ONEBLOCK_LEVEL_NAMES = {
        "Starter Meadow", "Forest", "Stone Age", "Coal Mines", "Ironworks",
        "Ore Veins", "Diamond Cavern", "Nether", "Obsidian Depths", "The End"
    };
    private static final Material[][] ONEBLOCK_LEVEL_BLOCKS = {
        {Material.DIRT, Material.GRASS, Material.LOG, Material.LEAVES},
        {Material.LOG, Material.LEAVES, Material.DIRT, Material.GRASS},
        {Material.STONE, Material.COBBLESTONE, Material.GRAVEL, Material.SANDSTONE, Material.CLAY},
        {Material.STONE, Material.COAL_ORE, Material.COBBLESTONE},
        {Material.IRON_ORE, Material.COAL_ORE, Material.STONE, Material.CLAY},
        {Material.REDSTONE_ORE, Material.LAPIS_ORE, Material.GOLD_ORE, Material.IRON_ORE},
        {Material.DIAMOND_ORE, Material.EMERALD_ORE, Material.GOLD_ORE, Material.OBSIDIAN},
        {Material.NETHERRACK, Material.SOUL_SAND, Material.QUARTZ_ORE, Material.GLOWSTONE},
        {Material.OBSIDIAN, Material.QUARTZ_ORE, Material.NETHERRACK, Material.GLOWSTONE},
        {Material.ENDER_STONE, Material.OBSIDIAN, Material.QUARTZ_ORE, Material.DIAMOND_ORE}
    };
    private static final int HUB_Y = 80;
    private static final int ISLAND_Y = 64;
    private static final int SAFETY_FLOOR_Y = 58;
    private static final int ISLAND_SPACING = 256;
    private static final int ISLANDS_PER_ROW = 100;
    private static final int RTP_MAX_ATTEMPTS = 64;
    private static final int RTP_RADIUS = 1000;
    private static final long TELEPORT_REQUEST_TIMEOUT_MILLIS = 120_000L;
    private static final long ISLAND_RESET_CONFIRMATION_TIMEOUT_MILLIS = 60_000L;
    private final Map<UUID, TeleportRequest> teleportRequests = new HashMap<>();
    private final Map<UUID, Long> lastTeleportRequest = new HashMap<>();
    private final Map<Integer, UUID> islandOwners = new HashMap<>();
    private final Map<UUID, IslandJoinRequest> islandJoinRequests = new HashMap<>();
    private final Map<UUID, IslandJoinRequest> islandInvites = new HashMap<>();
    private final Map<UUID, IslandResetConfirmation> islandResetConfirmations = new HashMap<>();
    private final Map<UUID, BossBar> oneBlockProgressBars = new HashMap<>();
    private final Set<UUID> oneBlockVoidDeaths = new HashSet<>();
    private final Set<Location> regeneratingBlocks = new HashSet<>();
    private final List<Villager> selectorNpcs = new ArrayList<>();
    private YamlConfiguration playerData;
    private java.io.File playerDataFile;
    private boolean dataDirty;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        playerDataFile = new java.io.File(getDataFolder(), "players.yml");
        playerData = YamlConfiguration.loadConfiguration(playerDataFile);
        loadIslandIndex();

        World lobby = createVoidWorld(LOBBY_NAME);
        World oneBlock = createVoidWorld(ONEBLOCK_NAME);
        if (lobby == null || oneBlock == null) {
            throw new IllegalStateException("Could not create the Xylora lobby or OneBlock world.");
        }
        prepareLobby(lobby);
        migrateOneBlockProgression();
        migrateOneBlockVoidFloor();
        migrateExistingOneBlockIslands(oneBlock);
        migrateOneBlockCoreBlocks();
        getServer().getPluginManager().registerEvents(this, this);
        getServer().getScheduler().runTaskTimer(this, this::savePlayerData, 600L, 600L);
        getServer().getScheduler().runTaskTimer(this, this::animateLobbySelectors, 2L, 2L);
        getServer().getScheduler().runTaskTimer(this, this::updateOneBlockProgressBars, 20L, 20L);
        getServer().getScheduler().runTaskTimer(this, this::showLobbyEffects, 40L, 40L);
    }

    @Override
    public void onDisable() {
        for (BossBar progressBar : oneBlockProgressBars.values()) {
            progressBar.removeAll();
        }
        oneBlockProgressBars.clear();
        savePlayerData();
    }

    private void loadIslandIndex() {
        org.bukkit.configuration.ConfigurationSection players = playerData.getConfigurationSection("players");
        if (players == null) {
            return;
        }
        for (String id : players.getKeys(false)) {
            String islandPath = "players." + id + ".island";
            if (!playerData.contains(islandPath)) {
                continue;
            }
            try {
                islandOwners.put(playerData.getInt(islandPath), UUID.fromString(id));
            } catch (IllegalArgumentException exception) {
                getLogger().warning("Skipping invalid OneBlock player ID in players.yml: " + id);
            }
        }
    }

    private World createVoidWorld(String name) {
        World existing = Bukkit.getWorld(name);
        if (existing != null) {
            return existing;
        }

        return new WorldCreator(name)
                .environment(World.Environment.NORMAL)
                .generator(new VoidGenerator())
                .createWorld();
    }

    private void prepareLobby(World lobby) {
        lobby.setGameRuleValue("doMobSpawning", "false");
        lobby.setGameRuleValue("doDaylightCycle", "false");
        lobby.setGameRuleValue("doWeatherCycle", "false");
        lobby.setTime(6000L);
        lobby.setStorm(false);
        lobby.setThundering(false);
        lobby.setDifficulty(org.bukkit.Difficulty.PEACEFUL);
        lobby.setSpawnLocation(0, HUB_Y + 1, 5);

        Chunk centerChunk = lobby.getChunkAt(0, 0);
        centerChunk.load(true);
        for (int chunkX = -1; chunkX <= 0; chunkX++) {
            for (int chunkZ = -1; chunkZ <= 0; chunkZ++) {
                lobby.getChunkAt(chunkX, chunkZ).load(true);
            }
        }
        removeExistingSelectorNpcs(lobby);
        if (getConfig().getInt(HUB_VERSION_KEY, 0) < 16) {
            clearSpawnStructures(lobby);
            clearLegacyHubDecorations(lobby);
            clearSkyline(lobby);
            buildHubIsland(lobby);
            buildForestCanopy(lobby);
            buildForestDetails(lobby);
            getConfig().set(HUB_VERSION_KEY, 16);
            getConfig().set("hub-generated", true);
            saveConfig();
        }

        ensureSelectorNpc(lobby, -10.0, -8.0, SURVIVAL_NPC_NAME, Villager.Profession.BLACKSMITH,
                Color.fromRGB(38, 92, 48), Material.WOOD_HOE);
        ensureSelectorNpc(lobby, 10.0, -8.0, ONEBLOCK_NPC_NAME, Villager.Profession.PRIEST,
                Color.fromRGB(72, 110, 53), Material.WOOD_PICKAXE);
    }

    private void removeExistingSelectorNpcs(World world) {
        selectorNpcs.clear();
        for (Entity entity : world.getEntities()) {
            if (!(entity instanceof Villager)) {
                continue;
            }
            String name = entity.getCustomName();
            if (name != null && (name.contains("SURVIVAL") || name.contains("ONEBLOCK"))) {
                entity.remove();
            }
        }
    }

    private void buildHubIsland(World world) {
        for (int x = -86; x <= 86; x++) {
            for (int z = -86; z <= 86; z++) {
                double edge = islandEdge(x, z, 76.0);
                double distance = Math.sqrt((x * x) + (z * z));
                if (distance > edge) {
                    continue;
                }

                setBlock(world, x, HUB_Y, z, Material.GRASS);
                for (int depth = 1; depth <= 3; depth++) {
                    setBlock(world, x, HUB_Y - depth, z, Material.DIRT);
                }
                int stoneDepth = 5 + (int) Math.min(7, Math.max(0, edge - distance) / 10);
                for (int depth = 4; depth <= stoneDepth; depth++) {
                    Material underside = depth == stoneDepth && distance > edge - 12
                            ? Material.COBBLESTONE : Material.STONE;
                    setBlock(world, x, HUB_Y - depth, z, underside);
                }
            }
        }

        buildFloatingIslandEdgeDetails(world);
        buildCentralPlaza(world);
        buildMainPaths(world);
        buildNaturalPond(world, 17, HUB_Y, 36);
        buildForestFloorCluster(world, -39, HUB_Y, 31, 0);
        buildForestFloorCluster(world, 39, HUB_Y, 31, 1);
        buildForestFloorCluster(world, -42, HUB_Y, -24, 2);
        buildForestFloorCluster(world, 42, HUB_Y, -24, 3);
        buildSelectorShowcase(world, -10, -8, (byte) 5);
        buildSelectorShowcase(world, 10, -8, (byte) 5);
        buildOakGrove(world);
        buildCentralForestPavilion(world);
        buildCentralGiantTrees(world);
        buildForestFloorCluster(world, -18, HUB_Y, 8, 4);
        buildForestFloorCluster(world, 18, HUB_Y, 8, 5);
    }

    private void buildFloatingIslandEdgeDetails(World world) {
        Random details = new Random(0x58494c4f524152L);
        for (int root = 0; root < 36; root++) {
            double angle = (Math.PI * 2.0 * root / 36.0) + details.nextDouble() * 0.12;
            double radius = 59.0 + details.nextDouble() * 13.0;
            int x = (int) Math.round(Math.cos(angle) * radius);
            int z = (int) Math.round(Math.sin(angle) * radius);
            double distance = Math.sqrt((x * x) + (z * z));
            int stoneDepth = 5 + (int) Math.min(7,
                    Math.max(0, islandEdge(x, z, 76.0) - distance) / 10);
            int rootLength = 3 + details.nextInt(6);

            for (int step = 1; step <= rootLength; step++) {
                int offset = step / 4;
                int rootX = x - (int) Math.round(Math.cos(angle) * offset);
                int rootZ = z - (int) Math.round(Math.sin(angle) * offset);
                Material rock = step % 4 == 0 ? Material.MOSSY_COBBLESTONE
                        : step % 3 == 0 ? Material.COBBLESTONE : Material.STONE;
                setBlock(world, rootX, HUB_Y - stoneDepth - step, rootZ, rock);
            }
        }
    }

    private void buildOakGrove(World world) {
        Random placement = new Random(0x58494c4f52414cL);
        List<int[]> trees = new ArrayList<>();
        for (int attempt = 0; attempt < 360 && trees.size() < 58; attempt++) {
            double angle = placement.nextDouble() * Math.PI * 2.0;
            double radius = 19.0 + placement.nextDouble() * 42.0;
            int x = (int) Math.round(Math.cos(angle) * radius);
            int z = (int) Math.round(Math.sin(angle) * radius);
            if (Math.sqrt(x * x + z * z) < 18.0
                    || Math.abs(x) < 7 || Math.abs(z) < 7
                    || (Math.abs(Math.abs(x) - Math.abs(z)) < 4 && Math.abs(x) < 50)
                    || (Math.abs(x) < 13 && z > -19 && z < 4)
                    || Math.abs(x - 17) < 13 && Math.abs(z - 36) < 13
                    || Math.abs(x + 48) < 12 && Math.abs(z + 46) < 12
                    || Math.abs(x - 47) < 12 && Math.abs(z + 49) < 12
                    || Math.abs(x + 49) < 12 && Math.abs(z - 47) < 12
                    || Math.abs(x - 50) < 12 && Math.abs(z - 45) < 12) {
                continue;
            }
            if (Math.abs(x) < 12 && Math.abs(z - 29) < 10) {
                continue;
            }
            if (Math.abs(Math.abs(x) - 10) < 8 && z > -19 && z < -2) {
                continue;
            }
            boolean tooClose = false;
            for (int[] existing : trees) {
                if (Math.abs(existing[0] - x) < 8 && Math.abs(existing[1] - z) < 8) {
                    tooClose = true;
                    break;
                }
            }
            if (!tooClose) {
                trees.add(new int[]{x, z});
            }
        }
        for (int index = 0; index < trees.size(); index++) {
            int[] tree = trees.get(index);
            int variant = placement.nextInt(3);
            buildForestTree(world, tree[0], HUB_Y + 1, tree[1], variant, 13 + placement.nextInt(7));
            if (index % 2 == 0) {
                buildForestFloorCluster(world, tree[0] + placement.nextInt(7) - 3,
                        HUB_Y, tree[1] + placement.nextInt(7) - 3, variant);
            }
        }
    }

    private void buildForestUnderstory(World world, int x, int y, int z, int variant) {
        buildForestFloorCluster(world, x, y, z, variant);
    }

    private void buildForestTree(World world, int x, int y, int z, int variant) {
        buildForestTree(world, x, y, z, variant, 14);
    }

    private void buildForestTree(World world, int x, int y, int z, int variant, int trunkHeight) {
        Material wood = Material.LOG;
        byte woodData = variant == 1 ? (byte) 1 : (byte) 0;
        Random shape = new Random(x * 341873128712L + z * 132897987541L + variant * 31L);
        int broadTrunkHeight = trunkHeight * 2 / 3;
        for (int height = 0; height < trunkHeight; height++) {
            if (height < broadTrunkHeight) {
                for (int offsetX = 0; offsetX <= 1; offsetX++) {
                    for (int offsetZ = 0; offsetZ <= 1; offsetZ++) {
                        setBlock(world, x + offsetX, y + height, z + offsetZ, wood, woodData);
                    }
                }
            } else {
                setBlock(world, x, y + height, z, wood, woodData);
                if (height < broadTrunkHeight + 2) {
                    setBlock(world, x + 1, y + height, z, wood, woodData);
                    setBlock(world, x, y + height, z + 1, wood, woodData);
                }
            }
        }
        int crownY = y + trunkHeight - 2;
        int branchCount = variant == 2 ? 5 : 6;
        for (int tier = 0; tier < 2; tier++) {
            for (int branch = 0; branch < branchCount; branch++) {
                double angle = (Math.PI * 2.0 * branch / branchCount)
                        + (shape.nextDouble() - 0.5) * 0.5;
                int reach = (tier == 0 ? 4 : 3) + shape.nextInt(3);
                int branchY = crownY - 2 - tier * 3 - shape.nextInt(2);
                int branchRise = 1 + shape.nextInt(2);
                int endX = x + (int) Math.round(Math.cos(angle) * reach);
                int endZ = z + (int) Math.round(Math.sin(angle) * reach);
                for (int step = 1; step <= reach; step++) {
                    int branchX = x + (endX - x) * step / reach;
                    int branchZ = z + (endZ - z) * step / reach;
                    int branchLevel = branchY + step * branchRise / reach;
                    setBlock(world, branchX, branchLevel, branchZ, wood, woodData);
                }
                buildLeafCrown(world, endX, branchY + branchRise + 1, endZ,
                        4 + shape.nextInt(3), woodData, shape);
            }
        }
        buildLeafCrown(world, x, crownY + 1, z, 7 + shape.nextInt(3), woodData, shape);
        buildTreeRootDetails(world, x, y, z, variant);
        addTreeVines(world, x, y, z, trunkHeight, variant);
    }

    private void buildLeafCrown(World world, int centerX, int centerY, int centerZ, int radius,
            byte woodData, Random shape) {
        int verticalRadius = Math.max(2, radius - 1);
        for (int dx = -radius; dx <= radius; dx++) {
            for (int dy = -verticalRadius; dy <= verticalRadius; dy++) {
                for (int dz = -radius; dz <= radius; dz++) {
                    double shapeValue = (dx * dx + dz * dz) / (double) (radius * radius)
                            + (dy * dy) / (double) (verticalRadius * verticalRadius);
                    if (shapeValue > 1.0 + shape.nextDouble() * 0.16) {
                        continue;
                    }
                    if (shape.nextInt(13) == 0 && shapeValue > 0.48) {
                        continue;
                    }
                    setBlock(world, centerX + dx, centerY + dy, centerZ + dz,
                            Material.LEAVES, (byte) (4 | woodData));
                }
            }
        }
    }

    private void addTreeVines(World world, int x, int y, int z, int trunkHeight, int variant) {
        int[][] vines = {{-1, 0, 2}, {1, 0, 8}, {0, -1, 1}, {0, 1, 4}};
        for (int side = 0; side < vines.length; side++) {
            int[] vine = vines[side];
            int vineHeight = 3 + ((variant + side) % 3);
            for (int height = 0; height < vineHeight; height++) {
                setBlock(world, x + vine[0], y + trunkHeight - 4 - height, z + vine[1],
                        Material.VINE, (byte) vine[2]);
            }
        }
    }

    private void buildForestLantern(World world, int x, int y, int z) {
        setBlock(world, x, y, z, Material.MOSSY_COBBLESTONE);
        setBlock(world, x, y + 1, z, Material.FENCE);
        setBlock(world, x, y + 2, z, Material.SEA_LANTERN);
        setBlock(world, x, y + 3, z, Material.STAINED_GLASS, (byte) 5);
        setBlock(world, x, y + 4, z, Material.FENCE);
    }

    private void buildForestCanopy(World world) {
        int[][] trees = {{-48, -46}, {47, -49}, {-49, 47}, {50, 45}};
        for (int index = 0; index < trees.length; index++) {
            buildForestTree(world, trees[index][0], HUB_Y + 1, trees[index][1],
                    index % 3, 21 + index % 3);
        }
    }

    private void buildCentralForestPavilion(World world) {
        int baseY = HUB_Y + 7;
        int[][] posts = {{-7, -7}, {-7, 7}, {7, -7}, {7, 7}};
        for (int[] post : posts) {
            for (int y = HUB_Y + 1; y < baseY; y++) {
                setBlock(world, post[0], y, post[1], Material.FENCE);
            }
            setBlock(world, post[0], baseY - 2, post[1], Material.SEA_LANTERN);
            setBlock(world, post[0] + (post[0] < 0 ? 1 : -1), HUB_Y + 4, post[1],
                    Material.VINE, (byte) (post[0] < 0 ? 2 : 8));
            setBlock(world, post[0], baseY - 1, post[1], Material.WOOD);
        }

        for (int coordinate = -7; coordinate <= 7; coordinate++) {
            setBlock(world, coordinate, baseY - 1, -7, Material.LOG, (byte) 0);
            setBlock(world, coordinate, baseY - 1, 7, Material.LOG, (byte) 0);
            setBlock(world, -7, baseY - 1, coordinate, Material.LOG, (byte) 0);
            setBlock(world, 7, baseY - 1, coordinate, Material.LOG, (byte) 0);
        }
        for (int coordinate = -6; coordinate <= 6; coordinate++) {
            setBlock(world, coordinate, baseY - 2, -7, Material.WOOD);
            setBlock(world, coordinate, baseY - 2, 7, Material.WOOD);
            setBlock(world, -7, baseY - 2, coordinate, Material.WOOD);
            setBlock(world, 7, baseY - 2, coordinate, Material.WOOD);
        }
        for (int[] post : posts) {
            int inwardX = post[0] < 0 ? 1 : -1;
            int inwardZ = post[1] < 0 ? 1 : -1;
            setBlock(world, post[0] + inwardX, baseY - 3, post[1], Material.WOOD_STAIRS,
                    (byte) (post[0] < 0 ? 0 : 1));
            setBlock(world, post[0], baseY - 3, post[1] + inwardZ, Material.WOOD_STAIRS,
                    (byte) (post[1] < 0 ? 2 : 3));
            for (int y = HUB_Y + 2; y <= HUB_Y + 5; y++) {
                setBlock(world, post[0] + inwardX, y, post[1] + inwardZ, Material.VINE,
                        (byte) (post[0] < 0 ? 2 : 8));
            }
        }
        for (int dx = -3; dx <= 3; dx++) {
            for (int dz = -3; dz <= 3; dz++) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) <= 2) {
                    Material floor = Math.abs(dx) == 2 || Math.abs(dz) == 2
                            ? Material.MOSSY_COBBLESTONE : Material.COBBLESTONE;
                    if (Math.abs(dx) == Math.abs(dz) && Math.abs(dx) == 1) {
                        floor = Material.MOSSY_COBBLESTONE;
                    }
                    setBlock(world, dx, HUB_Y, dz, floor);
                }
            }
        }
        for (int[] lamp : new int[][]{{-3, -3}, {-3, 3}, {3, -3}, {3, 3}}) {
            setBlock(world, lamp[0], baseY - 2, lamp[1], Material.FENCE);
            setBlock(world, lamp[0], baseY - 3, lamp[1], Material.SEA_LANTERN);
            setBlock(world, lamp[0], baseY - 4, lamp[1], Material.STAINED_GLASS, (byte) 5);
        }
        for (int[] planter : new int[][]{{-5, -5}, {-5, 5}, {5, -5}, {5, 5}}) {
            setBlock(world, planter[0], HUB_Y, planter[1], Material.MOSSY_COBBLESTONE);
            setBlock(world, planter[0], HUB_Y + 1, planter[1], Material.LEAVES);
            setBlock(world, planter[0] + 1, HUB_Y, planter[1], Material.FLOWER_POT);
            setBlock(world, planter[0] - 1, HUB_Y, planter[1], Material.FLOWER_POT);
        }
        buildPavilionRoofLayer(world, baseY, 8);
        buildPavilionRoofLayer(world, baseY + 1, 6);
        buildPavilionRoofLayer(world, baseY + 2, 4);
        buildPavilionRoofLayer(world, baseY + 3, 2);
        buildPavilionRoofLayer(world, baseY + 4, 0);
        for (int coordinate = -7; coordinate <= 7; coordinate++) {
            if (Math.abs(coordinate) % 2 == 0) {
                setBlock(world, coordinate, baseY + 1, -7, Material.LEAVES);
                setBlock(world, coordinate, baseY + 1, 7, Material.LEAVES);
                setBlock(world, -7, baseY + 1, coordinate, Material.LEAVES);
                setBlock(world, 7, baseY + 1, coordinate, Material.LEAVES);
            }
        }
        for (int x = -2; x <= 2; x++) {
            for (int z = -2; z <= 2; z++) {
                if (Math.abs(x) == 2 || Math.abs(z) == 2) {
                    setBlock(world, x, baseY + 4, z, Material.LEAVES);
                }
            }
        }
        setBlock(world, 0, baseY + 5, 0, Material.FENCE);
        setBlock(world, 0, baseY + 6, 0, Material.LEAVES);
        setBlock(world, 0, baseY + 7, 0, Material.LEAVES);
    }

    private void buildCentralGiantTrees(World world) {
        int[][] grove = {{-25, -19}, {-34, 12}, {24, -23}, {36, 16}, {-16, 36}, {13, 43}};
        for (int index = 0; index < grove.length; index++) {
            int[] tree = grove[index];
            buildForestTree(world, tree[0], HUB_Y + 1, tree[1], index % 3, 18 + index % 5);
            buildTreeRootDetails(world, tree[0], HUB_Y + 1, tree[1], index);
        }
    }

    private void buildTreeRootDetails(World world, int x, int y, int z, int variant) {
        for (int branch = 0; branch < 4; branch++) {
            int dx = branch == 0 ? 3 : branch == 1 ? -3 : 0;
            int dz = branch == 2 ? 3 : branch == 3 ? -3 : 0;
            for (int step = 1; step <= 3; step++) {
                setBlock(world, x + dx * step / 3, y, z + dz * step / 3, Material.LOG,
                        (byte) (variant % 2));
            }
            setBlock(world, x + dx, y + 1, z + dz, Material.WOOD_STAIRS, (byte) (branch % 4));
        }
    }

    private void buildPavilionRoofLayer(World world, int y, int radius) {
        if (radius == 0) {
            setBlock(world, 0, y, 0, Material.WOOD);
            return;
        }
        for (int x = -radius; x <= radius; x++) {
            for (int z = -radius; z <= radius; z++) {
                if (Math.max(Math.abs(x), Math.abs(z)) == radius) {
                    byte facing = Math.abs(z) == radius
                            ? (byte) (z < 0 ? 2 : 3)
                            : (byte) (x < 0 ? 1 : 0);
                    setBlock(world, x, y, z, Material.WOOD_STAIRS, facing);
                } else {
                    setBlock(world, x, y, z, Material.WOOD);
                }
            }
        }
    }

    private void buildForestDetails(World world) {
        Random placement = new Random(0x464f52455354464cL);
        for (int patch = 0; patch < 34; patch++) {
            double angle = placement.nextDouble() * Math.PI * 2.0;
            double distance = 25.0 + placement.nextDouble() * 40.0;
            int x = (int) Math.round(Math.cos(angle) * distance);
            int z = (int) Math.round(Math.sin(angle) * distance);
            if (Math.abs(x) < 12 && z > -18 && z < 0) {
                continue;
            }
            buildForestFloorCluster(world, x, HUB_Y, z, placement.nextInt(4));
        }
    }

    private void buildSelectorShowcase(World world, int centerX, int centerZ, byte accent) {
        for (int dx = -4; dx <= 4; dx++) {
            for (int dz = -3; dz <= 3; dz++) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) == 4) {
                    setBlock(world, centerX + dx, HUB_Y, centerZ + dz, Material.MOSSY_COBBLESTONE);
                } else if ((dx + dz) % 5 == 0) {
                    setBlock(world, centerX + dx, HUB_Y, centerZ + dz, Material.GRAVEL);
                }
            }
        }
        int gatewayZ = centerZ - 4;
        for (int dx : new int[]{-3, 3}) {
            for (int height = 1; height <= 5; height++) {
                setBlock(world, centerX + dx, HUB_Y + height, gatewayZ, Material.LOG);
            }
            setBlock(world, centerX + dx, HUB_Y + 5, gatewayZ - 1, Material.LEAVES);
            setBlock(world, centerX + dx, HUB_Y + 4, gatewayZ - 1, Material.VINE, (byte) 2);
        }
        for (int dx = -3; dx <= 3; dx++) {
            setBlock(world, centerX + dx, HUB_Y + 5, gatewayZ, Material.WOOD_STAIRS,
                    (byte) (dx < 0 ? 0 : dx > 0 ? 1 : 4));
        }
        for (int dx = -2; dx <= 2; dx++) {
            setBlock(world, centerX + dx, HUB_Y + 6, gatewayZ, Material.LEAVES);
        }
        setBlock(world, centerX, HUB_Y + 1, centerZ, Material.GRASS);
    }

    private void clearSkyline(World world) {
        for (int coordinate = -55; coordinate <= 55; coordinate++) {
            for (int offset = -2; offset <= 2; offset++) {
                setBlock(world, coordinate, 140, -52 + offset, Material.AIR);
                setBlock(world, coordinate, 140, 52 + offset, Material.AIR);
                setBlock(world, -52 + offset, 140, coordinate, Material.AIR);
                setBlock(world, 52 + offset, 140, coordinate, Material.AIR);
                setBlock(world, coordinate, 141, -52 + offset, Material.AIR);
                setBlock(world, coordinate, 141, 52 + offset, Material.AIR);
                setBlock(world, -52 + offset, 141, coordinate, Material.AIR);
                setBlock(world, 52 + offset, 141, coordinate, Material.AIR);
            }
        }
        for (int coordinate = -25; coordinate <= 25; coordinate++) {
            for (int offset = -1; offset <= 1; offset++) {
                for (int y = 96; y <= 120; y++) {
                    setBlock(world, coordinate, y, -25 + offset, Material.AIR);
                    setBlock(world, coordinate, y, 25 + offset, Material.AIR);
                    setBlock(world, -25 + offset, y, coordinate, Material.AIR);
                    setBlock(world, 25 + offset, y, coordinate, Material.AIR);
                }
            }
        }
        for (int centerX : new int[]{-44, 44}) {
            for (int centerZ : new int[]{-44, 44}) {
                for (int x = centerX - 13; x <= centerX + 13; x++) {
                    for (int z = centerZ - 13; z <= centerZ + 13; z++) {
                        for (int y = HUB_Y + 1; y <= 150; y++) {
                            setBlock(world, x, y, z, Material.AIR);
                        }
                    }
                }
            }
        }
        for (int y = 96; y <= 145; y++) {
            for (int coordinate = -44; coordinate <= 44; coordinate++) {
                for (int offset = -3; offset <= 3; offset++) {
                    setBlock(world, coordinate, y, 44 + offset, Material.AIR);
                    setBlock(world, coordinate, y, -44 + offset, Material.AIR);
                    setBlock(world, 44 + offset, y, coordinate, Material.AIR);
                    setBlock(world, -44 + offset, y, coordinate, Material.AIR);
                }
            }
        }
    }

    private void clearSpawnStructures(World world) {
        for (int x = -76; x <= 76; x++) {
            for (int z = -76; z <= 76; z++) {
                if (x * x + z * z > 76 * 76) {
                    continue;
                }
                for (int y = HUB_Y + 1; y <= 116; y++) {
                    Block block = world.getBlockAt(x, y, z);
                    if (block.getType() != Material.AIR) {
                        block.setType(Material.AIR, false);
                    }
                }
            }
        }
    }

    private void clearLegacyHubDecorations(World world) {
        for (int x = -24; x <= 24; x++) {
            for (int z = -24; z <= 24; z++) {
                for (int y = HUB_Y + 1; y <= HUB_Y + 20; y++) {
                    setBlock(world, x, y, z, Material.AIR);
                }
            }
        }
    }

    private void buildCentralPlaza(World world) {
        for (int x = -17; x <= 17; x++) {
            for (int z = -17; z <= 17; z++) {
                double distance = Math.sqrt((x * x) + (z * z));
                if (distance > 16) {
                    continue;
                }
                Material tile = Material.GRASS;
                if (distance >= 10.5 && distance <= 12.5) {
                    tile = ((x * 17 + z * 31) & 3) == 0
                            ? Material.GRAVEL : Material.MOSSY_COBBLESTONE;
                } else if (distance > 14.5 && distance <= 16.0 && (x + z) % 3 != 0) {
                    tile = Material.MOSSY_COBBLESTONE;
                }
                setBlock(world, x, HUB_Y, z, tile);
            }
        }
    }

    private void buildMainPaths(World world) {
        for (int distance = 15; distance <= 69; distance++) {
            for (int offset = -2; offset <= 2; offset++) {
                setPathBlock(world, offset, HUB_Y, distance);
                setPathBlock(world, offset, HUB_Y, -distance);
                setPathBlock(world, distance, HUB_Y, offset);
                setPathBlock(world, -distance, HUB_Y, offset);
            }
        }
        for (int distance = 15; distance <= 46; distance++) {
            for (int offset = -2; offset <= 2; offset++) {
                setPathBlock(world, distance, HUB_Y, distance + offset);
                setPathBlock(world, -distance, HUB_Y, distance + offset);
                setPathBlock(world, distance, HUB_Y, -distance + offset);
                setPathBlock(world, -distance, HUB_Y, -distance + offset);
            }
        }
    }

    private void buildNaturalPond(World world, int x, int groundY, int z) {
        for (int dx = -7; dx <= 7; dx++) {
            for (int dz = -6; dz <= 6; dz++) {
                double irregularRadius = Math.sqrt(dx * dx + dz * dz)
                        + Math.sin(Math.atan2(dz, dx) * 5.0) * 0.8;
                if (irregularRadius > 6.1) {
                    continue;
                }
                int px = x + dx;
                int pz = z + dz;
                boolean shore = irregularRadius > 4.7;
                setBlock(world, px, groundY, pz, shore
                        ? ((dx + dz) % 3 == 0 ? Material.MOSSY_COBBLESTONE : Material.GRAVEL)
                        : Material.STATIONARY_WATER);
                if (!shore) {
                    setBlock(world, px, groundY - 1, pz, Material.DIRT);
                }
                if (shore && Math.abs(dx) % 3 == 0) {
                    setBlock(world, px, groundY + 1, pz, Material.LONG_GRASS, (byte) 2);
                }
            }
        }
        setBlock(world, x - 1, groundY + 1, z, Material.WATER_LILY);
        setBlock(world, x + 2, groundY + 1, z - 1, Material.WATER_LILY);
    }

    private void buildForestFloorCluster(World world, int x, int groundY, int z, int variant) {
        Random details = new Random(x * 73428767L + z * 912931L + variant * 97L);
        for (int dx = -5; dx <= 5; dx++) {
            for (int dz = -5; dz <= 5; dz++) {
                double distance = Math.sqrt(dx * dx + dz * dz);
                if (distance > 4.8 + details.nextDouble() * 1.4) {
                    continue;
                }
                int px = x + dx;
                int pz = z + dz;
                int choice = details.nextInt(12);
                if (choice <= 3) {
                    setBlock(world, px, groundY + 1, pz, Material.LONG_GRASS,
                            (byte) (choice == 0 ? 2 : 1));
                } else if (choice == 4) {
                    setBlock(world, px, groundY + 1, pz,
                            variant % 2 == 0 ? Material.RED_ROSE : Material.YELLOW_FLOWER);
                } else if (choice == 5 && distance > 2.5) {
                    setBlock(world, px, groundY, pz, Material.MOSSY_COBBLESTONE);
                } else if (choice == 6 && distance > 3.0) {
                    setBlock(world, px, groundY + 1, pz, Material.LEAVES);
                }
            }
        }
    }

    private void buildGazebo(World world, int x, int y, int z) {
        for (int dx = -5; dx <= 5; dx++) {
            for (int dz = -5; dz <= 5; dz++) {
                if (Math.abs(dx) == 5 || Math.abs(dz) == 5) {
                    setBlock(world, x + dx, y, z + dz, Material.WOOD);
                }
            }
        }
        for (int dx : new int[]{-5, 5}) {
            for (int dz : new int[]{-5, 5}) {
                for (int height = 1; height <= 6; height++) {
                    setBlock(world, x + dx, y + height, z + dz, Material.LOG);
                }
                setBlock(world, x + dx, y + 6, z + dz, Material.SEA_LANTERN);
            }
        }
        for (int dx = -6; dx <= 6; dx++) {
            for (int dz = -6; dz <= 6; dz++) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) == 6) {
                    setBlock(world, x + dx, y + 7, z + dz, Material.LEAVES);
                } else if (Math.max(Math.abs(dx), Math.abs(dz)) == 5) {
                    setBlock(world, x + dx, y + 7, z + dz, Material.WOOD);
                }
            }
        }
        setBlock(world, x, y, z, Material.MOSSY_COBBLESTONE);
    }

    private void buildGarden(World world, int x, int y, int z) {
        for (int dx = -8; dx <= 8; dx++) {
            for (int dz = -8; dz <= 8; dz++) {
                if (Math.abs(dx) == 8 || Math.abs(dz) == 8) {
                    setBlock(world, x + dx, y, z + dz, Material.LEAVES);
                }
                if (Math.abs(dx) <= 6 && Math.abs(dz) <= 6 && ((dx + dz) & 1) == 0) {
                    setBlock(world, x + dx, y, z + dz, Material.DIRT);
                    Material flower = ((dx - dz) & 1) == 0 ? Material.RED_ROSE : Material.YELLOW_FLOWER;
                    setBlock(world, x + dx, y + 1, z + dz, flower);
                }
            }
        }
        buildLamp(world, x, y + 1, z);
        buildBench(world, x - 2, y + 1, z + 10);
    }

    private void buildFloatingIslets(World world) {
        buildFloatingIslet(world, 101, 0);
        buildFloatingIslet(world, -101, 0);
        buildFloatingIslet(world, 0, 101);
        buildFloatingIslet(world, 0, -101);
        buildBridge(world, 1, 0);
        buildBridge(world, -1, 0);
        buildBridge(world, 0, 1);
        buildBridge(world, 0, -1);
    }

    private void buildFloatingIslet(World world, int centerX, int centerZ) {
        for (int x = -12; x <= 12; x++) {
            for (int z = -12; z <= 12; z++) {
                double distance = Math.sqrt((x * x) + (z * z));
                double edge = islandEdge(x, z, 9.0);
                if (distance > edge) {
                    continue;
                }
                setBlock(world, centerX + x, HUB_Y, centerZ + z, Material.GRASS);
                setBlock(world, centerX + x, HUB_Y - 1, centerZ + z, Material.DIRT);
                setBlock(world, centerX + x, HUB_Y - 2, centerZ + z, Material.STONE);
            }
        }
        buildOakTree(world, centerX, HUB_Y + 1, centerZ);
        buildLamp(world, centerX + 5, HUB_Y + 1, centerZ + 3);
    }

    private void buildBridge(World world, int directionX, int directionZ) {
        boolean runsAlongX = directionX != 0;
        int sign = runsAlongX ? directionX : directionZ;
        for (int distance = 69; distance <= 92; distance++) {
            for (int offset = -2; offset <= 2; offset++) {
                int x = runsAlongX ? sign * distance : offset;
                int z = runsAlongX ? offset : sign * distance;
                setPathBlock(world, x, HUB_Y, z);
            }

            for (int side : new int[]{-3, 3}) {
                int x = runsAlongX ? sign * distance : side;
                int z = runsAlongX ? side : sign * distance;
                setBlock(world, x, HUB_Y + 1, z, Material.FENCE);
            }

            if (distance % 8 == 5) {
                int lampX = runsAlongX ? sign * distance : 0;
                int lampZ = runsAlongX ? 0 : sign * distance;
                buildLamp(world, lampX, HUB_Y + 1, lampZ + (runsAlongX ? 4 : 0));
                if (!runsAlongX) {
                    buildLamp(world, lampX + 4, HUB_Y + 1, lampZ);
                }
            }
        }
    }

    private double islandEdge(int x, int z, double radius) {
        double angle = Math.atan2(z, x);
        double irregularity = Math.sin(angle * 5.0) * 1.1 + Math.cos(angle * 9.0) * 0.7;
        return radius + irregularity;
    }

    private void setPathBlock(World world, int x, int y, int z) {
        Material path = Math.abs(x * 3 + z * 5) % 9 == 0
                ? Material.GRASS : Material.MOSSY_COBBLESTONE;
        setBlock(world, x, y, z, path);
        setBlock(world, x, y - 1, z, Material.DIRT);
    }

    private void buildOakTree(World world, int x, int y, int z) {
        for (int height = 0; height < 5; height++) {
            setBlock(world, x, y + height, z, Material.LOG);
        }
        for (int dx = -2; dx <= 2; dx++) {
            for (int dz = -2; dz <= 2; dz++) {
                for (int dy = 2; dy <= 5; dy++) {
                    if ((dx != 0 || dz != 0 || dy == 5)
                            && Math.abs(dx) + Math.abs(dz) + Math.max(0, dy - 4) <= 4) {
                        setBlock(world, x + dx, y + dy, z + dz, Material.LEAVES);
                    }
                }
            }
        }
    }

    private void buildLamp(World world, int x, int y, int z) {
        setBlock(world, x, y, z, Material.FENCE);
        setBlock(world, x, y + 1, z, Material.FENCE);
        setBlock(world, x, y + 2, z, Material.GLOWSTONE);
        setBlock(world, x, y + 3, z, Material.FENCE);
    }

    private void buildFlowerGarden(World world, int x, int y, int z) {
        for (int dx = -1; dx <= 1; dx++) {
            for (int dz = -1; dz <= 1; dz++) {
                if (Math.abs(dx) + Math.abs(dz) < 3) {
                    setBlock(world, x + dx, y, z + dz, Material.DIRT);
                    setBlock(world, x + dx, y + 1, z + dz, Material.RED_ROSE);
                }
            }
        }
    }

    private void buildBench(World world, int x, int y, int z) {
        setBlock(world, x, y, z, Material.WOOD);
        setBlock(world, x + 1, y, z, Material.WOOD);
        setBlock(world, x, y + 1, z, Material.WOOD_STEP);
        setBlock(world, x + 1, y + 1, z, Material.WOOD_STEP);
    }

    private void setBlock(World world, int x, int y, int z, Material material) {
        Block block = world.getBlockAt(x, y, z);
        block.setType(material, false);
        if (material == Material.LEAVES || material == Material.LEAVES_2) {
            block.setData((byte) 4, false);
        }
    }

    private void setBlock(World world, int x, int y, int z, Material material, byte data) {
        Block block = world.getBlockAt(x, y, z);
        block.setType(material, false);
        if (material == Material.LEAVES || material == Material.LEAVES_2) {
            data = (byte) (data | 4);
        }
        block.setData(data, false);
    }

    private void ensureSelectorNpc(World world, double x, double z, String name, Villager.Profession profession,
            Color outfitColor, Material tool) {
        Location location = new Location(world, x + 0.5, HUB_Y + 1, z + 0.5);
        location.getChunk().load(true);
        for (Entity entity : world.getNearbyEntities(location, 1.5, 2.0, 1.5)) {
            if (entity instanceof Villager && name.equals(entity.getCustomName())) {
                entity.remove();
            }
        }

        Villager npc = (Villager) world.spawnEntity(location, EntityType.VILLAGER);
        npc.setProfession(profession);
        npc.setAI(false);
        npc.setInvulnerable(true);
        npc.setSilent(true);
        npc.setCustomName(name);
        npc.setCustomNameVisible(true);
        npc.getEquipment().setHelmet(dyedLeather(Material.LEATHER_HELMET, outfitColor));
        npc.getEquipment().setChestplate(dyedLeather(Material.LEATHER_CHESTPLATE, outfitColor));
        npc.getEquipment().setLeggings(dyedLeather(Material.LEATHER_LEGGINGS, Color.fromRGB(92, 68, 47)));
        npc.getEquipment().setBoots(dyedLeather(Material.LEATHER_BOOTS, Color.fromRGB(65, 50, 37)));
        npc.getEquipment().setItemInMainHand(new ItemStack(tool));
        npc.getEquipment().setHelmetDropChance(0.0f);
        npc.getEquipment().setChestplateDropChance(0.0f);
        npc.getEquipment().setLeggingsDropChance(0.0f);
        npc.getEquipment().setBootsDropChance(0.0f);
        npc.getEquipment().setItemInHandDropChance(0.0f);
        selectorNpcs.add(npc);
    }

    private ItemStack dyedLeather(Material material, Color color) {
        ItemStack armor = new ItemStack(material);
        LeatherArmorMeta meta = (LeatherArmorMeta) armor.getItemMeta();
        meta.setColor(color);
        armor.setItemMeta(meta);
        return armor;
    }

    private void animateLobbySelectors() {
        World lobby = Bukkit.getWorld(LOBBY_NAME);
        if (lobby == null || lobby.getPlayers().isEmpty() || selectorNpcs.isEmpty()) {
            return;
        }
        for (Villager npc : selectorNpcs) {
            if (!npc.isValid() || !npc.getWorld().equals(lobby)) {
                continue;
            }

            Player nearest = null;
            double nearestDistance = 12.0 * 12.0;
            for (Player player : lobby.getPlayers()) {
                double distance = player.getLocation().distanceSquared(npc.getLocation());
                if (distance < nearestDistance) {
                    nearest = player;
                    nearestDistance = distance;
                }
            }
            if (nearest == null) {
                continue;
            }

            Location current = npc.getLocation();
            double dx = nearest.getLocation().getX() - current.getX();
            double dz = nearest.getLocation().getZ() - current.getZ();
            float desiredYaw = (float) Math.toDegrees(Math.atan2(-dx, dz));
            float difference = desiredYaw - current.getYaw();
            while (difference < -180.0f) {
                difference += 360.0f;
            }
            while (difference >= 180.0f) {
                difference -= 360.0f;
            }
            if (Math.abs(difference) < 1.0f) {
                continue;
            }
            current.setYaw(current.getYaw() + Math.max(-8.0f, Math.min(8.0f, difference)));
            npc.teleport(current);
        }
    }

    private void showLobbyEffects() {
        World lobby = Bukkit.getWorld(LOBBY_NAME);
        if (lobby == null) {
            return;
        }
        Location fountain = new Location(lobby, 0.5, HUB_Y + 4.0, 24.5);
        Location[] accents = {
            fountain,
            new Location(lobby, -7.5, HUB_Y + 2.0, -5.5),
            new Location(lobby, 7.5, HUB_Y + 2.0, -5.5)
        };
        for (Player player : lobby.getPlayers()) {
            Location location = player.getLocation();
            if (location.distanceSquared(fountain) > 48 * 48) {
                continue;
            }
            for (Location accent : accents) {
                if (location.distanceSquared(accent) <= 40 * 40) {
                    lobby.spawnParticle(Particle.VILLAGER_HAPPY, accent, 3, 0.45, 0.35, 0.45, 0.0);
                }
            }
        }
    }

    private void updateOneBlockProgressBars() {
        for (Player player : Bukkit.getOnlinePlayers()) {
            ensureNavigatorItem(player);
            if (!isWorld(player.getWorld(), ONEBLOCK_NAME)) {
                removeOneBlockProgressBar(player);
                continue;
            }

            UUID owner = findIslandOwner(player.getLocation());
            if (owner == null) {
                removeOneBlockProgressBar(player);
                continue;
            }
            updateOneBlockProgressBar(player, owner);
        }
    }

    private void updateOneBlockProgressBar(Player player, UUID owner) {
        BossBar progressBar = oneBlockProgressBars.get(player.getUniqueId());
        if (progressBar == null) {
            progressBar = Bukkit.createBossBar("", BarColor.GREEN, BarStyle.SOLID);
            oneBlockProgressBars.put(player.getUniqueId(), progressBar);
        }
        if (!progressBar.getPlayers().contains(player)) {
            progressBar.addPlayer(player);
        }

        int breaks = getBreaks(owner);
        int levelIndex = getOneBlockLevelIndex(breaks);
        int levelStart = ONEBLOCK_LEVEL_STARTS[levelIndex];
        if (levelIndex == ONEBLOCK_LEVEL_STARTS.length - 1) {
            progressBar.setTitle(ChatColor.DARK_GREEN + "OneBlock "
                    + ChatColor.GREEN + "Level " + (levelIndex + 1) + ": " + ONEBLOCK_LEVEL_NAMES[levelIndex]
                    + ChatColor.GRAY + " | " + breaks + " blocks | MAX");
            progressBar.setProgress(1.0);
        } else {
            int nextLevel = ONEBLOCK_LEVEL_STARTS[levelIndex + 1];
            double progress = (breaks - levelStart) / (double) (nextLevel - levelStart);
            progressBar.setTitle(ChatColor.DARK_GREEN + "OneBlock "
                    + ChatColor.GREEN + "Level " + (levelIndex + 1) + ": " + ONEBLOCK_LEVEL_NAMES[levelIndex]
                    + ChatColor.GRAY + " | " + (breaks - levelStart) + "/" + (nextLevel - levelStart));
            progressBar.setProgress(Math.max(0.0, Math.min(1.0, progress)));
        }
        progressBar.setVisible(true);
    }

    private void removeOneBlockProgressBar(Player player) {
        BossBar progressBar = oneBlockProgressBars.remove(player.getUniqueId());
        if (progressBar != null) {
            progressBar.removeAll();
        }
    }

    @EventHandler
    public void onJoin(PlayerJoinEvent event) {
        getServer().getScheduler().runTaskLater(this, () -> {
            Player player = event.getPlayer();
            if (player.isOnline()) {
                if (!restoreSurvivalLocation(player)) {
                    sendToLobby(player);
                } else {
                    player.setGameMode(GameMode.SURVIVAL);
                    player.sendMessage(ChatColor.GREEN + "Returned to your saved Survival location.");
                }
                ensureNavigatorItem(player);
                player.sendTitle(JOIN_TITLE, JOIN_SUBTITLE, 12, 60, 20);
            }
        }, 40L);
    }

    @EventHandler
    public void saveSurvivalLocationOnQuit(PlayerQuitEvent event) {
        Player player = event.getPlayer();
        UUID uuid = player.getUniqueId();
        oneBlockVoidDeaths.remove(uuid);
        String path = playerPath(uuid, "survival-location");
        if (isWorld(player.getWorld(), "world")) {
            Location location = player.getLocation();
            playerData.set(path + ".world", location.getWorld().getName());
            playerData.set(path + ".x", location.getX());
            playerData.set(path + ".y", location.getY());
            playerData.set(path + ".z", location.getZ());
            playerData.set(path + ".yaw", location.getYaw());
            playerData.set(path + ".pitch", location.getPitch());
        } else {
            playerData.set(path, null);
        }
        dataDirty = true;
        savePlayerData();
    }

    private boolean restoreSurvivalLocation(Player player) {
        String path = playerPath(player.getUniqueId(), "survival-location");
        if (!"world".equals(playerData.getString(path + ".world"))) {
            return false;
        }
        World survival = Bukkit.getWorld("world");
        if (survival == null) {
            getLogger().warning("Could not restore a saved Survival location because the world is unavailable.");
            return false;
        }
        double x = playerData.getDouble(path + ".x");
        double y = playerData.getDouble(path + ".y");
        double z = playerData.getDouble(path + ".z");
        if (!Double.isFinite(x) || !Double.isFinite(y) || !Double.isFinite(z)
                || y < 0 || y >= survival.getMaxHeight() - 1) {
            getLogger().warning("Skipping an invalid saved Survival location for " + player.getUniqueId() + ".");
            return false;
        }
        Location location = new Location(survival, x, y, z,
                (float) playerData.getDouble(path + ".yaw"),
                (float) playerData.getDouble(path + ".pitch"));
        survival.getChunkAt(location.getBlockX() >> 4, location.getBlockZ() >> 4).load(true);
        if (!player.teleport(location)) {
            player.sendMessage(ChatColor.RED + "Could not return you to your saved Survival location.");
            return false;
        }
        return true;
    }

    @EventHandler
    public void openNavigator(PlayerInteractEvent event) {
        if (event.getHand() != EquipmentSlot.HAND
                || (event.getAction() != Action.RIGHT_CLICK_AIR && event.getAction() != Action.RIGHT_CLICK_BLOCK)
                || !isNavigatorItem(event.getPlayer().getInventory().getItemInMainHand())) {
            return;
        }
        event.setCancelled(true);
        openNavigatorMenu(event.getPlayer());
    }

    @EventHandler
    public void protectNavigatorItem(PlayerDropItemEvent event) {
        if (isNavigatorItem(event.getItemDrop().getItemStack())) {
            event.setCancelled(true);
        }
    }

    @EventHandler
    public void keepNavigatorAfterDeath(PlayerDeathEvent event) {
        event.getDrops().removeIf(this::isNavigatorItem);
        Player player = event.getEntity();
        EntityDamageEvent damage = player.getLastDamageCause();
        if (isWorld(player.getWorld(), ONEBLOCK_NAME) && damage != null
                && damage.getCause() == EntityDamageEvent.DamageCause.VOID) {
            oneBlockVoidDeaths.add(player.getUniqueId());
        }
    }

    @EventHandler
    public void protectNavigatorInInventory(InventoryClickEvent event) {
        if (!(event.getWhoClicked() instanceof Player)) {
            return;
        }
        Player player = (Player) event.getWhoClicked();
        if (NAVIGATOR_TITLE.equals(event.getView().getTitle())) {
            event.setCancelled(true);
            ItemStack selected = event.getCurrentItem();
            if (selected == null || selected.getType() == Material.AIR) {
                return;
            }
            ItemMeta meta = selected.getItemMeta();
            if (meta == null || !meta.hasDisplayName()) {
                return;
            }
            player.closeInventory();
            if (DESTINATION_HUB.equals(meta.getDisplayName())) {
                sendToLobby(player);
            } else if (DESTINATION_SURVIVAL.equals(meta.getDisplayName())) {
                sendToSurvival(player);
            } else if (DESTINATION_ONEBLOCK.equals(meta.getDisplayName())) {
                joinOneBlock(player);
            }
            getServer().getScheduler().runTaskLater(this, () -> {
                if (player.isOnline()) {
                    ensureNavigatorItem(player);
                }
            }, 1L);
            return;
        }

        int hotbarButton = event.getHotbarButton();
        boolean swapsNavigator = hotbarButton >= 0
                && isNavigatorItem(player.getInventory().getItem(hotbarButton));
        if (isNavigatorItem(event.getCurrentItem()) || isNavigatorItem(event.getCursor()) || swapsNavigator) {
            event.setCancelled(true);
        }
    }

    @EventHandler
    public void protectNavigatorDuringDrag(InventoryDragEvent event) {
        if (NAVIGATOR_TITLE.equals(event.getView().getTitle())) {
            event.setCancelled(true);
            return;
        }
        if (isNavigatorItem(event.getOldCursor())) {
            event.setCancelled(true);
            return;
        }
        for (ItemStack item : event.getNewItems().values()) {
            if (isNavigatorItem(item)) {
                event.setCancelled(true);
                return;
            }
        }
    }

    @EventHandler
    public void ensureNavigatorOnWorldChange(PlayerChangedWorldEvent event) {
        Player player = event.getPlayer();
        getServer().getScheduler().runTaskLater(this, () -> {
            if (player.isOnline()) {
                ensureNavigatorItem(player);
            }
        }, 1L);
    }

    private void openNavigatorMenu(Player player) {
        Inventory menu = Bukkit.createInventory(null, 9, NAVIGATOR_TITLE);
        if (isWorld(player.getWorld(), LOBBY_NAME)) {
            addNavigatorOption(menu, 3, Material.EMERALD, DESTINATION_SURVIVAL, "Go to the Survival world.");
            addNavigatorOption(menu, 5, Material.GRASS, DESTINATION_ONEBLOCK, "Go to your OneBlock island.");
        } else if (isWorld(player.getWorld(), ONEBLOCK_NAME)) {
            addNavigatorOption(menu, 3, Material.NETHER_STAR, DESTINATION_HUB, "Return to the spawn hub.");
            addNavigatorOption(menu, 5, Material.EMERALD, DESTINATION_SURVIVAL, "Go to the Survival world.");
        } else {
            addNavigatorOption(menu, 3, Material.NETHER_STAR, DESTINATION_HUB, "Return to the spawn hub.");
            addNavigatorOption(menu, 5, Material.GRASS, DESTINATION_ONEBLOCK, "Go to your OneBlock island.");
        }
        player.openInventory(menu);
    }

    private void addNavigatorOption(Inventory menu, int slot, Material icon, String name, String description) {
        ItemStack option = new ItemStack(icon);
        ItemMeta meta = option.getItemMeta();
        meta.setDisplayName(name);
        meta.setLore(Collections.singletonList(ChatColor.GRAY + description));
        option.setItemMeta(meta);
        menu.setItem(slot, option);
    }

    private void ensureNavigatorItem(Player player) {
        org.bukkit.inventory.PlayerInventory inventory = player.getInventory();
        int existingSlot = -1;
        for (int slot = 0; slot < inventory.getStorageContents().length; slot++) {
            if (isNavigatorItem(inventory.getItem(slot))) {
                if (existingSlot == -1) {
                    existingSlot = slot;
                } else {
                    inventory.setItem(slot, null);
                }
            }
        }
        if (existingSlot == 8) {
            return;
        }

        ItemStack displaced = inventory.getItem(8);
        if (existingSlot >= 0) {
            inventory.setItem(existingSlot, displaced);
        } else if (displaced != null && displaced.getType() != Material.AIR) {
            Map<Integer, ItemStack> leftovers = inventory.addItem(displaced);
            for (ItemStack leftover : leftovers.values()) {
                player.getWorld().dropItemNaturally(player.getLocation(), leftover);
                player.sendMessage(ChatColor.YELLOW
                        + "Your 9th hotbar slot was reserved for the Navigator; the displaced item was dropped nearby.");
            }
        }

        ItemStack navigator = new ItemStack(Material.COMPASS);
        ItemMeta meta = navigator.getItemMeta();
        meta.setDisplayName(NAVIGATOR_NAME);
        meta.setLore(Collections.singletonList(ChatColor.GRAY + "Right-click to choose a destination."));
        navigator.setItemMeta(meta);
        inventory.setItem(8, navigator);
    }

    private boolean isNavigatorItem(ItemStack item) {
        if (item == null || item.getType() != Material.COMPASS || !item.hasItemMeta()) {
            return false;
        }
        ItemMeta meta = item.getItemMeta();
        return meta.hasDisplayName() && NAVIGATOR_NAME.equals(meta.getDisplayName());
    }

    @EventHandler
    public void requireTeleportRequestAcceptance(PlayerCommandPreprocessEvent event) {
        String[] parts = event.getMessage().substring(1).trim().split("\\s+");
        if (parts.length == 0 || parts[0].isEmpty()) {
            return;
        }

        String command = parts[0].toLowerCase();
        int namespace = command.indexOf(':');
        if (namespace >= 0) {
            command = command.substring(namespace + 1);
        }

        Player player = event.getPlayer();
        if (command.equals("home") && parts.length == 3 && parts[1].equalsIgnoreCase("set")) {
            event.setCancelled(true);
            if (parts[2].matches("[A-Za-z0-9_-]{1,32}")) {
                player.performCommand("sethome " + parts[2]);
            } else {
                player.sendMessage(ChatColor.RED + "Home names may contain letters, numbers, underscores, and hyphens.");
            }
        } else if (command.equals("tp") || command.equals("teleport")) {
            if (player.isOp() || player.hasPermission("xyloragamehub.tp.bypass")) {
                return;
            }
            event.setCancelled(true);
            sendTeleportRequest(player, parts);
        } else if (command.equals("tpaccept")) {
            TeleportRequest request = teleportRequests.get(player.getUniqueId());
            if (request != null && isMatchingRequest(player, request, parts)) {
                event.setCancelled(true);
                acceptTeleportRequest(player, request);
            }
        } else if (command.equals("tpdeny")) {
            TeleportRequest request = teleportRequests.get(player.getUniqueId());
            if (request != null && isMatchingRequest(player, request, parts)) {
                event.setCancelled(true);
                denyTeleportRequest(player, request);
            }
        }
    }

    private void sendTeleportRequest(Player requester, String[] parts) {
        if (parts.length != 2) {
            requester.sendMessage(ChatColor.YELLOW + "Use /tp <player> to request permission to teleport.");
            requester.sendMessage(ChatColor.GRAY + "The other player must accept with /tpaccept.");
            return;
        }

        Player target = findOnlinePlayer(parts[1]);
        if (target == null) {
            requester.sendMessage(ChatColor.RED + "That player is not online.");
            return;
        }
        if (target.equals(requester)) {
            requester.sendMessage(ChatColor.RED + "You cannot send a teleport request to yourself.");
            return;
        }

        long now = System.currentTimeMillis();
        Long lastRequest = lastTeleportRequest.get(requester.getUniqueId());
        if (lastRequest != null && now - lastRequest < 3000L) {
            requester.sendMessage(ChatColor.RED + "Please wait a moment before sending another request.");
            return;
        }

        TeleportRequest current = teleportRequests.get(target.getUniqueId());
        if (current != null && now < current.expiresAt) {
            requester.sendMessage(ChatColor.RED + target.getName() + " already has a pending teleport request.");
            return;
        }

        TeleportRequest request = new TeleportRequest(requester.getUniqueId(), now + TELEPORT_REQUEST_TIMEOUT_MILLIS);
        teleportRequests.put(target.getUniqueId(), request);
        lastTeleportRequest.put(requester.getUniqueId(), now);
        requester.sendMessage(ChatColor.GREEN + "Teleport request sent to " + target.getName() + ".");
        target.sendMessage(ChatColor.YELLOW + requester.getName() + " wants to teleport to you.");
        target.sendMessage(ChatColor.GRAY + "Use /tpaccept to allow it or /tpdeny to refuse. Request expires in 2 minutes.");
    }

    private boolean isMatchingRequest(Player target, TeleportRequest request, String[] parts) {
        if (parts.length == 1) {
            return true;
        }
        if (parts.length != 2) {
            return false;
        }
        Player requester = Bukkit.getPlayer(request.requester);
        return requester != null && requester.getName().equalsIgnoreCase(parts[1]);
    }

    private void acceptTeleportRequest(Player target, TeleportRequest request) {
        teleportRequests.remove(target.getUniqueId());
        if (System.currentTimeMillis() >= request.expiresAt) {
            target.sendMessage(ChatColor.RED + "That teleport request has expired.");
            return;
        }
        Player requester = Bukkit.getPlayer(request.requester);
        if (requester == null) {
            target.sendMessage(ChatColor.RED + "That player is no longer online.");
            return;
        }

        if (requester.teleport(target.getLocation())) {
            requester.sendMessage(ChatColor.GREEN + target.getName() + " accepted your teleport request.");
            target.sendMessage(ChatColor.GREEN + "Teleport request accepted.");
        } else {
            requester.sendMessage(ChatColor.RED + "Teleport failed. Please try again.");
            target.sendMessage(ChatColor.RED + "The teleport could not be completed.");
        }
    }

    private void denyTeleportRequest(Player target, TeleportRequest request) {
        teleportRequests.remove(target.getUniqueId());
        Player requester = Bukkit.getPlayer(request.requester);
        if (requester != null) {
            requester.sendMessage(ChatColor.RED + target.getName() + " denied your teleport request.");
        }
        target.sendMessage(ChatColor.GRAY + "Teleport request denied.");
    }

    private Player findOnlinePlayer(String name) {
        for (Player online : Bukkit.getOnlinePlayers()) {
            if (online.getName().equalsIgnoreCase(name)) {
                return online;
            }
        }
        return null;
    }

    @EventHandler
    public void onNpcClick(PlayerInteractEntityEvent event) {
        if (!(event.getRightClicked() instanceof Villager)
                || !isWorld(event.getRightClicked().getWorld(), LOBBY_NAME)) {
            return;
        }
        String name = event.getRightClicked().getCustomName();
        if (name == null || !name.startsWith("§")) {
            return;
        }

        event.setCancelled(true);
        Player player = event.getPlayer();
        if (name.contains("SURVIVAL")) {
            sendToSurvivalRtp(player, 64, 256);
        } else if (name.contains("ONEBLOCK")) {
            joinOneBlock(player);
        }
    }

    @EventHandler
    public void protectLobbyBreak(BlockBreakEvent event) {
        if (isWorld(event.getBlock().getWorld(), LOBBY_NAME)) {
            event.setCancelled(true);
        } else if (isWorld(event.getBlock().getWorld(), ONEBLOCK_NAME)) {
            handleOneBlockBreak(event);
        }
    }

    @EventHandler
    public void protectLobbyPlace(BlockPlaceEvent event) {
        if (isWorld(event.getBlock().getWorld(), LOBBY_NAME)) {
            event.setCancelled(true);
        } else if (isWorld(event.getBlock().getWorld(), ONEBLOCK_NAME)) {
            UUID owner = findIslandOwner(event.getBlock().getLocation());
            if (owner == null || !canManageIsland(owner, event.getPlayer().getUniqueId())
                    || event.getBlock().getY() <= SAFETY_FLOOR_Y
                    || event.getBlock().getType() == Material.BARRIER) {
                event.setCancelled(true);
                event.getPlayer().sendMessage(ChatColor.RED
                        + "Build on your island or an island whose owner accepted your request.");
            }
        }
    }

    @EventHandler
    public void keepOneBlockCoreStationary(BlockPhysicsEvent event) {
        if (isOneBlockCore(event.getBlock().getLocation())
                && isFallingBlockMaterial(event.getBlock().getType())) {
            event.setCancelled(true);
        }
    }

    @EventHandler
    public void keepOneBlockCoreStationary(EntityChangeBlockEvent event) {
        if (event.getEntity().getType() == EntityType.FALLING_BLOCK
                && isOneBlockCore(event.getBlock().getLocation())) {
            event.setCancelled(true);
        }
    }

    @EventHandler
    public void protectLobbyNpcs(EntityDamageEvent event) {
        if (isWorld(event.getEntity().getWorld(), LOBBY_NAME)) {
            event.setCancelled(true);
        }
    }

    @EventHandler
    public void preventLobbyMobs(EntitySpawnEvent event) {
        if (isWorld(event.getLocation().getWorld(), LOBBY_NAME)
                && event.getEntityType() != EntityType.VILLAGER) {
            event.setCancelled(true);
        }
    }

    @EventHandler
    public void onRespawn(PlayerRespawnEvent event) {
        Player player = event.getPlayer();
        if (oneBlockVoidDeaths.remove(player.getUniqueId())) {
            World oneBlock = Bukkit.getWorld(ONEBLOCK_NAME);
            if (oneBlock == null) {
                getLogger().severe("Could not respawn a OneBlock void-fall player: OneBlock world is unavailable.");
            } else {
                ensureIsland(player.getUniqueId());
                Location island = islandLocation(player.getUniqueId(), 0.0);
                int blockX = island.getBlockX();
                int blockZ = island.getBlockZ();
                oneBlock.getChunkAt(blockX >> 4, blockZ >> 4).load(true);
                ensureOneBlockBlock(player.getUniqueId());
                Block oneBlockBlock = oneBlock.getBlockAt(blockX, ISLAND_Y, blockZ);
                if (oneBlockBlock.getType() == Material.AIR || isLiquidMaterial(oneBlockBlock.getType())) {
                    oneBlockBlock.setType(savedOneBlockMaterial(player.getUniqueId()), false);
                }
                event.setRespawnLocation(new Location(oneBlock, blockX + 0.5,
                        ISLAND_Y + 2.0, blockZ + 0.5));
                getServer().getScheduler().runTaskLater(this, () -> {
                    if (!player.isOnline()) {
                        return;
                    }
                    player.setGameMode(GameMode.SURVIVAL);
                    ensureNavigatorItem(player);
                    player.sendMessage(ChatColor.GREEN
                            + "You fell into the void and respawned at your OneBlock island.");
                }, 1L);
                return;
            }
        }

        World lobby = Bukkit.getWorld(LOBBY_NAME);
        if (lobby == null) {
            getLogger().severe("Could not send a respawning player to the lobby: lobby world is unavailable.");
            return;
        }
        event.setRespawnLocation(new Location(lobby, 0.5, HUB_Y + 1, 5.5));
        getServer().getScheduler().runTaskLater(this, () -> {
            if (!player.isOnline()) {
                return;
            }
            player.setGameMode(GameMode.ADVENTURE);
            ensureNavigatorItem(player);
            player.sendMessage(ChatColor.GREEN
                    + "You respawned at the hub. Right-click your compass in slot 9 to choose a game mode.");
        }, 1L);
    }

    @EventHandler
    private void handleOneBlockBreak(BlockBreakEvent event) {
        Player player = event.getPlayer();
        Location block = event.getBlock().getLocation();
        UUID owner = findIslandOwner(block);
        if (owner == null || !canManageIsland(owner, player.getUniqueId())) {
            event.setCancelled(true);
            player.sendMessage(ChatColor.RED + "You need an accepted island invitation to build here.");
            return;
        }

        Location center = islandLocation(owner, 0.0);
        boolean isRegeneratingBlock = block.getBlockX() == center.getBlockX()
                && block.getBlockY() == ISLAND_Y
                && block.getBlockZ() == center.getBlockZ();
        if (!isRegeneratingBlock) {
            if (block.getBlockY() <= SAFETY_FLOOR_Y || event.getBlock().getType() == Material.BARRIER) {
                event.setCancelled(true);
            } else if (event.getBlock().getType() != Material.AIR) {
                event.setDropItems(true);
            }
            return;
        }

        if (event.getBlock().getType() == Material.AIR) {
            event.setCancelled(true);
            return;
        }

        Location blockLocation = event.getBlock().getLocation();
        if (!regeneratingBlocks.add(blockLocation)) {
            event.setCancelled(true);
            return;
        }

        event.setCancelled(true);
        Block oneBlock = event.getBlock();
        CollectionDrops.drop(oneBlock.getDrops(player.getInventory().getItemInMainHand()),
                player.getInventory(), oneBlock.getLocation().add(0.5, -2.0, 0.5));
        int breaks = getBreaks(owner) + 1;
        playerData.set(playerPath(owner, "breaks"), breaks);
        Material next = nextProgressBlock(breaks);
        playerData.set(playerPath(owner, "block-type"), next.name());
        dataDirty = true;
        oneBlock.setType(next, false);
        synchronizeOneBlockBreak(blockLocation);
        getServer().getScheduler().runTaskLater(this, () -> {
            synchronizeOneBlockBreak(blockLocation);
            regeneratingBlocks.remove(blockLocation);
        }, 1L);
        int previousLevel = getOneBlockLevelIndex(breaks - 1);
        int currentLevel = getOneBlockLevelIndex(breaks);
        if (currentLevel != previousLevel) {
            for (Player viewer : Bukkit.getOnlinePlayers()) {
                if (canManageIsland(owner, viewer.getUniqueId())) {
                    viewer.sendMessage(ChatColor.GREEN + "" + ChatColor.BOLD + "OneBlock level "
                            + (currentLevel + 1) + " unlocked: " + ONEBLOCK_LEVEL_NAMES[currentLevel] + "!");
                }
            }
        }
    }

    private void synchronizeOneBlockBreak(Location location) {
        World world = location.getWorld();
        BlockPosition position = new BlockPosition(
                location.getBlockX(), location.getBlockY(), location.getBlockZ());
        List<Player> nearbyPlayers = new ArrayList<>();
        for (Player online : Bukkit.getOnlinePlayers()) {
            if (online.getWorld() == world && online.getLocation().distanceSquared(location) <= 64.0 * 64.0) {
                nearbyPlayers.add(online);
            }
        }

        Block block = location.getBlock();
        for (Player viewer : nearbyPlayers) {
            CraftPlayer craftViewer = (CraftPlayer) viewer;
            for (Player miner : nearbyPlayers) {
                craftViewer.getHandle().playerConnection.sendPacket(
                        new PacketPlayOutBlockBreakAnimation(miner.getEntityId(), position, -1));
            }
            viewer.sendBlockChange(location, block.getType(), block.getData());
        }
    }

    private Material nextProgressBlock(int breaks) {
        int levelIndex = getOneBlockLevelIndex(breaks);
        int levelStart = ONEBLOCK_LEVEL_STARTS[levelIndex];
        Material[] blocks = ONEBLOCK_LEVEL_BLOCKS[levelIndex];
        int sequenceIndex = Math.max(0, breaks - levelStart - 1) % blocks.length;
        return blocks[sequenceIndex];
    }

    private int getOneBlockLevelIndex(int breaks) {
        int levelIndex = 0;
        for (int index = 1; index < ONEBLOCK_LEVEL_STARTS.length; index++) {
            if (breaks < ONEBLOCK_LEVEL_STARTS[index]) {
                break;
            }
            levelIndex = index;
        }
        return levelIndex;
    }

    private void joinOneBlock(Player player) {
        UUID uuid = player.getUniqueId();
        ensureIsland(uuid);
        ensureOneBlockBlock(uuid);
        if (player.teleport(islandLocation(uuid, 0.0))) {
            player.setGameMode(GameMode.SURVIVAL);
            ensureNavigatorItem(player);
            int level = getOneBlockLevelIndex(getBreaks(uuid));
            player.sendMessage(ChatColor.GREEN + "Welcome to OneBlock Level " + (level + 1) + ": "
                    + ONEBLOCK_LEVEL_NAMES[level] + ". Your progress bar is shown above.");
            player.sendMessage(ChatColor.GRAY
                    + "Right-click your compass in slot 9 to return to the hub or switch game modes.");
            player.sendMessage(ChatColor.GRAY + "Type /ob help for the list of OneBlock commands.");
        } else {
            player.sendMessage(ChatColor.RED + "Could not teleport you to OneBlock. Please try /ob join again.");
        }
    }

    private void requestIslandJoin(Player requester, String ownerName) {
        Player owner = findOnlinePlayer(ownerName);
        if (owner == null) {
            requester.sendMessage(ChatColor.RED + "That island owner must be online to receive a request.");
            return;
        }
        if (owner.equals(requester)) {
            requester.sendMessage(ChatColor.RED + "You already own your island.");
            return;
        }
        if (!hasIsland(owner.getUniqueId())) {
            requester.sendMessage(ChatColor.RED + owner.getName() + " has not created a OneBlock island yet.");
            return;
        }
        if (canManageIsland(owner.getUniqueId(), requester.getUniqueId())) {
            requester.sendMessage(ChatColor.YELLOW + "You already have access to that island.");
            visitIsland(requester, owner.getUniqueId());
            return;
        }

        IslandJoinRequest existing = islandJoinRequests.get(owner.getUniqueId());
        if (existing != null && System.currentTimeMillis() < existing.expiresAt) {
            requester.sendMessage(ChatColor.RED + owner.getName() + " already has a pending join request.");
            return;
        }
        islandJoinRequests.put(owner.getUniqueId(),
                new IslandJoinRequest(requester.getUniqueId(), System.currentTimeMillis()
                        + TELEPORT_REQUEST_TIMEOUT_MILLIS));
        requester.sendMessage(ChatColor.GREEN + "Join request sent to " + owner.getName() + ".");
        owner.sendMessage(ChatColor.GREEN + requester.getName() + " requested to join your OneBlock island.");
        owner.sendMessage(ChatColor.YELLOW + "Use /ob accept " + requester.getName()
                + " or /ob deny " + requester.getName() + ". The request expires in 2 minutes.");
    }

    private void inviteIslandMember(Player owner, String playerName) {
        UUID ownerId = owner.getUniqueId();
        if (!hasIsland(ownerId)) {
            owner.sendMessage(ChatColor.RED + "Use /ob join to create your island first.");
            return;
        }
        Player member = findOnlinePlayer(playerName);
        if (member == null) {
            owner.sendMessage(ChatColor.RED + "That player must be online to receive an island invite.");
            return;
        }
        if (member.equals(owner)) {
            owner.sendMessage(ChatColor.RED + "You already own this island.");
            return;
        }
        if (canManageIsland(ownerId, member.getUniqueId())) {
            owner.sendMessage(ChatColor.YELLOW + member.getName() + " already has access to your island.");
            return;
        }

        islandInvites.put(member.getUniqueId(), new IslandJoinRequest(ownerId,
                System.currentTimeMillis() + TELEPORT_REQUEST_TIMEOUT_MILLIS));
        owner.sendMessage(ChatColor.GREEN + "Invite sent to " + member.getName() + ".");
        member.sendMessage(ChatColor.GREEN + owner.getName() + " invited you to their OneBlock island.");
        member.sendMessage(ChatColor.YELLOW + "Type /ob invite accept to join, or /ob invite deny. Expires in 2 minutes.");
    }

    private void answerIslandInvite(Player member, boolean accept) {
        IslandJoinRequest invite = islandInvites.remove(member.getUniqueId());
        if (invite == null || System.currentTimeMillis() >= invite.expiresAt) {
            member.sendMessage(ChatColor.RED + "You have no pending island invite.");
            return;
        }
        Player owner = Bukkit.getPlayer(invite.requester);
        if (!accept) {
            member.sendMessage(ChatColor.GRAY + "Island invite declined.");
            if (owner != null) {
                owner.sendMessage(ChatColor.RED + member.getName() + " declined your island invite.");
            }
            return;
        }
        if (!hasIsland(invite.requester)) {
            member.sendMessage(ChatColor.RED + "That island no longer exists.");
            return;
        }
        playerData.set(playerPath(invite.requester, ISLAND_MEMBERS_KEY + "." + member.getUniqueId()), true);
        dataDirty = true;
        savePlayerData();
        if (owner != null) {
            owner.sendMessage(ChatColor.GREEN + member.getName() + " joined your island and can now build on it.");
            visitIsland(member, invite.requester);
        } else {
            member.sendMessage(ChatColor.GREEN + "You can now visit that island with /ob visit <owner> when they are online.");
        }
    }

    private void acceptIslandJoin(Player owner, String requesterName) {
        IslandJoinRequest request = islandJoinRequests.get(owner.getUniqueId());
        if (request == null) {
            owner.sendMessage(ChatColor.RED + "You have no pending island join request.");
            return;
        }
        Player requester = findOnlinePlayer(requesterName);
        if (requester == null || !request.requester.equals(requester.getUniqueId())) {
            owner.sendMessage(ChatColor.RED + "No pending request from that online player.");
            return;
        }
        islandJoinRequests.remove(owner.getUniqueId());
        if (System.currentTimeMillis() >= request.expiresAt) {
            owner.sendMessage(ChatColor.RED + "That island join request has expired.");
            requester.sendMessage(ChatColor.RED + "Your island join request expired.");
            return;
        }

        ensureIsland(owner.getUniqueId());
        playerData.set(playerPath(owner.getUniqueId(),
                ISLAND_MEMBERS_KEY + "." + requester.getUniqueId()), true);
        dataDirty = true;
        savePlayerData();
        owner.sendMessage(ChatColor.GREEN + requester.getName() + " can now build on your island.");
        requester.sendMessage(ChatColor.GREEN + owner.getName() + " accepted your island request.");
        visitIsland(requester, owner.getUniqueId());
    }

    private void denyIslandJoin(Player owner, String requesterName) {
        IslandJoinRequest request = islandJoinRequests.get(owner.getUniqueId());
        Player requester = findOnlinePlayer(requesterName);
        if (request == null || requester == null || !request.requester.equals(requester.getUniqueId())) {
            owner.sendMessage(ChatColor.RED + "No pending request from that online player.");
            return;
        }
        islandJoinRequests.remove(owner.getUniqueId());
        owner.sendMessage(ChatColor.GRAY + "Island request from " + requester.getName() + " denied.");
        requester.sendMessage(ChatColor.RED + owner.getName() + " denied your island request.");
    }

    private boolean isIslandOwner(Player player) {
        return hasIsland(player.getUniqueId());
    }

    private void startIslandReset(Player player) {
        if (!isIslandOwner(player)) {
            player.sendMessage(ChatColor.RED + "Only a OneBlock island owner can reset an island.");
            return;
        }
        islandResetConfirmations.put(player.getUniqueId(),
                new IslandResetConfirmation(System.currentTimeMillis()
                        + ISLAND_RESET_CONFIRMATION_TIMEOUT_MILLIS));
        player.sendMessage(ChatColor.RED + "" + ChatColor.BOLD
                + "This will clear your island's 33x33 build area and reset OneBlock progress.");
        player.sendMessage(ChatColor.YELLOW
                + "To confirm, type /ob reset confirm twice within 60 seconds.");
    }

    private void confirmIslandReset(Player player) {
        UUID owner = player.getUniqueId();
        IslandResetConfirmation confirmation = islandResetConfirmations.get(owner);
        if (confirmation == null || System.currentTimeMillis() >= confirmation.expiresAt) {
            islandResetConfirmations.remove(owner);
            player.sendMessage(ChatColor.RED + "No active reset confirmation. Start again with /ob reset.");
            return;
        }
        if (!isIslandOwner(player)) {
            islandResetConfirmations.remove(owner);
            player.sendMessage(ChatColor.RED + "Only a OneBlock island owner can reset an island.");
            return;
        }

        confirmation.confirmations++;
        if (confirmation.confirmations == 1) {
            player.sendMessage(ChatColor.RED + "First confirmation accepted. Type /ob reset confirm once more.");
            return;
        }

        islandResetConfirmations.remove(owner);
        resetOneBlockIsland(player);
    }

    private void resetOneBlockIsland(Player owner) {
        UUID uuid = owner.getUniqueId();
        Location center = islandLocation(uuid, 0.0);
        World world = center.getWorld();
        if (world == null) {
            owner.sendMessage(ChatColor.RED + "The OneBlock world is unavailable; your island was not changed.");
            return;
        }

        int centerX = center.getBlockX();
        int centerZ = center.getBlockZ();
        for (int chunkX = (centerX - 16) >> 4; chunkX <= (centerX + 16) >> 4; chunkX++) {
            for (int chunkZ = (centerZ - 16) >> 4; chunkZ <= (centerZ + 16) >> 4; chunkZ++) {
                world.getChunkAt(chunkX, chunkZ).load(true);
            }
        }
        for (int x = centerX - 16; x <= centerX + 16; x++) {
            for (int z = centerZ - 16; z <= centerZ + 16; z++) {
                for (int y = SAFETY_FLOOR_Y + 1; y <= ISLAND_Y + 32; y++) {
                    world.getBlockAt(x, y, z).setType(Material.AIR, false);
                }
            }
        }
        playerData.set(playerPath(uuid, "breaks"), 0);
        playerData.set(playerPath(uuid, "block-type"), Material.GRASS.name());
        playerData.set(playerPath(uuid, ONEBLOCK_PROGRESSION_KEY), 1);
        dataDirty = true;
        world.getBlockAt(centerX, ISLAND_Y, centerZ).setType(Material.GRASS, false);
        savePlayerData();
        updateOneBlockProgressBar(owner, uuid);
        owner.sendMessage(ChatColor.GREEN + "Your OneBlock island and progress have been reset.");
    }

    private void visitIsland(Player player, UUID owner) {
        ensureIsland(owner);
        if (!canManageIsland(owner, player.getUniqueId())) {
            player.sendMessage(ChatColor.RED + "You need the owner's approval before visiting this island.");
            return;
        }
        Location destination = islandLocation(owner, 2.5);
        if (player.teleport(destination)) {
            player.setGameMode(GameMode.SURVIVAL);
            ensureNavigatorItem(player);
            player.sendMessage(ChatColor.GRAY + "Type /ob help for the list of OneBlock commands.");
        } else {
            player.sendMessage(ChatColor.RED + "Could not teleport you to that island.");
        }
    }

    private void showIslandLevel(Player player, UUID owner) {
        if (!canManageIsland(owner, player.getUniqueId())) {
            player.sendMessage(ChatColor.RED + "You need the owner's approval to view that island.");
            return;
        }
        int blocks = countIslandBlocks(owner);
        int level = getIslandLevel(blocks);
        long nextLevelBlocks = 25L * level * level;
        int breaks = getBreaks(owner);
        int progressionLevel = getOneBlockLevelIndex(breaks);
        player.sendMessage(ChatColor.DARK_GREEN + "OneBlock phase: Level " + (progressionLevel + 1)
                + " - " + ONEBLOCK_LEVEL_NAMES[progressionLevel] + " | " + breaks + " blocks broken");
        player.sendMessage(ChatColor.DARK_GREEN + "Island level: " + ChatColor.GREEN + level
                + ChatColor.GRAY + " | Counted blocks: " + ChatColor.WHITE + blocks);
        if (level < 100) {
            player.sendMessage(ChatColor.GRAY + "Build " + Math.max(0, nextLevelBlocks - blocks)
                    + " more blocks in the island's central build area for level " + (level + 1) + ".");
        } else {
            player.sendMessage(ChatColor.GREEN + "Your island has reached the level cap.");
        }
    }

    private void leaveOneBlock(Player player) {
        sendToLobby(player);
    }

    private void sendToLobby(Player player) {
        World lobby = Bukkit.getWorld(LOBBY_NAME);
        if (lobby == null) {
            player.sendMessage(ChatColor.RED + "The spawn island is unavailable. Please contact an administrator.");
            return;
        }
        if (player.teleport(new Location(lobby, 0.5, HUB_Y + 1, 5.5))) {
            player.setGameMode(GameMode.ADVENTURE);
            ensureNavigatorItem(player);
        } else {
            player.sendMessage(ChatColor.RED + "Could not return you to the spawn hub.");
        }
    }

    private void sendToSurvival(Player player) {
        World survival = Bukkit.getWorld("world");
        if (survival == null) {
            player.sendMessage(ChatColor.RED + "The Survival world is unavailable. Please contact an administrator.");
            return;
        }
        Location spawn = survival.getSpawnLocation();
        int safeY = survival.getHighestBlockYAt(spawn.getBlockX(), spawn.getBlockZ()) + 1;
        if (safeY < 2) {
            safeY = spawn.getBlockY();
        }
        if (player.teleport(new Location(survival, spawn.getBlockX() + 0.5, safeY, spawn.getBlockZ() + 0.5,
                spawn.getYaw(), spawn.getPitch()))) {
            player.setGameMode(GameMode.SURVIVAL);
            ensureNavigatorItem(player);
            player.sendMessage(ChatColor.GREEN
                    + "Right-click your compass in slot 9 to return to the hub or switch game modes.");
        } else {
            player.sendMessage(ChatColor.RED + "Could not teleport you to Survival.");
        }
    }

    private void sendToSurvivalRtp(Player player, int minimumRadius, int maximumRadius) {
        World survival = Bukkit.getWorld("world");
        if (survival == null) {
            player.sendMessage(ChatColor.RED + "The Survival world is unavailable. Please contact an administrator.");
            return;
        }
        Location destination = findSafeRandomLocation(survival, survival.getSpawnLocation(),
                minimumRadius, maximumRadius);
        if (destination == null) {
            player.sendMessage(ChatColor.RED + "Could not find a safe random Survival location. Please try again.");
            return;
        }
        if (player.teleport(destination)) {
            player.setGameMode(GameMode.SURVIVAL);
            ensureNavigatorItem(player);
            player.sendMessage(ChatColor.GREEN
                    + "Right-click your compass in slot 9 to return to the hub or switch game modes.");
        } else {
            player.sendMessage(ChatColor.RED + "Could not teleport you to Survival.");
        }
    }

    private Location findSafeRandomLocation(World world, Location center, int minimumRadius, int maximumRadius) {
        ThreadLocalRandom random = ThreadLocalRandom.current();
        for (int attempt = 0; attempt < RTP_MAX_ATTEMPTS; attempt++) {
            double angle = random.nextDouble() * Math.PI * 2.0;
            double radius = Math.sqrt(random.nextDouble(
                    (double) minimumRadius * minimumRadius,
                    (double) maximumRadius * maximumRadius));
            int x = center.getBlockX() + (int) Math.round(Math.cos(angle) * radius);
            int z = center.getBlockZ() + (int) Math.round(Math.sin(angle) * radius);
            Location candidate = new Location(world, x + 0.5, 0.0, z + 0.5);
            if (!world.getWorldBorder().isInside(candidate)) {
                continue;
            }

            Location safe = findSafeSurfaceLocation(world, x, z, center.getYaw(), center.getPitch());
            if (safe != null) {
                return safe;
            }
        }

        int fallbackRadius = Math.min(maximumRadius, 256);
        for (int radius = minimumRadius; radius <= fallbackRadius; radius += 24) {
            for (int direction = 0; direction < 8; direction++) {
                double angle = Math.PI * 2.0 * direction / 8.0;
                int x = center.getBlockX() + (int) Math.round(Math.cos(angle) * radius);
                int z = center.getBlockZ() + (int) Math.round(Math.sin(angle) * radius);
                Location safe = findSafeSurfaceLocation(world, x, z, center.getYaw(), center.getPitch());
                if (safe != null) {
                    return safe;
                }
            }
        }
        for (int radius = 0; radius < minimumRadius; radius += 8) {
            for (int direction = 0; direction < 16; direction++) {
                double angle = Math.PI * 2.0 * direction / 16.0;
                int x = center.getBlockX() + (int) Math.round(Math.cos(angle) * radius);
                int z = center.getBlockZ() + (int) Math.round(Math.sin(angle) * radius);
                Location safe = findSafeSurfaceLocation(world, x, z, center.getYaw(), center.getPitch());
                if (safe != null) {
                    return safe;
                }
            }
        }

        getLogger().warning("No safe Survival location found near " + center.getBlockX() + ", "
                + center.getBlockZ() + " in world " + world.getName() + ".");
        return null;
    }

    private Location findSafeSurfaceLocation(World world, int x, int z, float yaw, float pitch) {
        Location candidate = new Location(world, x + 0.5, 0.0, z + 0.5);
        if (!world.getWorldBorder().isInside(candidate)) {
            return null;
        }
        world.getChunkAt(x >> 4, z >> 4).load(true);
        int highestY = Math.min(world.getHighestBlockYAt(x, z), world.getMaxHeight() - 3);
        for (int groundY = highestY; groundY >= Math.max(1, highestY - 32); groundY--) {
            Material ground = world.getBlockAt(x, groundY, z).getType();
            if (!ground.isSolid() || isLiquidMaterial(ground) || ground == Material.LEAVES
                    || ground == Material.LEAVES_2 || ground == Material.CACTUS
                    || ground == Material.FIRE) {
                continue;
            }
            Material feet = world.getBlockAt(x, groundY + 1, z).getType();
            Material head = world.getBlockAt(x, groundY + 2, z).getType();
            if (isSafeBodyBlock(feet) && isSafeBodyBlock(head)) {
                return new Location(world, x + 0.5, groundY + 1.0, z + 0.5, yaw, pitch);
            }
        }
        return null;
    }

    private boolean isSafeBodyBlock(Material material) {
        return !material.isSolid() && !isLiquidMaterial(material)
                && material != Material.FIRE && material != Material.CACTUS;
    }

    private boolean isLiquidMaterial(Material material) {
        return material == Material.WATER || material == Material.STATIONARY_WATER
                || material == Material.LAVA || material == Material.STATIONARY_LAVA;
    }

    private void ensureIsland(UUID uuid) {
        String idPath = playerPath(uuid, "island");
        if (!playerData.contains(idPath)) {
            playerData.set(idPath, playerData.getInt("next-island-id", 0));
            playerData.set("next-island-id", playerData.getInt("next-island-id", 0) + 1);
            playerData.set(playerPath(uuid, "breaks"), 0);
            playerData.set(playerPath(uuid, "created"), false);
            playerData.set(playerPath(uuid, "block-type"), Material.GRASS.name());
            playerData.set(playerPath(uuid, ONEBLOCK_PROGRESSION_KEY), 1);
            dataDirty = true;
        }
        updateIslandIndex(uuid);
        if (!playerData.getBoolean(playerPath(uuid, "created"), false)) {
            createOneBlockIsland(uuid);
            playerData.set(playerPath(uuid, "created"), true);
            dataDirty = true;
        } else if (playerData.getInt(playerPath(uuid, ONEBLOCK_LAYOUT_KEY), 0) < 2) {
            createOneBlockIsland(uuid);
            dataDirty = true;
        }
        playerData.set(playerPath(uuid, ONEBLOCK_LAYOUT_KEY), 2);
        World world = Bukkit.getWorld(ONEBLOCK_NAME);
        Location center = islandLocation(uuid, 0.0);
        world.getChunkAt(center.getBlockX() >> 4, center.getBlockZ() >> 4).load(true);
        savePlayerData();
    }

    private void createOneBlockIsland(UUID uuid) {
        World world = Bukkit.getWorld(ONEBLOCK_NAME);
        if (world == null) {
            throw new IllegalStateException("OneBlock world is unavailable.");
        }
        Location center = islandLocation(uuid, 0.0);
        int centerX = center.getBlockX();
        int centerZ = center.getBlockZ();
        for (int x = -9; x <= 9; x++) {
            for (int z = -9; z <= 9; z++) {
                for (int y = SAFETY_FLOOR_Y - 1; y <= ISLAND_Y + 8; y++) {
                    setBlock(world, centerX + x, y, centerZ + z, Material.AIR);
                }
            }
        }
        Material current = savedOneBlockMaterial(uuid);
        setBlock(world, centerX, ISLAND_Y, centerZ, current);
        playerData.set(playerPath(uuid, "block-type"), current.name());
    }

    private void migrateExistingOneBlockIslands(World world) {
        org.bukkit.configuration.ConfigurationSection players = playerData.getConfigurationSection("players");
        if (players == null) {
            return;
        }
        for (String id : players.getKeys(false)) {
            String createdPath = "players." + id + ".created";
            if (!playerData.getBoolean(createdPath, false)
                    || playerData.getInt("players." + id + "." + ONEBLOCK_LAYOUT_KEY, 0) >= 2) {
                continue;
            }
            try {
                UUID uuid = UUID.fromString(id);
                createOneBlockIsland(uuid);
                playerData.set("players." + id + "." + ONEBLOCK_LAYOUT_KEY, 2);
                dataDirty = true;
            } catch (IllegalArgumentException exception) {
                getLogger().warning("Skipping invalid OneBlock player ID in players.yml: " + id);
            }
        }
        savePlayerData();
    }

    private void migrateOneBlockProgression() {
        org.bukkit.configuration.ConfigurationSection players = playerData.getConfigurationSection("players");
        if (players == null) {
            return;
        }
        for (String id : players.getKeys(false)) {
            String path = "players." + id;
            if (!playerData.getBoolean(path + ".created", false)
                    || playerData.getInt(path + "." + ONEBLOCK_PROGRESSION_KEY, 0) >= 1) {
                continue;
            }
            int breaks = playerData.getInt(path + ".breaks", 0);
            Material orderedBlock = breaks == 0 ? Material.GRASS : nextProgressBlock(breaks);
            playerData.set(path + ".block-type", orderedBlock.name());
            playerData.set(path + "." + ONEBLOCK_PROGRESSION_KEY, 1);
            dataDirty = true;
        }
        savePlayerData();
    }

    private void migrateOneBlockVoidFloor() {
        org.bukkit.configuration.ConfigurationSection players = playerData.getConfigurationSection("players");
        if (players == null) {
            return;
        }
        World world = Bukkit.getWorld(ONEBLOCK_NAME);
        if (world == null) {
            throw new IllegalStateException("OneBlock world is unavailable while removing old safety floors.");
        }
        for (String id : players.getKeys(false)) {
            String path = "players." + id;
            if (!playerData.getBoolean(path + ".created", false)
                    || playerData.getInt(path + "." + ONEBLOCK_VOID_FALL_KEY, 0) >= 1) {
                continue;
            }
            int islandId = playerData.getInt(path + ".island", -1);
            if (islandId < 0) {
                continue;
            }
            int centerX = (islandId % ISLANDS_PER_ROW) * ISLAND_SPACING;
            int centerZ = (islandId / ISLANDS_PER_ROW) * ISLAND_SPACING;
            world.getChunkAt(centerX >> 4, centerZ >> 4).load(true);
            for (int x = centerX - 4; x <= centerX + 4; x++) {
                for (int z = centerZ - 4; z <= centerZ + 4; z++) {
                    Block floor = world.getBlockAt(x, SAFETY_FLOOR_Y, z);
                    if (floor.getType() == Material.BARRIER) {
                        floor.setType(Material.AIR, false);
                    }
                }
            }
            playerData.set(path + "." + ONEBLOCK_VOID_FALL_KEY, 1);
            dataDirty = true;
        }
        savePlayerData();
    }

    private void migrateOneBlockCoreBlocks() {
        org.bukkit.configuration.ConfigurationSection players = playerData.getConfigurationSection("players");
        if (players == null) {
            return;
        }
        for (String id : players.getKeys(false)) {
            String path = "players." + id;
            if (!playerData.getBoolean(path + ".created", false)
                    || !playerData.contains(path + ".island")
                    || playerData.getInt(path + "." + ONEBLOCK_STABLE_BLOCKS_KEY, 0) >= 1) {
                continue;
            }
            try {
                UUID uuid = UUID.fromString(id);
                ensureOneBlockBlock(uuid);
                playerData.set(path + "." + ONEBLOCK_STABLE_BLOCKS_KEY, 1);
                dataDirty = true;
            } catch (IllegalArgumentException exception) {
                getLogger().warning("Skipping invalid OneBlock player ID in players.yml: " + id);
            }
        }
        savePlayerData();
    }

    private void ensureOneBlockBlock(UUID uuid) {
        Location center = islandLocation(uuid, 0.0);
        World world = center.getWorld();
        if (world == null) {
            return;
        }
        world.getChunkAt(center.getBlockX() >> 4, center.getBlockZ() >> 4).load(true);
        Block block = world.getBlockAt(center);
        Material current = savedOneBlockMaterial(uuid);
        if (block.getType() == current) {
            return;
        }
        setBlock(world, center.getBlockX(), ISLAND_Y, center.getBlockZ(), current);
        playerData.set(playerPath(uuid, "block-type"), current.name());
        dataDirty = true;
    }

    private Material savedOneBlockMaterial(UUID uuid) {
        String saved = playerData.getString(playerPath(uuid, "block-type"), null);
        Material material = saved == null ? null : Material.getMaterial(saved);
        if (material == null || material == Material.AIR) {
            int breaks = getBreaks(uuid);
            return breaks == 0 ? Material.GRASS : nextProgressBlock(breaks);
        }
        return material;
    }

    private boolean isOneBlockCore(Location location) {
        if (!isWorld(location.getWorld(), ONEBLOCK_NAME)) {
            return false;
        }
        UUID owner = findIslandOwner(location);
        if (owner == null) {
            return false;
        }
        Location center = islandLocation(owner, 0.0);
        return location.getBlockX() == center.getBlockX()
                && location.getBlockZ() == center.getBlockZ()
                && location.getBlockY() == ISLAND_Y;
    }

    private boolean isFallingBlockMaterial(Material material) {
        return material == Material.SAND || material == Material.GRAVEL
                || material == Material.ANVIL || material == Material.DRAGON_EGG;
    }

    private Location islandLocation(UUID uuid, double zOffset) {
        int id = playerData.getInt(playerPath(uuid, "island"), -1);
        if (id < 0) {
            throw new IllegalStateException("Player has no OneBlock island.");
        }
        int x = (id % ISLANDS_PER_ROW) * ISLAND_SPACING;
        int z = (id / ISLANDS_PER_ROW) * ISLAND_SPACING;
        World world = Bukkit.getWorld(ONEBLOCK_NAME);
        if (world == null) {
            throw new IllegalStateException("OneBlock world is unavailable.");
        }
        return new Location(world, x + 0.5, ISLAND_Y + 1.0, z + zOffset);
    }

    private UUID findIslandOwner(Location location) {
        if (!isWorld(location.getWorld(), ONEBLOCK_NAME)) {
            return null;
        }
        int gridX = (int) Math.round(location.getBlockX() / (double) ISLAND_SPACING);
        int gridZ = (int) Math.round(location.getBlockZ() / (double) ISLAND_SPACING);
        int islandId = gridX + gridZ * ISLANDS_PER_ROW;
        UUID owner = islandOwners.get(islandId);
        if (owner == null) {
            return null;
        }
        Location center = islandLocation(owner, 0.0);
        if (Math.abs(location.getBlockX() - center.getBlockX()) > 96
                || Math.abs(location.getBlockZ() - center.getBlockZ()) > 96
                || location.getBlockY() < 1
                || location.getBlockY() > 250) {
            return null;
        }
        return owner;
    }

    private boolean canManageIsland(UUID owner, UUID player) {
        return owner.equals(player)
                || playerData.getBoolean(playerPath(owner, ISLAND_MEMBERS_KEY + "." + player), false);
    }

    private boolean hasIsland(UUID uuid) {
        return playerData.contains(playerPath(uuid, "island"));
    }

    private void updateIslandIndex(UUID uuid) {
        int islandId = playerData.getInt(playerPath(uuid, "island"), -1);
        if (islandId >= 0) {
            islandOwners.put(islandId, uuid);
        }
    }

    private int countIslandBlocks(UUID owner) {
        Location center = islandLocation(owner, 0.0);
        World world = center.getWorld();
        int centerX = center.getBlockX();
        int centerZ = center.getBlockZ();
        int radius = 16;
        for (int chunkX = (centerX - radius) >> 4; chunkX <= (centerX + radius) >> 4; chunkX++) {
            for (int chunkZ = (centerZ - radius) >> 4; chunkZ <= (centerZ + radius) >> 4; chunkZ++) {
                world.getChunkAt(chunkX, chunkZ).load(true);
            }
        }
        int count = 0;
        for (int x = centerX - radius; x <= centerX + radius; x++) {
            for (int z = centerZ - radius; z <= centerZ + radius; z++) {
                for (int y = SAFETY_FLOOR_Y + 1; y <= ISLAND_Y + 32; y++) {
                    Material material = world.getBlockAt(x, y, z).getType();
                    if (material != Material.AIR && material != Material.BARRIER
                            && material != Material.WATER && material != Material.STATIONARY_WATER
                            && material != Material.LAVA && material != Material.STATIONARY_LAVA) {
                        count++;
                    }
                }
            }
        }
        return count;
    }

    private int getIslandLevel(int blockCount) {
        int level = 1;
        while (blockCount >= 25 * level * level && level < 100) {
            level++;
        }
        return level;
    }

    private int getBreaks(UUID uuid) {
        return playerData.getInt(playerPath(uuid, "breaks"), 0);
    }

    private String playerPath(UUID uuid, String key) {
        return "players." + uuid.toString() + "." + key;
    }

    private boolean isWorld(World world, String name) {
        return world != null && name.equals(world.getName());
    }

    private void savePlayerData() {
        if (!dataDirty) {
            return;
        }
        try {
            playerData.save(playerDataFile);
            dataDirty = false;
        } catch (IOException exception) {
            getLogger().severe("Could not save OneBlock player data: " + exception.getMessage());
        }
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (command.getName().equalsIgnoreCase("rtp")) {
            if (!(sender instanceof Player)) {
                sender.sendMessage("This command can only be used by a player.");
                return true;
            }
            Player player = (Player) sender;
            if (args.length != 0) {
                player.sendMessage(ChatColor.YELLOW + "Use /rtp.");
                return true;
            }
            sendToSurvivalRtp(player, 64, RTP_RADIUS);
            return true;
        }
        if (command.getName().equalsIgnoreCase("hub")) {
            if (!(sender instanceof Player)) {
                sender.sendMessage("This command can only be used by a player.");
                return true;
            }
            if (args.length != 0) {
                sender.sendMessage(ChatColor.YELLOW + "Use /hub.");
                return true;
            }
            sendToLobby((Player) sender);
            return true;
        }
        if (!command.getName().equalsIgnoreCase("ob")) {
            return false;
        }
        if (!(sender instanceof Player)) {
            sender.sendMessage("This command can only be used by a player.");
            return true;
        }
        Player player = (Player) sender;
        if (args.length == 0 || args[0].equalsIgnoreCase("join")) {
            joinOneBlock(player);
        } else if (args[0].equalsIgnoreCase("home") && args.length == 1) {
            joinOneBlock(player);
        } else if (args[0].equalsIgnoreCase("help") && args.length == 1) {
            sendOneBlockHelp(player);
        } else if (args[0].equalsIgnoreCase("request") && args.length == 2) {
            requestIslandJoin(player, args[1]);
        } else if (args[0].equalsIgnoreCase("invite") && args.length == 2
                && (args[1].equalsIgnoreCase("accept") || args[1].equalsIgnoreCase("deny"))) {
            answerIslandInvite(player, args[1].equalsIgnoreCase("accept"));
        } else if (args[0].equalsIgnoreCase("invite") && args.length == 2) {
            inviteIslandMember(player, args[1]);
        } else if (args[0].equalsIgnoreCase("accept") && args.length == 2) {
            acceptIslandJoin(player, args[1]);
        } else if (args[0].equalsIgnoreCase("deny") && args.length == 2) {
            denyIslandJoin(player, args[1]);
        } else if (args[0].equalsIgnoreCase("visit") && args.length == 2) {
            Player owner = findOnlinePlayer(args[1]);
            if (owner == null || !hasIsland(owner.getUniqueId())) {
                player.sendMessage(ChatColor.RED + "That island owner must be online and have an island.");
            } else {
                visitIsland(player, owner.getUniqueId());
            }
        } else if (args[0].equalsIgnoreCase("kick") && args.length == 2) {
            Player member = findOnlinePlayer(args[1]);
            if (!isIslandOwner(player)) {
                player.sendMessage(ChatColor.RED + "Only a OneBlock island owner can kick members.");
            } else if (member == null || member.equals(player)) {
                player.sendMessage(ChatColor.RED + "That online player is not a member of your island.");
            } else if (!playerData.getBoolean(playerPath(player.getUniqueId(),
                    ISLAND_MEMBERS_KEY + "." + member.getUniqueId()), false)) {
                player.sendMessage(ChatColor.RED + "That online player is not a member of your island.");
            } else {
                playerData.set(playerPath(player.getUniqueId(),
                        ISLAND_MEMBERS_KEY + "." + member.getUniqueId()), false);
                dataDirty = true;
                savePlayerData();
                player.sendMessage(ChatColor.YELLOW + member.getName() + " no longer has access to your island.");
                member.sendMessage(ChatColor.RED + "Your access to " + player.getName() + "'s island was removed.");
                if (isWorld(member.getWorld(), ONEBLOCK_NAME)) {
                    sendToLobby(member);
                }
            }
        } else if (args[0].equalsIgnoreCase("reset") && args.length == 1) {
            startIslandReset(player);
        } else if (args[0].equalsIgnoreCase("reset") && args.length == 2
                && args[1].equalsIgnoreCase("confirm")) {
            confirmIslandReset(player);
        } else if (args[0].equalsIgnoreCase("reset")) {
            islandResetConfirmations.remove(player.getUniqueId());
            player.sendMessage(ChatColor.YELLOW + "Reset cancelled. Start again with /ob reset.");
        } else if (args[0].equalsIgnoreCase("level") && args.length <= 2) {
            UUID owner = isWorld(player.getWorld(), ONEBLOCK_NAME)
                    ? findIslandOwner(player.getLocation()) : null;
            if (owner == null) {
                owner = player.getUniqueId();
            }
            if (args.length == 2) {
                Player target = findOnlinePlayer(args[1]);
                if (target == null || !hasIsland(target.getUniqueId())) {
                    player.sendMessage(ChatColor.RED + "That island owner must be online and have an island.");
                    return true;
                }
                owner = target.getUniqueId();
            }
            if (hasIsland(owner)) {
                showIslandLevel(player, owner);
            } else {
                player.sendMessage(ChatColor.RED + "Use /ob join to create your island first.");
            }
        } else if (args[0].equalsIgnoreCase("leave")) {
            leaveOneBlock(player);
        } else {
            sendOneBlockHelp(player);
        }
        return true;
    }

    private void sendOneBlockHelp(Player player) {
        player.sendMessage(ChatColor.DARK_GREEN + "" + ChatColor.BOLD + "OneBlock commands:");
        player.sendMessage(ChatColor.YELLOW + "/ob join, /ob home, /ob leave, /ob level [owner]");
        player.sendMessage(ChatColor.YELLOW + "/ob invite <player>, /ob kick <member>, /ob reset");
        player.sendMessage(ChatColor.YELLOW + "/ob request <owner>, /ob accept <player>, /ob deny <player>");
        player.sendMessage(ChatColor.YELLOW + "/ob visit <owner>");
        player.sendMessage(ChatColor.GRAY + "Island reset requires two /ob reset confirm commands.");
    }

    private static final class IslandJoinRequest {
        private final UUID requester;
        private final long expiresAt;

        private IslandJoinRequest(UUID requester, long expiresAt) {
            this.requester = requester;
            this.expiresAt = expiresAt;
        }
    }

    private static final class TeleportRequest {
        private final UUID requester;
        private final long expiresAt;

        private TeleportRequest(UUID requester, long expiresAt) {
            this.requester = requester;
            this.expiresAt = expiresAt;
        }
    }

    private static final class IslandResetConfirmation {
        private final long expiresAt;
        private int confirmations;

        private IslandResetConfirmation(long expiresAt) {
            this.expiresAt = expiresAt;
        }
    }

    private static final class CollectionDrops {
        private CollectionDrops() {
        }

        private static void drop(Iterable<ItemStack> drops, org.bukkit.inventory.PlayerInventory inventory,
                Location location) {
            for (ItemStack drop : drops) {
                if (drop != null && drop.getType() != Material.AIR) {
                    Map<Integer, ItemStack> remaining = inventory.addItem(drop);
                    for (ItemStack leftover : remaining.values()) {
                        location.getWorld().dropItemNaturally(location, leftover);
                    }
                }
            }
        }
    }

    private static final class VoidGenerator extends org.bukkit.generator.ChunkGenerator {
        @Override
        public ChunkData generateChunkData(World world, Random random, int x, int z, BiomeGrid biome) {
            return createChunkData(world);
        }

        @Override
        public List<org.bukkit.generator.BlockPopulator> getDefaultPopulators(World world) {
            return Collections.emptyList();
        }

        @Override
        public Location getFixedSpawnLocation(World world, Random random) {
            return new Location(world, 0.5, HUB_Y + 1, 5.5);
        }
    }
}
