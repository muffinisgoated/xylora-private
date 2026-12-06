package wtf.xylora.gamehub;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.ConcurrentHashMap;
import org.bukkit.Bukkit;
import org.bukkit.Color;
import org.bukkit.ChatColor;
import org.bukkit.Chunk;
import org.bukkit.GameMode;
import org.bukkit.GameRule;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.Particle;
import org.bukkit.World;
import org.bukkit.WorldCreator;
import org.bukkit.block.BlockFace;
import org.bukkit.boss.BarColor;
import org.bukkit.boss.BarStyle;
import org.bukkit.boss.BossBar;
import org.bukkit.block.Block;
import org.bukkit.block.Chest;
import org.bukkit.block.data.BlockData;
import org.bukkit.block.data.MultipleFacing;
import org.bukkit.block.data.Orientable;
import org.bukkit.block.data.type.Leaves;
import org.bukkit.block.data.type.Slab;
import org.bukkit.block.data.type.Stairs;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.ArmorStand;
import org.bukkit.entity.Entity;
import org.bukkit.entity.EntityType;
import org.bukkit.entity.Player;
import org.bukkit.entity.Projectile;
import org.bukkit.entity.Mannequin;
import org.bukkit.entity.Villager;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPhysicsEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.entity.EntityChangeBlockEvent;
import org.bukkit.event.entity.EntityDamageEvent;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.EntitySpawnEvent;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerKickEvent;
import org.bukkit.event.player.PlayerMoveEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerRespawnEvent;
import org.bukkit.event.player.AsyncPlayerChatEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.LeatherArmorMeta;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.potion.PotionEffect;

public final class XyloraGameHub extends JavaPlugin implements Listener {
    private static final HttpClient PASSWORD_RESET_HTTP = HttpClient.newHttpClient();
    private SkinSystem skins;
    private PropHunt propHunt;
    private final Map<UUID, Long> lastActive = new ConcurrentHashMap<>();
    private long auraTick;
    private static final String LOBBY_NAME = "xylora_lobby";
    private static final String ONEBLOCK_NAME = "xylora_oneblock";
    private static final String SURVIVAL_NAME = "world";
    private static final String ONEBLOCK_LAYOUT_KEY = "layout-version";
    private static final String ONEBLOCK_PROGRESSION_KEY = "progression-version";
    private static final String ONEBLOCK_VOID_FALL_KEY = "void-fall-version";
    private static final String ONEBLOCK_STABLE_BLOCKS_KEY = "stable-blocks-version";
    private static final String ONEBLOCK_CHEST_LOOT_KEY = "chest-loot-version";
    private static final int ONEBLOCK_STABLE_BLOCKS_VERSION = 2;
    private static final String ISLAND_MEMBERS_KEY = "members";
    private static final String SURVIVAL_NPC_NAME = "§2§lSURVIVAL";
    private static final String ONEBLOCK_NPC_NAME = "§2§lONEBLOCK";
    private static final String PROPHUNT_NPC_NAME = "§e§lPROP HUNT";
    private static final String PVP_NPC_NAME = "§c§lPVP";
    private static final String DUELS_NPC_NAME = "§6§lDUELS";
    private static final double LOBBY_SPAWN_X = 17.484;
    private static final double LOBBY_SPAWN_Y = 55.0;
    private static final double LOBBY_SPAWN_Z = -2.153;
    private static final String LEGACY_NAVIGATOR_NAME = ChatColor.AQUA + "" + ChatColor.BOLD + "Xylora Navigator";
    private static final int[] ONEBLOCK_LEVEL_STARTS = {
        0, 12, 25, 38, 50, 75, 100, 125, 150, 188, 225, 263, 300, 350, 400, 450, 500, 575, 650
    };
    private static final String[] ONEBLOCK_LEVEL_NAMES = {
        "Starter Meadow", "Meadow Fields", "Forest", "Woodland Edge", "Stone Age",
        "Rocky Foothills", "Coal Mines", "Copper Veins", "Ironworks", "Deep Ironworks",
        "Ore Veins", "Lapis Caverns", "Diamond Cavern", "Diamond Depths", "Nether",
        "Nether Wastes", "Obsidian Depths", "Obsidian Ruins", "The End"
    };
    private static final Material[][] ONEBLOCK_LEVEL_BLOCKS = {
        {Material.DIRT, Material.GRASS_BLOCK, Material.COARSE_DIRT, Material.OAK_LOG, Material.OAK_LEAVES, Material.MOSS_BLOCK},
        {Material.DIRT, Material.GRASS_BLOCK, Material.OAK_LOG, Material.BIRCH_LOG, Material.OAK_LEAVES, Material.MOSS_BLOCK, Material.COBBLESTONE},
        {Material.OAK_LOG, Material.OAK_LEAVES, Material.BIRCH_LOG, Material.SPRUCE_LOG, Material.DIRT, Material.GRASS_BLOCK, Material.MOSS_BLOCK, Material.COBBLESTONE},
        {Material.OAK_LOG, Material.BIRCH_LOG, Material.SPRUCE_LOG, Material.OAK_LEAVES, Material.BIRCH_LEAVES, Material.ROOTED_DIRT, Material.STONE, Material.COBBLESTONE},
        {Material.STONE, Material.COBBLESTONE, Material.ANDESITE, Material.GRANITE, Material.DIORITE, Material.TUFF, Material.CLAY, Material.SANDSTONE},
        {Material.STONE, Material.COBBLESTONE, Material.TUFF, Material.GRAVEL, Material.COAL_ORE, Material.COPPER_ORE, Material.CLAY, Material.DRIPSTONE_BLOCK},
        {Material.STONE, Material.COAL_ORE, Material.COBBLESTONE, Material.TUFF, Material.DRIPSTONE_BLOCK, Material.COPPER_ORE, Material.GRAVEL},
        {Material.COAL_ORE, Material.COPPER_ORE, Material.IRON_ORE, Material.STONE, Material.TUFF, Material.DEEPSLATE, Material.COBBLED_DEEPSLATE},
        {Material.IRON_ORE, Material.COAL_ORE, Material.STONE, Material.COPPER_ORE, Material.GRAVEL, Material.TUFF, Material.DEEPSLATE},
        {Material.IRON_ORE, Material.COPPER_ORE, Material.COAL_ORE, Material.ANDESITE, Material.DEEPSLATE, Material.REDSTONE_ORE, Material.COBBLED_DEEPSLATE},
        {Material.REDSTONE_ORE, Material.LAPIS_ORE, Material.GOLD_ORE, Material.IRON_ORE, Material.COAL_ORE, Material.COPPER_ORE, Material.DEEPSLATE},
        {Material.REDSTONE_ORE, Material.LAPIS_ORE, Material.GOLD_ORE, Material.IRON_ORE, Material.DIAMOND_ORE, Material.DEEPSLATE, Material.COBBLED_DEEPSLATE},
        {Material.DIAMOND_ORE, Material.EMERALD_ORE, Material.GOLD_ORE, Material.IRON_ORE, Material.REDSTONE_ORE, Material.LAPIS_ORE, Material.CALCITE, Material.DEEPSLATE},
        {Material.DIAMOND_ORE, Material.EMERALD_ORE, Material.LAPIS_ORE, Material.GOLD_ORE, Material.IRON_ORE, Material.OBSIDIAN, Material.TUFF, Material.DEEPSLATE},
        {Material.NETHERRACK, Material.SOUL_SAND, Material.NETHER_QUARTZ_ORE, Material.GLOWSTONE, Material.BASALT, Material.BLACKSTONE, Material.MAGMA_BLOCK},
        {Material.NETHERRACK, Material.SOUL_SAND, Material.NETHER_QUARTZ_ORE, Material.GLOWSTONE, Material.BLACKSTONE, Material.CRIMSON_NYLIUM, Material.WARPED_NYLIUM, Material.NETHER_GOLD_ORE},
        {Material.OBSIDIAN, Material.NETHER_QUARTZ_ORE, Material.NETHERRACK, Material.GLOWSTONE, Material.BLACKSTONE, Material.MAGMA_BLOCK, Material.NETHER_BRICKS},
        {Material.OBSIDIAN, Material.CRYING_OBSIDIAN, Material.NETHER_QUARTZ_ORE, Material.BLACKSTONE, Material.NETHERRACK, Material.NETHER_BRICKS, Material.BASALT},
        {Material.END_STONE, Material.OBSIDIAN, Material.PURPUR_BLOCK, Material.END_STONE_BRICKS, Material.DIAMOND_ORE, Material.EMERALD_ORE, Material.CHORUS_FLOWER, Material.NETHER_QUARTZ_ORE}
    };
    private static final int HUB_Y = 104;
    private static final int ISLAND_Y = 64;
    private static final int SAFETY_FLOOR_Y = 58;
    private static final int ISLAND_SPACING = 256;
    private static final int ISLANDS_PER_ROW = 100;
    private static final int RTP_MAX_ATTEMPTS = 64;
    private static final int RTP_RADIUS = 22000;
    private static final long TELEPORT_REQUEST_TIMEOUT_MILLIS = 120_000L;
    private static final String ACTIVE_ISLAND_KEY = "active-island";
    private static final long ISLAND_INVITE_TIMEOUT_TICKS = 600L;
    private static final long ISLAND_RESET_CONFIRMATION_TIMEOUT_MILLIS = 60_000L;
    private static final long HOME_PROMPT_TIMEOUT_MILLIS = 60_000L;
    private static final long HOME_TELEPORT_COOLDOWN_MILLIS = 10_000L;
    private static final long CLAN_INVITE_TIMEOUT_MILLIS = 120_000L;
    private final Map<UUID, TeleportRequest> teleportRequests = new HashMap<>();
    private final Map<UUID, Long> lastTeleportRequest = new HashMap<>();
    private final Map<UUID, Long> homePrompts = new ConcurrentHashMap<>();
    private final Map<UUID, Long> homeTeleportCooldowns = new HashMap<>();
    private final Map<UUID, PendingHomeTeleport> pendingHomeTeleports = new HashMap<>();
    private final Map<UUID, ClanInvitation> clanInvitations = new HashMap<>();
    private final Map<Integer, UUID> islandOwners = new HashMap<>();
    private final Map<UUID, IslandInvite> islandInvites = new HashMap<>();
    private final Map<UUID, IslandJoinRequest> islandJoinRequests = new HashMap<>();
    private final Map<UUID, IslandResetConfirmation> islandResetConfirmations = new HashMap<>();
    private final Map<UUID, BossBar> oneBlockProgressBars = new HashMap<>();
    private final Set<UUID> oneBlockVoidDeaths = new HashSet<>();
    private static final String ONEBLOCK_NETHER_NAME = "xylora_oneblock_nether";
    private static final String SURVIVAL_NETHER_NAME = "world_nether";
    private static final int PLAYER_CAPACITY = 35;
    private final Map<UUID, String> activeGame = new HashMap<>();
    private final Map<UUID, Location> pendingNetherEntries = new HashMap<>();
    private final Set<UUID> pendingRtp = new HashSet<>();
    private final Set<UUID> gameSwitching = new HashSet<>();
    private final Set<UUID> deathsAwaitingRespawn = new HashSet<>();
    private final Map<UUID, org.bukkit.scoreboard.Scoreboard> sidebars = new HashMap<>();
    private final Map<UUID, List<String>> sidebarLines = new HashMap<>();
    private final Set<Location> regeneratingBlocks = new HashSet<>();
    private final List<Mannequin> selectorNpcs = new ArrayList<>();
    private final Map<UUID, NpcFake> npcFakes = new java.util.LinkedHashMap<>();
    private final Map<UUID, Set<UUID>> npcShown = new HashMap<>();
    private final Map<UUID, Set<UUID>> npcInfoSent = new HashMap<>();

    private static final class NpcFake {
        final Mannequin anchor;
        final int entityId;
        final com.destroystokyo.paper.profile.PlayerProfile profile;
        final ItemStack tool;
        final Location pos;
        byte yaw;

        NpcFake(Mannequin anchor, int entityId, com.destroystokyo.paper.profile.PlayerProfile profile, ItemStack tool, Location pos) {
            this.pos = pos;
            this.anchor = anchor;
            this.entityId = entityId;
            this.profile = profile;
            this.tool = tool;
        }
    }

    private void sendPacket(Player viewer, net.minecraft.network.protocol.Packet<?> packet) {
        ((org.bukkit.craftbukkit.entity.CraftPlayer) viewer).getHandle().connection.send(packet);
    }

    // The skin is announced to the client early and one NPC at a time: the web client gives up on
    // texture downloads that start while it is busy loading the lobby.
    private void sendNpcInfo(Player viewer, NpcFake fake) {
        Set<UUID> sent = npcInfoSent.computeIfAbsent(viewer.getUniqueId(), k -> new HashSet<>());
        if (!sent.add(fake.anchor.getUniqueId())) {
            return;
        }
        com.mojang.authlib.GameProfile gp = ((com.destroystokyo.paper.profile.CraftPlayerProfile) fake.profile).buildGameProfile();
        var info = new net.minecraft.network.protocol.game.ClientboundPlayerInfoUpdatePacket.Entry(gp.id(), gp, false, 0,
                net.minecraft.world.level.GameType.SURVIVAL, null, true, 0, null);
        sendPacket(viewer, new net.minecraft.network.protocol.game.ClientboundPlayerInfoUpdatePacket(
                java.util.EnumSet.of(net.minecraft.network.protocol.game.ClientboundPlayerInfoUpdatePacket.Action.ADD_PLAYER,
                        net.minecraft.network.protocol.game.ClientboundPlayerInfoUpdatePacket.Action.UPDATE_LISTED), info));
        var team = new net.minecraft.world.scores.PlayerTeam(new net.minecraft.world.scores.Scoreboard(), "xnpc" + fake.entityId);
        team.setNameTagVisibility(net.minecraft.world.scores.Team.Visibility.NEVER);
        team.getPlayers().add(gp.name());
        sendPacket(viewer, net.minecraft.network.protocol.game.ClientboundSetPlayerTeamPacket.createAddOrModifyPacket(team, true));
    }

    private void showNpc(Player viewer, NpcFake fake) {
        Location at = fake.pos;
        sendNpcInfo(viewer, fake);
        com.mojang.authlib.GameProfile gp = ((com.destroystokyo.paper.profile.CraftPlayerProfile) fake.profile).buildGameProfile();
        fake.yaw = (byte) Math.floor(at.getYaw() * 256.0f / 360.0f);
        sendPacket(viewer, new net.minecraft.network.protocol.game.ClientboundAddEntityPacket(fake.entityId, gp.id(),
                at.getX(), at.getY(), at.getZ(), 0.0f, at.getYaw(), net.minecraft.world.entity.EntityTypes.PLAYER, 0,
                net.minecraft.world.phys.Vec3.ZERO, at.getYaw()));
        sendPacket(viewer, new net.minecraft.network.protocol.game.ClientboundSetEntityDataPacket(fake.entityId, List.of(
                net.minecraft.network.syncher.SynchedEntityData.DataValue.create(
                        net.minecraft.world.entity.Avatar.DATA_PLAYER_MODE_CUSTOMISATION, (byte) 127))));
        sendPacket(viewer, new net.minecraft.network.protocol.game.ClientboundSetEquipmentPacket(fake.entityId, List.of(
                com.mojang.datafixers.util.Pair.of(net.minecraft.world.entity.EquipmentSlot.MAINHAND,
                        org.bukkit.craftbukkit.inventory.CraftItemStack.asNMSCopy(fake.tool)))));
        sendPacket(viewer, new net.minecraft.network.protocol.game.ClientboundMoveEntityPacket.Rot(fake.entityId, fake.yaw, (byte) 0, true));
        sendPacket(viewer, new net.minecraft.network.protocol.game.ClientboundRotateHeadPacket(
                ((org.bukkit.craftbukkit.entity.CraftEntity) fake.anchor).getHandle(), fake.yaw));
    }

    private void refreshNpcViewers() {
        World lobby = Bukkit.getWorld(LOBBY_NAME);
        if (lobby == null || npcFakes.isEmpty()) {
            return;
        }
        for (Player player : Bukkit.getOnlinePlayers()) {
            Set<UUID> shown = npcShown.computeIfAbsent(player.getUniqueId(), k -> new HashSet<>());
            boolean inLobby = player.getWorld().equals(lobby);
            for (NpcFake fake : npcFakes.values()) {
                // the anchor entity may be unloaded while nobody is near, so use the stored position
                boolean near = inLobby && player.getLocation().distanceSquared(fake.pos) < 70 * 70;
                boolean has = shown.contains(fake.anchor.getUniqueId());
                if (near && !has) {
                    try {
                        showNpc(player, fake);
                        shown.add(fake.anchor.getUniqueId());
                    } catch (RuntimeException exception) {
                        getLogger().warning("Could not show NPC skin: " + exception);
                    }
                } else if (has && (!inLobby || player.getLocation().distanceSquared(fake.pos) > 110 * 110)) {
                    sendPacket(player, new net.minecraft.network.protocol.game.ClientboundRemoveEntitiesPacket(fake.entityId));
                    shown.remove(fake.anchor.getUniqueId());
                }
            }
        }
        npcShown.keySet().removeIf(id -> Bukkit.getPlayer(id) == null);
        npcInfoSent.keySet().removeIf(id -> Bukkit.getPlayer(id) == null);
    }

    private void announceNpcSkins(Player player) {
        int delay = 60;
        for (NpcFake fake : npcFakes.values()) {
            Bukkit.getScheduler().runTaskLater(this, () -> {
                if (player.isOnline()) {
                    try {
                        sendNpcInfo(player, fake);
                    } catch (RuntimeException exception) {
                        getLogger().warning("Could not announce NPC skin: " + exception);
                    }
                }
            }, delay);
            delay += 50;
        }
    }

    @EventHandler
    public void onNpcSkinJoin(PlayerJoinEvent event) {
        npcShown.remove(event.getPlayer().getUniqueId());
        npcInfoSent.remove(event.getPlayer().getUniqueId());
        announceNpcSkins(event.getPlayer());
    }

    @EventHandler
    public void onNpcViewerReset(org.bukkit.event.player.PlayerChangedWorldEvent event) {
        npcShown.remove(event.getPlayer().getUniqueId());
    }

    @EventHandler
    public void onNpcViewerRespawn(org.bukkit.event.player.PlayerRespawnEvent event) {
        npcShown.remove(event.getPlayer().getUniqueId());
    }
    private YamlConfiguration playerData;
    private java.io.File playerDataFile;
    private boolean dataDirty;
    private PlayerDataWriter playerDataWriter;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        playerDataFile = new java.io.File(getDataFolder(), "players.yml");
        backupPlayerData();
        World lobby = createVoidWorld(LOBBY_NAME);
        World oneBlock = createVoidWorld(ONEBLOCK_NAME);
        World survival = createSurvivalWorld();
        if (lobby == null || oneBlock == null || survival == null) {
            throw new IllegalStateException("Could not create the Xylora lobby, OneBlock, or Survival world.");
        }
        playerData = PlayerDataWriter.load(playerDataFile);
        loadIslandIndex();
        // skins must be ready first: the lobby NPCs are built from preset skins
        skins = new SkinSystem(this);
        skins.enable();
        prepareLobby(lobby);
        new LobbyUpgrader(this, lobby, "lobby-upgrade-v1.done").runOnce();
        prepareSurvivalSpawn(survival);
        // The lobby is small, so a long view distance is cheap there; terrain worlds stay modest.
        lobby.setViewDistance(16);
        lobby.setSimulationDistance(3);
        oneBlock.setViewDistance(8);
        oneBlock.setSimulationDistance(4);
        survival.setViewDistance(6);
        survival.setSimulationDistance(2);
        migrateOneBlockProgression();
        migrateOneBlockVoidFloor();
        migrateExistingOneBlockIslands(oneBlock);
        migrateOneBlockCoreBlocks();
        World oneBlockNether = Bukkit.getWorld(ONEBLOCK_NETHER_NAME);
        if (oneBlockNether == null) {
            oneBlockNether = new WorldCreator(ONEBLOCK_NETHER_NAME).environment(World.Environment.NETHER).createWorld();
        }
        World survivalNether = Bukkit.getWorld(SURVIVAL_NETHER_NAME);
        if (survivalNether == null) {
            survivalNether = new WorldCreator(SURVIVAL_NETHER_NAME).environment(World.Environment.NETHER).createWorld();
        }
        World end = Bukkit.getWorld("world_the_end");
        if (end == null) {
            end = new WorldCreator("world_the_end").environment(World.Environment.THE_END).createWorld();
        }
        if (end != null) {
            end.setViewDistance(6);
        }
        for (World gameWorld : new World[] {survival, oneBlock, oneBlockNether, survivalNether,
                end}) {
            if (gameWorld != null) {
                gameWorld.setGameRule(GameRule.KEEP_INVENTORY, false);
                gameWorld.setGameRule(GameRule.DO_MOB_SPAWNING, true);
                gameWorld.setDifficulty(org.bukkit.Difficulty.NORMAL);
            }
        }
        removeLobbyPortals(lobby);
        getServer().getPluginManager().registerEvents(this, this);
        getServer().getScheduler().runTaskTimer(this, this::syncPlayers, 40L, 40L);
        getServer().getScheduler().runTaskTimer(this, this::updateClanLocatorBar, 40L, 10L);
        getServer().getScheduler().runTaskTimer(this, this::autosaveOnlinePlayers, 600L, 600L);
        getServer().getScheduler().runTaskTimer(this, this::backupPlayerData, 72000L, 72000L);
        getServer().getScheduler().runTaskTimer(this, this::refreshNpcViewers, 40L, 40L);
        getServer().getScheduler().runTaskTimer(this, this::updateOneBlockProgressBars, 20L, 20L);
        getServer().getScheduler().runTaskTimer(this, this::showOneBlockCoreEffects, 10L, 10L);
        getServer().getScheduler().runTaskTimer(this, this::spawnOneBlockAnimals, 1200L, 1200L);
        getServer().getScheduler().runTaskTimer(this, this::showLobbyEffects, 100L, 100L);
        getServer().getScheduler().runTaskTimer(this, this::showNpcAura, 100L, 5L);
        getServer().getScheduler().runTaskTimer(this, this::kickAfkPlayers, 1200L, 600L);
        World border = Bukkit.getWorld(SURVIVAL_NAME);
        if (border != null) {
            border.getWorldBorder().setCenter(border.getSpawnLocation());
            border.getWorldBorder().setSize(59999968.0);
        }
        propHunt = new PropHunt(this);
        getServer().getPluginManager().registerEvents(propHunt, this);
        getServer().getPluginManager().registerEvents(new CommandHelp(this), this);
        getServer().getScheduler().runTaskTimer(this, this::restoreMissingOneBlockCores, 20L, 10L);
    }

    private void restoreMissingOneBlockCores() {
        World oneBlock = Bukkit.getWorld(ONEBLOCK_NAME);
        if (oneBlock == null) {
            return;
        }
        for (Player player : oneBlock.getPlayers()) {
            UUID owner = findIslandOwner(player.getLocation());
            if (owner == null) {
                continue;
            }
            Location center = islandLocation(owner, 0.0);
            if (regeneratingBlocks.contains(center.getBlock().getLocation())) {
                continue;
            }
            Material type = center.getBlock().getType();
            if (type == Material.AIR || type == Material.CAVE_AIR || type == Material.VOID_AIR
                    || isLiquidMaterial(type) || isFallingBlockMaterial(type)) {
                ensureOneBlockBlock(owner);
                synchronizeOneBlockBreak(center.getBlock().getLocation());
            }
        }
    }

    private boolean isCoreProtected(Block block) {
        return isOneBlockCore(block.getLocation());
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void keepCoreFromLeafDecay(org.bukkit.event.block.LeavesDecayEvent event) {
        if (isCoreProtected(event.getBlock())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void keepCoreFromFading(org.bukkit.event.block.BlockFadeEvent event) {
        if (isCoreProtected(event.getBlock())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void keepCoreFromBurning(org.bukkit.event.block.BlockBurnEvent event) {
        if (isCoreProtected(event.getBlock())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void keepCoreFromBlockExplosions(org.bukkit.event.block.BlockExplodeEvent event) {
        event.blockList().removeIf(this::isCoreProtected);
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void keepCoreFromEntityExplosions(org.bukkit.event.entity.EntityExplodeEvent event) {
        event.blockList().removeIf(this::isCoreProtected);
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void keepCoreFromLiquids(org.bukkit.event.block.BlockFromToEvent event) {
        if (isCoreProtected(event.getToBlock())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void keepCoreFromPistons(org.bukkit.event.block.BlockPistonExtendEvent event) {
        if (event.getBlocks().stream().anyMatch(this::isCoreProtected)) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void keepCoreFromPistonRetract(org.bukkit.event.block.BlockPistonRetractEvent event) {
        if (event.getBlocks().stream().anyMatch(this::isCoreProtected)) {
            event.setCancelled(true);
        }
    }

    @Override
    public void onDisable() {
        if (propHunt != null) {
            propHunt.shutdown();
        }
        for (Player online : Bukkit.getOnlinePlayers()) {
            online.kick(net.kyori.adventure.text.Component.text("The server is restarting. Please reconnect in about a minute."));
        }
        if (skins != null) {
            skins.disable();
        }
        for (BossBar progressBar : oneBlockProgressBars.values()) {
            progressBar.removeAll();
        }
        oneBlockProgressBars.clear();
        for (Player online : Bukkit.getOnlinePlayers()) {
            if (!gameSwitching.contains(online.getUniqueId())) {
                saveGameState(online, gameForWorld(online.getWorld()));
            }
        }
        dataDirty = true;
        savePlayerData();
    }

    // Periodically refresh the saved copy of every online player's inventory.
    private void autosaveOnlinePlayers() {
        for (Player online : Bukkit.getOnlinePlayers()) {
            if (!gameSwitching.contains(online.getUniqueId())) {
                saveGameState(online, gameForWorld(online.getWorld()));
            }
        }
        savePlayerData();
    }

    private void backupPlayerData() {
        try {
            if (playerDataFile == null || !playerDataFile.isFile()) {
                return;
            }
            java.io.File dir = new java.io.File(getDataFolder(), "backups");
            dir.mkdirs();
            java.nio.file.Files.copy(playerDataFile.toPath(),
                    new java.io.File(dir, "players-" + System.currentTimeMillis() / 1000 + ".yml").toPath());
            java.io.File[] old = dir.listFiles((d, name) -> name.startsWith("players-") && name.endsWith(".yml"));
            if (old != null && old.length > 48) {
                Arrays.sort(old);
                for (int i = 0; i < old.length - 48; i++) {
                    old[i].delete();
                }
            }
        } catch (Exception exception) {
            getLogger().warning("Could not back up player data: " + exception.getMessage());
        }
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

    World createVoidWorld(String name) {
        World existing = Bukkit.getWorld(name);
        if (existing != null) {
            return existing;
        }

        return new WorldCreator(name)
                .environment(World.Environment.NORMAL)
                .generator(new VoidGenerator())
                .createWorld();
    }

    private World createSurvivalWorld() {
        World existing = Bukkit.getWorld(SURVIVAL_NAME);
        if (existing != null) {
            return existing;
        }
        getLogger().info("Creating the missing Survival world with the normal terrain generator.");
        return new WorldCreator(SURVIVAL_NAME)
                .environment(World.Environment.NORMAL)
                .createWorld();
    }

    private void prepareSurvivalSpawn(World survival) {
        Location currentSpawn = survival.getSpawnLocation();
        survival.getChunkAt(currentSpawn.getBlockX() >> 4, currentSpawn.getBlockZ() >> 4).load(true);
        Location safeSpawn = findSafeSurfaceLocation(survival, currentSpawn.getBlockX(), currentSpawn.getBlockZ(),
                currentSpawn.getYaw(), currentSpawn.getPitch());
        for (int radius = 4; safeSpawn == null && radius <= 64; radius *= 2) {
            for (int direction = 0; safeSpawn == null && direction < 8; direction++) {
                double angle = Math.PI * 2.0 * direction / 8.0;
                int x = currentSpawn.getBlockX() + (int) Math.round(Math.cos(angle) * radius);
                int z = currentSpawn.getBlockZ() + (int) Math.round(Math.sin(angle) * radius);
                safeSpawn = findSafeSurfaceLocation(survival, x, z, currentSpawn.getYaw(), currentSpawn.getPitch());
            }
        }
        if (safeSpawn == null) {
            throw new IllegalStateException("Could not find safe terrain near the Survival world spawn.");
        }
        survival.setSpawnLocation(safeSpawn.getBlockX(), safeSpawn.getBlockY(), safeSpawn.getBlockZ());
    }

    private void prepareLobby(World lobby) {
        lobby.setGameRule(GameRule.DO_MOB_SPAWNING, false);
        lobby.setGameRule(GameRule.DO_DAYLIGHT_CYCLE, false);
        lobby.setGameRule(GameRule.DO_WEATHER_CYCLE, false);
        lobby.setTime(6000L);
        lobby.setStorm(false);
        lobby.setThundering(false);
        lobby.setDifficulty(org.bukkit.Difficulty.PEACEFUL);
        Location spawn = new Location(lobby, LOBBY_SPAWN_X, LOBBY_SPAWN_Y, LOBBY_SPAWN_Z, 180.0f, 0.0f);
        lobby.setSpawnLocation(spawn);
        int spawnChunkX = spawn.getBlockX() >> 4;
        int spawnChunkZ = spawn.getBlockZ() >> 4;
        Chunk centerChunk = lobby.getChunkAt(spawnChunkX, spawnChunkZ);
        centerChunk.load(true);
        for (int chunkX = spawnChunkX - 1; chunkX <= spawnChunkX + 1; chunkX++) {
            for (int chunkZ = spawnChunkZ - 1; chunkZ <= spawnChunkZ + 1; chunkZ++) {
                lobby.getChunkAt(chunkX, chunkZ).load(true);
            }
        }
        removeExistingSelectorNpcs(lobby);
        ensureSelectorNpc(lobby, new Location(lobby, 13.5, 54.0, -21.5), SURVIVAL_NPC_NAME, "skin19", Material.WOODEN_HOE);
        ensureSelectorNpc(lobby, new Location(lobby, 17.5, 54.0, -22.5), ONEBLOCK_NPC_NAME, "skin20", Material.WOODEN_PICKAXE);
        ensureSelectorNpc(lobby, new Location(lobby, 10.5, 54.0, -17.5), PROPHUNT_NPC_NAME, "skin21", Material.OAK_LEAVES);
        ensureSelectorNpc(lobby, new Location(lobby, 21.5, 54.0, -21.5), PVP_NPC_NAME, "skin22", Material.STONE_SWORD);
        ensureSelectorNpc(lobby, new Location(lobby, 25.5, 54.0, -17.5), DUELS_NPC_NAME, "skin23", Material.IRON_SWORD);
    }

    private void removeExistingSelectorNpcs(World world) {
        selectorNpcs.clear();
        npcFakes.clear();
        npcShown.clear();
        npcInfoSent.clear();
        for (Entity entity : world.getEntities()) {
            if (!(entity instanceof Villager) && !(entity instanceof Mannequin) && !(entity instanceof ArmorStand)) {
                continue;
            }
            String name = entity.getCustomName();
            if (name != null && (name.contains("SURVIVAL") || name.contains("ONEBLOCK")
                    || name.contains("PROP HUNT") || name.contains("PVP") || name.contains("DUELS"))) {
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

                setBlock(world, x, HUB_Y, z, Material.GRASS_BLOCK);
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
        Material wood = Material.OAK_LOG;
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
                            Material.OAK_LEAVES, (byte) (4 | woodData));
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
        setBlock(world, x, y + 1, z, Material.OAK_FENCE);
        setBlock(world, x, y + 2, z, Material.SEA_LANTERN);
        setBlock(world, x, y + 3, z, Material.LIME_STAINED_GLASS, (byte) 5);
        setBlock(world, x, y + 4, z, Material.OAK_FENCE);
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
                setBlock(world, post[0], y, post[1], Material.OAK_FENCE);
            }
            setBlock(world, post[0], baseY - 2, post[1], Material.SEA_LANTERN);
            setBlock(world, post[0] + (post[0] < 0 ? 1 : -1), HUB_Y + 4, post[1],
                    Material.VINE, (byte) (post[0] < 0 ? 2 : 8));
            setBlock(world, post[0], baseY - 1, post[1], Material.OAK_PLANKS);
        }

        for (int coordinate = -7; coordinate <= 7; coordinate++) {
            setBlock(world, coordinate, baseY - 1, -7, Material.OAK_LOG, (byte) 0);
            setBlock(world, coordinate, baseY - 1, 7, Material.OAK_LOG, (byte) 0);
            setBlock(world, -7, baseY - 1, coordinate, Material.OAK_LOG, (byte) 0);
            setBlock(world, 7, baseY - 1, coordinate, Material.OAK_LOG, (byte) 0);
        }
        for (int coordinate = -6; coordinate <= 6; coordinate++) {
            setBlock(world, coordinate, baseY - 2, -7, Material.OAK_PLANKS);
            setBlock(world, coordinate, baseY - 2, 7, Material.OAK_PLANKS);
            setBlock(world, -7, baseY - 2, coordinate, Material.OAK_PLANKS);
            setBlock(world, 7, baseY - 2, coordinate, Material.OAK_PLANKS);
        }
        for (int[] post : posts) {
            int inwardX = post[0] < 0 ? 1 : -1;
            int inwardZ = post[1] < 0 ? 1 : -1;
            setBlock(world, post[0] + inwardX, baseY - 3, post[1], Material.OAK_STAIRS,
                    (byte) (post[0] < 0 ? 0 : 1));
            setBlock(world, post[0], baseY - 3, post[1] + inwardZ, Material.OAK_STAIRS,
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
            setBlock(world, lamp[0], baseY - 2, lamp[1], Material.OAK_FENCE);
            setBlock(world, lamp[0], baseY - 3, lamp[1], Material.SEA_LANTERN);
            setBlock(world, lamp[0], baseY - 4, lamp[1], Material.LIME_STAINED_GLASS, (byte) 5);
        }
        for (int[] planter : new int[][]{{-5, -5}, {-5, 5}, {5, -5}, {5, 5}}) {
            setBlock(world, planter[0], HUB_Y, planter[1], Material.MOSSY_COBBLESTONE);
            setBlock(world, planter[0], HUB_Y + 1, planter[1], Material.OAK_LEAVES);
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
                setBlock(world, coordinate, baseY + 1, -7, Material.OAK_LEAVES);
                setBlock(world, coordinate, baseY + 1, 7, Material.OAK_LEAVES);
                setBlock(world, -7, baseY + 1, coordinate, Material.OAK_LEAVES);
                setBlock(world, 7, baseY + 1, coordinate, Material.OAK_LEAVES);
            }
        }
        for (int x = -2; x <= 2; x++) {
            for (int z = -2; z <= 2; z++) {
                if (Math.abs(x) == 2 || Math.abs(z) == 2) {
                    setBlock(world, x, baseY + 4, z, Material.OAK_LEAVES);
                }
            }
        }
        setBlock(world, 0, baseY + 5, 0, Material.OAK_FENCE);
        setBlock(world, 0, baseY + 6, 0, Material.OAK_LEAVES);
        setBlock(world, 0, baseY + 7, 0, Material.OAK_LEAVES);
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
                setBlock(world, x + dx * step / 3, y, z + dz * step / 3, Material.OAK_LOG,
                        (byte) (variant % 2));
            }
            setBlock(world, x + dx, y + 1, z + dz, Material.OAK_STAIRS, (byte) (branch % 4));
        }
    }

    private void buildPavilionRoofLayer(World world, int y, int radius) {
        if (radius == 0) {
            setBlock(world, 0, y, 0, Material.OAK_PLANKS);
            return;
        }
        for (int x = -radius; x <= radius; x++) {
            for (int z = -radius; z <= radius; z++) {
                if (Math.max(Math.abs(x), Math.abs(z)) == radius) {
                    byte facing = Math.abs(z) == radius
                            ? (byte) (z < 0 ? 2 : 3)
                            : (byte) (x < 0 ? 1 : 0);
                    setBlock(world, x, y, z, Material.OAK_STAIRS, facing);
                } else {
                    setBlock(world, x, y, z, Material.OAK_PLANKS);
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
                setBlock(world, centerX + dx, HUB_Y + height, gatewayZ, Material.OAK_LOG);
            }
            setBlock(world, centerX + dx, HUB_Y + 5, gatewayZ - 1, Material.OAK_LEAVES);
            setBlock(world, centerX + dx, HUB_Y + 4, gatewayZ - 1, Material.VINE, (byte) 2);
        }
        for (int dx = -3; dx <= 3; dx++) {
            setBlock(world, centerX + dx, HUB_Y + 5, gatewayZ, Material.OAK_STAIRS,
                    (byte) (dx < 0 ? 0 : dx > 0 ? 1 : 4));
        }
        for (int dx = -2; dx <= 2; dx++) {
            setBlock(world, centerX + dx, HUB_Y + 6, gatewayZ, Material.OAK_LEAVES);
        }
        setBlock(world, centerX, HUB_Y + 1, centerZ, Material.GRASS_BLOCK);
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
                Material tile = Material.GRASS_BLOCK;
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
                        : Material.WATER);
                if (!shore) {
                    setBlock(world, px, groundY - 1, pz, Material.DIRT);
                }
                if (shore && Math.abs(dx) % 3 == 0) {
                    setBlock(world, px, groundY + 1, pz, Material.FERN, (byte) 2);
                }
            }
        }
        setBlock(world, x - 1, groundY + 1, z, Material.LILY_PAD);
        setBlock(world, x + 2, groundY + 1, z - 1, Material.LILY_PAD);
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
                    setBlock(world, px, groundY + 1, pz, Material.FERN,
                            (byte) (choice == 0 ? 2 : 1));
                } else if (choice == 4) {
                    setBlock(world, px, groundY + 1, pz,
                            variant % 2 == 0 ? Material.POPPY : Material.DANDELION);
                } else if (choice == 5 && distance > 2.5) {
                    setBlock(world, px, groundY, pz, Material.MOSSY_COBBLESTONE);
                } else if (choice == 6 && distance > 3.0) {
                    setBlock(world, px, groundY + 1, pz, Material.OAK_LEAVES);
                }
            }
        }
    }

    private void buildGazebo(World world, int x, int y, int z) {
        for (int dx = -5; dx <= 5; dx++) {
            for (int dz = -5; dz <= 5; dz++) {
                if (Math.abs(dx) == 5 || Math.abs(dz) == 5) {
                    setBlock(world, x + dx, y, z + dz, Material.OAK_PLANKS);
                }
            }
        }
        for (int dx : new int[]{-5, 5}) {
            for (int dz : new int[]{-5, 5}) {
                for (int height = 1; height <= 6; height++) {
                    setBlock(world, x + dx, y + height, z + dz, Material.OAK_LOG);
                }
                setBlock(world, x + dx, y + 6, z + dz, Material.SEA_LANTERN);
            }
        }
        for (int dx = -6; dx <= 6; dx++) {
            for (int dz = -6; dz <= 6; dz++) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) == 6) {
                    setBlock(world, x + dx, y + 7, z + dz, Material.OAK_LEAVES);
                } else if (Math.max(Math.abs(dx), Math.abs(dz)) == 5) {
                    setBlock(world, x + dx, y + 7, z + dz, Material.OAK_PLANKS);
                }
            }
        }
        setBlock(world, x, y, z, Material.MOSSY_COBBLESTONE);
    }

    private void buildGarden(World world, int x, int y, int z) {
        for (int dx = -8; dx <= 8; dx++) {
            for (int dz = -8; dz <= 8; dz++) {
                if (Math.abs(dx) == 8 || Math.abs(dz) == 8) {
                    setBlock(world, x + dx, y, z + dz, Material.OAK_LEAVES);
                }
                if (Math.abs(dx) <= 6 && Math.abs(dz) <= 6 && ((dx + dz) & 1) == 0) {
                    setBlock(world, x + dx, y, z + dz, Material.DIRT);
                    Material flower = ((dx - dz) & 1) == 0 ? Material.POPPY : Material.DANDELION;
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
                setBlock(world, centerX + x, HUB_Y, centerZ + z, Material.GRASS_BLOCK);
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
                setBlock(world, x, HUB_Y + 1, z, Material.OAK_FENCE);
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
                ? Material.GRASS_BLOCK : Material.MOSSY_COBBLESTONE;
        setBlock(world, x, y, z, path);
        setBlock(world, x, y - 1, z, Material.DIRT);
    }

    private void buildOakTree(World world, int x, int y, int z) {
        for (int height = 0; height < 5; height++) {
            setBlock(world, x, y + height, z, Material.OAK_LOG);
        }
        for (int dx = -2; dx <= 2; dx++) {
            for (int dz = -2; dz <= 2; dz++) {
                for (int dy = 2; dy <= 5; dy++) {
                    if ((dx != 0 || dz != 0 || dy == 5)
                            && Math.abs(dx) + Math.abs(dz) + Math.max(0, dy - 4) <= 4) {
                        setBlock(world, x + dx, y + dy, z + dz, Material.OAK_LEAVES);
                    }
                }
            }
        }
    }

    private void buildLamp(World world, int x, int y, int z) {
        setBlock(world, x, y, z, Material.OAK_FENCE);
        setBlock(world, x, y + 1, z, Material.OAK_FENCE);
        setBlock(world, x, y + 2, z, Material.GLOWSTONE);
        setBlock(world, x, y + 3, z, Material.OAK_FENCE);
    }

    private void buildFlowerGarden(World world, int x, int y, int z) {
        for (int dx = -1; dx <= 1; dx++) {
            for (int dz = -1; dz <= 1; dz++) {
                if (Math.abs(dx) + Math.abs(dz) < 3) {
                    setBlock(world, x + dx, y, z + dz, Material.DIRT);
                    setBlock(world, x + dx, y + 1, z + dz, Material.POPPY);
                }
            }
        }
    }

    private void buildBench(World world, int x, int y, int z) {
        setBlock(world, x, y, z, Material.OAK_PLANKS);
        setBlock(world, x + 1, y, z, Material.OAK_PLANKS);
        setBlock(world, x, y + 1, z, Material.OAK_SLAB);
        setBlock(world, x + 1, y + 1, z, Material.OAK_SLAB);
    }

    private void setBlock(World world, int x, int y, int z, Material material) {
        setBlock(world, x, y, z, material, (byte) 0);
    }

    private void setBlock(World world, int x, int y, int z, Material material, byte data) {
        Block block = world.getBlockAt(x, y, z);
        Material resolved = resolveLegacyMaterial(material, data);
        BlockData blockData = Bukkit.createBlockData(resolved);
        if (blockData instanceof Leaves) {
            ((Leaves) blockData).setPersistent(true);
        } else if (blockData instanceof Orientable) {
            ((Orientable) blockData).setAxis(org.bukkit.Axis.Y);
        } else if (blockData instanceof Stairs) {
            Stairs stairs = (Stairs) blockData;
            BlockFace[] facings = {BlockFace.EAST, BlockFace.WEST, BlockFace.SOUTH, BlockFace.NORTH};
            stairs.setFacing(facings[data & 3]);
            stairs.setHalf((data & 4) == 0 ? Stairs.Half.BOTTOM : Stairs.Half.TOP);
        } else if (blockData instanceof Slab) {
            ((Slab) blockData).setType((data & 8) == 0 ? Slab.Type.BOTTOM : Slab.Type.TOP);
        } else if (blockData instanceof MultipleFacing && resolved == Material.VINE) {
            MultipleFacing vine = (MultipleFacing) blockData;
            vine.setFace(BlockFace.SOUTH, (data & 1) != 0);
            vine.setFace(BlockFace.WEST, (data & 2) != 0);
            vine.setFace(BlockFace.NORTH, (data & 4) != 0);
            vine.setFace(BlockFace.EAST, (data & 8) != 0);
        }
        block.setBlockData(blockData, false);
    }

    private Material resolveLegacyMaterial(Material material, byte data) {
        int species = data & 3;
        if (material == Material.OAK_LOG) {
            Material[] logs = {
                Material.OAK_LOG, Material.SPRUCE_LOG, Material.BIRCH_LOG, Material.JUNGLE_LOG
            };
            return logs[species];
        }
        if (material == Material.OAK_LEAVES) {
            Material[] leaves = {
                Material.OAK_LEAVES, Material.SPRUCE_LEAVES, Material.BIRCH_LEAVES, Material.JUNGLE_LEAVES
            };
            return leaves[species];
        }
        if (material == Material.ACACIA_LEAVES) {
            return (species & 1) == 0 ? Material.ACACIA_LEAVES : Material.DARK_OAK_LEAVES;
        }
        return material;
    }

    private void ensureSelectorNpc(World world, Location location, String name, String skinKey, Material tool) {
        world.getChunkAt(location.getBlockX() >> 4, location.getBlockZ() >> 4).load(true);
        Block ground = world.getBlockAt(location.getBlockX(), location.getBlockY() - 1, location.getBlockZ());
        Block feet = world.getBlockAt(location.getBlockX(), location.getBlockY(), location.getBlockZ());
        Block head = world.getBlockAt(location.getBlockX(), location.getBlockY() + 1, location.getBlockZ());
        if (!ground.getType().isSolid() || isLiquidMaterial(ground.getType())
                || !feet.isPassable() || !head.isPassable()) {
            getLogger().severe("The armor-stand location for " + ChatColor.stripColor(name)
                    + " is not safe for a lobby NPC: " + location);
            return;
        }
        for (Entity entity : world.getNearbyEntities(location, 1.5, 2.0, 1.5)) {
            if ((entity instanceof Villager || entity instanceof Mannequin) && name.equals(entity.getCustomName())) {
                entity.remove();
            }
            if (entity instanceof ArmorStand && entity.getLocation().distanceSquared(location) < 0.1) {
                entity.remove();
            }
        }

        location.setDirection(world.getSpawnLocation().toVector().subtract(location.toVector()));
        Location fakeAt = location.clone();
        // the click target stands slightly in front of the visible fake player so the client aims at it first
        Location clickAt = location.clone().add(location.getDirection().setY(0).normalize().multiply(0.45));
        Mannequin npc = (Mannequin) world.spawnEntity(clickAt, EntityType.MANNEQUIN);
        npc.setDescription(net.kyori.adventure.text.Component.empty());
        npc.setImmovable(true);
        npc.setAI(false);
        npc.setInvulnerable(true);
        npc.setSilent(true);
        npc.setPersistent(true);
        // the mannequin is only the invisible click target; the visible NPC is a server-sent fake player with the skin
        npc.setInvisible(true);
        npc.setCustomName(name);
        npc.setCustomNameVisible(false);
        ArmorStand tag = (ArmorStand) world.spawnEntity(location.clone().add(0.0, 2.0, 0.0), EntityType.ARMOR_STAND);
        tag.setInvisible(true);
        tag.setMarker(true);
        tag.setGravity(false);
        tag.setInvulnerable(true);
        tag.setSilent(true);
        tag.setPersistent(true);
        tag.setCustomName(name);
        tag.setCustomNameVisible(true);
        if (skins != null) {
            var profile = skins.npcProfile(skinKey, "npc" + (npcFakes.size() + 1));
            if (profile != null) {
                npcFakes.put(npc.getUniqueId(), new NpcFake(npc, Bukkit.getUnsafe().nextEntityId(world), profile, new ItemStack(tool), fakeAt));
            }
        }
        selectorNpcs.add(npc);
    }

    private ItemStack dyedLeather(Material material, Color color) {
        ItemStack armor = new ItemStack(material);
        LeatherArmorMeta meta = (LeatherArmorMeta) armor.getItemMeta();
        meta.setColor(color);
        armor.setItemMeta(meta);
        return armor;
    }

    private void showNpcAura() {
        World lobby = Bukkit.getWorld(LOBBY_NAME);
        if (lobby == null || lobby.getPlayers().isEmpty()) {
            return;
        }
        auraTick++;
        for (Entity entity : lobby.getEntitiesByClass(Mannequin.class)) {
            String name = entity.getCustomName();
            if (name == null || !name.startsWith("§")) {
                continue;
            }
            Location base = entity.getLocation();
            boolean near = false;
            for (Player p : lobby.getPlayers()) {
                if (p.getLocation().distanceSquared(base) < 20 * 20) {
                    near = true;
                    break;
                }
            }
            if (!near) {
                continue;
            }
            double a = auraTick * 0.35;
            for (int i = 0; i < 2; i++) {
                double ang = a + i * Math.PI;
                double h = 0.1 + ((auraTick * 0.06 + i) % 2.0);
                lobby.spawnParticle(Particle.END_ROD, base.getX() + Math.cos(ang) * 0.9, base.getY() + h,
                        base.getZ() + Math.sin(ang) * 0.9, 0, 0.0, 0.02, 0.0, 1.0);
            }
            if (auraTick % 4 == 0) {
                lobby.spawnParticle(Particle.ENCHANT, base.getX(), base.getY() + 1.6, base.getZ(), 6, 0.5, 0.4, 0.5, 0.6);
            }
        }
    }

    @EventHandler
    public void onActivity(PlayerMoveEvent event) {
        if (event.getFrom().getBlockX() != event.getTo().getBlockX()
                || event.getFrom().getBlockZ() != event.getTo().getBlockZ()
                || event.getFrom().getYaw() != event.getTo().getYaw()) {
            lastActive.put(event.getPlayer().getUniqueId(), System.currentTimeMillis());
        }
    }

    @EventHandler
    public void onActivityChat(AsyncPlayerChatEvent event) {
        lastActive.put(event.getPlayer().getUniqueId(), System.currentTimeMillis());
    }

    @EventHandler
    public void onActivityQuit(PlayerQuitEvent event) {
        lastActive.remove(event.getPlayer().getUniqueId());
    }

    private void kickAfkPlayers() {
        long now = System.currentTimeMillis();
        for (Player p : Bukkit.getOnlinePlayers()) {
            if (p.hasPermission("xylora.afk.exempt") || p.isOp() || propHunt.isActive(p)) {
                continue;
            }
            long last = lastActive.computeIfAbsent(p.getUniqueId(), k -> now);
            if (now - last > 15 * 60 * 1000L) {
                p.kick(net.kyori.adventure.text.Component.text("You were kicked for being AFK for 15 minutes."));
            }
        }
    }

    private void showLobbyEffects() {
        World lobby = Bukkit.getWorld(LOBBY_NAME);
        if (lobby == null) {
            return;
        }
        Location spawn = lobby.getSpawnLocation();
        Location fountain = spawn.clone().add(0.0, 1.0, 0.0);
        Location[] accents = {
            fountain,
            spawn.clone().add(-7.5, 2.0, -5.5),
            spawn.clone().add(7.5, 2.0, -5.5)
        };
        for (Player player : lobby.getPlayers()) {
            Location location = player.getLocation();
            if (location.distanceSquared(fountain) > 32 * 32) {
                continue;
            }
            for (Location accent : accents) {
                if (location.distanceSquared(accent) <= 24 * 24) {
                    lobby.spawnParticle(Particle.HAPPY_VILLAGER, accent, 2, 0.45, 0.35, 0.45, 0.0);
                }
            }
        }
    }

    private void updateOneBlockProgressBars() {
        for (Player player : Bukkit.getOnlinePlayers()) {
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
                removeLegacyNavigator(player);
                String lastGamePath = playerPath(player.getUniqueId(), "last-game");
                if (!playerData.contains(lastGamePath)) {
                    saveGameState(player, "survival");
                    playerData.set(lastGamePath, "survival");
                    savePlayerData();
                }
                String lastGame = playerData.getString(playerPath(player.getUniqueId(), "last-game"), "lobby");
                if ("survival".equals(lastGame) && "survival".equals(gameForWorld(player.getWorld()))) {
                    saveGameState(player, "survival");
                }
                if ("survival".equals(lastGame) && restoreSurvivalLocation(player)) {
                    loadGameState(player, "survival");
                    player.setGameMode(GameMode.SURVIVAL);
                    player.sendMessage(ChatColor.GREEN + "Returned to your saved Survival location.");
                    sendGameJoinTitle(player, "SURVIVAL", "/help");
                } else {
                    World lobby = Bukkit.getWorld(LOBBY_NAME);
                    if (lobby == null) {
                        getLogger().severe("Could not send a joining player to the lobby: world is unavailable.");
                        return;
                    }
                    if (teleportToGame(player, "lobby", lobby.getSpawnLocation(), GameMode.ADVENTURE, false)) {
                        sendGameJoinTitle(player, "XYLORA", "Spawn hub");
                    }
                }
            }
        }, 40L);
    }

    private void removeLegacyNavigator(Player player) {
        org.bukkit.inventory.PlayerInventory inventory = player.getInventory();
        for (int slot = 0; slot < inventory.getStorageContents().length; slot++) {
            ItemStack item = inventory.getItem(slot);
            if (item != null && item.getType() == Material.COMPASS && item.hasItemMeta()
                    && LEGACY_NAVIGATOR_NAME.equals(item.getItemMeta().getDisplayName())) {
                inventory.setItem(slot, null);
            }
        }
    }

    @EventHandler
    public void saveSurvivalLocationOnQuit(PlayerQuitEvent event) {
        Player player = event.getPlayer();
        UUID uuid = player.getUniqueId();
        oneBlockVoidDeaths.remove(uuid);
        islandInvites.remove(uuid);
        cancelPlayerRequests(uuid);
        homePrompts.remove(uuid);
        pendingHomeTeleports.remove(uuid);
        clanInvitations.remove(uuid);
        String currentGame = gameForWorld(player.getWorld());
        saveGameState(player, currentGame);
        deathsAwaitingRespawn.remove(uuid);
        playerData.set(playerPath(uuid, "last-game"), currentGame);
        if (isWorld(player.getWorld(), SURVIVAL_NAME)) {
            saveSurvivalLocation(player);
        }
        dataDirty = true;
        // While stopping, onDisable writes the file once instead of once per leaving player
        if (!Bukkit.isStopping()) {
            savePlayerData();
        }
    }

    private void cancelPlayerRequests(UUID playerId) {
        TeleportRequest received = teleportRequests.remove(playerId);
        if (received != null) {
            Player requester = Bukkit.getPlayer(received.requester);
            if (requester != null) {
                requester.sendMessage(ChatColor.YELLOW + "Your teleport request was cancelled because the target left.");
            }
        }
        teleportRequests.entrySet().removeIf(entry -> {
            if (!entry.getValue().requester.equals(playerId)) {
                return false;
            }
            Player target = Bukkit.getPlayer(entry.getKey());
            if (target != null) {
                target.sendMessage(ChatColor.YELLOW + "The teleport request was cancelled because the requester left.");
            }
            return true;
        });
        clanInvitations.entrySet().removeIf(entry -> entry.getValue().inviter.equals(playerId));
    }

    private void saveSurvivalLocation(Player player) {
        String path = playerPath(player.getUniqueId(), "survival-location");
        Location location = player.getLocation();
        playerData.set(path + ".world", location.getWorld().getName());
        playerData.set(path + ".x", location.getX());
        playerData.set(path + ".y", location.getY());
        playerData.set(path + ".z", location.getZ());
        playerData.set(path + ".yaw", location.getYaw());
        playerData.set(path + ".pitch", location.getPitch());
        dataDirty = true;
    }

    private Location savedSurvivalLocation(UUID uuid) {
        String path = playerPath(uuid, "survival-location");
        World survival = Bukkit.getWorld(SURVIVAL_NAME);
        if (survival == null || !SURVIVAL_NAME.equals(playerData.getString(path + ".world"))) {
            return null;
        }
        double x = playerData.getDouble(path + ".x");
        double y = playerData.getDouble(path + ".y");
        double z = playerData.getDouble(path + ".z");
        if (!Double.isFinite(x) || !Double.isFinite(y) || !Double.isFinite(z)
                || y < survival.getMinHeight() || y >= survival.getMaxHeight() - 1) {
            return null;
        }
        Location location = new Location(survival, x, y, z,
                (float) playerData.getDouble(path + ".yaw"), (float) playerData.getDouble(path + ".pitch"));
        survival.getChunkAt(location.getBlockX() >> 4, location.getBlockZ() >> 4);
        return location;
    }

    private void enterSurvival(Player player) {
        Location saved = savedSurvivalLocation(player.getUniqueId());
        if (saved == null) {
            sendToSurvivalRtp(player, 64, RTP_RADIUS);
            return;
        }
        if (teleportToGame(player, "survival", saved, GameMode.SURVIVAL, true)) {
            player.sendMessage(ChatColor.GRAY + "Returned to where you left off. Use /rtp for a random spot.");
            sendGameJoinTitle(player, "SURVIVAL", "/help");
        } else {
            player.sendMessage(ChatColor.RED + "Could not teleport you to Survival.");
        }
    }

    private boolean restoreSurvivalLocation(Player player) {
        String path = playerPath(player.getUniqueId(), "survival-location");
        if (!SURVIVAL_NAME.equals(playerData.getString(path + ".world"))) {
            return false;
        }
        World survival = Bukkit.getWorld(SURVIVAL_NAME);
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
        survival.getChunkAt(location.getBlockX() >> 4, location.getBlockZ() >> 4);
        if (!player.teleport(location)) {
            player.sendMessage(ChatColor.RED + "Could not return you to your saved Survival location.");
            return false;
        }
        return true;
    }

    @EventHandler
    public void trackOneBlockVoidDeath(PlayerDeathEvent event) {
        Player player = event.getEntity();
        String diedIn = gameForWorld(player.getWorld());
        if (!diedIn.equals("lobby")) {
            event.setKeepInventory(false);
            event.setKeepLevel(false);
            deathsAwaitingRespawn.add(player.getUniqueId());
            // the saved copy of this game's inventory must not bring the lost items back later
            String statePath = playerPath(player.getUniqueId(), "games." + diedIn);
            playerData.set(statePath + ".storage", null);
            playerData.set(statePath + ".armor", null);
            playerData.set(statePath + ".offhand", null);
            playerData.set(statePath + ".level", 0);
            playerData.set(statePath + ".experience", 0.0);
            playerData.set(statePath + ".health", 20.0);
            playerData.set(statePath + ".food", 20);
            playerData.set(statePath + ".effects", null);
            playerData.set(statePath + ".initialized", true);
            dataDirty = true;
        }
        if (isWorld(player.getWorld(), SURVIVAL_NAME)) {
            playerData.set(playerPath(player.getUniqueId(), "survival-location"), null);
            dataDirty = true;
        }
        EntityDamageEvent damage = player.getLastDamageCause();
        if (isWorld(player.getWorld(), ONEBLOCK_NAME) && damage != null
                && damage.getCause() == EntityDamageEvent.DamageCause.VOID) {
            oneBlockVoidDeaths.add(player.getUniqueId());
        }
    }

    @EventHandler
    public void captureHomeName(AsyncPlayerChatEvent event) {
            UUID playerId = event.getPlayer().getUniqueId();
            Long expiresAt = homePrompts.get(playerId);
            if (expiresAt == null) {
                return;
            }
            event.setCancelled(true);
            String message = event.getMessage().trim();
            getServer().getScheduler().runTask(this, () -> finishHomePrompt(playerId, expiresAt, message));
        }

        private void finishHomePrompt(UUID playerId, long expiresAt, String message) {
            Player player = Bukkit.getPlayer(playerId);
            if (player == null || !homePrompts.remove(playerId, expiresAt)) {
                return;
            }
            if (System.currentTimeMillis() > expiresAt) {
                player.sendMessage(ChatColor.RED + "Home setup expired. Start again with /set home.");
                return;
            }
            if (message.equalsIgnoreCase("cancel")) {
                player.sendMessage(ChatColor.YELLOW + "Home setup cancelled.");
                return;
            }
            if (!isValidHomeName(message)) {
                player.sendMessage(ChatColor.RED
                        + "Home names must be 1-24 characters using letters, numbers, underscores, or hyphens.");
                return;
            }
            setHome(player, message);
        }

        private void beginHomePrompt(Player player) {
            long expiresAt = System.currentTimeMillis() + HOME_PROMPT_TIMEOUT_MILLIS;
            homePrompts.put(player.getUniqueId(), expiresAt);
            player.sendMessage(ChatColor.YELLOW + "Type a home name in chat, or type cancel. This prompt expires in 60 seconds.");
            getServer().getScheduler().runTaskLater(this, () -> {
                if (homePrompts.remove(player.getUniqueId(), expiresAt) && player.isOnline()) {
                    player.sendMessage(ChatColor.RED + "Home setup expired.");
                }
            }, HOME_PROMPT_TIMEOUT_MILLIS / 50L);
        }

        private void handleHomeCommand(Player player, String[] args) {
            if (args.length == 0) {
                String defaultHome = playerData.getString(playerPath(player.getUniqueId(), "default-home"));
                if (defaultHome != null && playerData.contains(homePath(player.getUniqueId(), defaultHome))) {
                    teleportHome(player, defaultHome);
                    return;
                }
                org.bukkit.configuration.ConfigurationSection homes =
                        playerData.getConfigurationSection(playerPath(player.getUniqueId(), "homes"));
                if (homes == null || homes.getKeys(false).isEmpty()) {
                    player.sendMessage(ChatColor.YELLOW + "You have no homes. Use /set home [name] to create one.");
                    return;
                }
                if (homes.getKeys(false).size() == 1) {
                    teleportHome(player, homes.getKeys(false).iterator().next());
                    return;
                }
                player.sendMessage(ChatColor.YELLOW + "Choose a home: " + String.join(", ", homes.getKeys(false)));
                return;
            }
            if (args[0].equalsIgnoreCase("set") && args.length <= 2) {
                if (args.length == 1) {
                    beginHomePrompt(player);
                } else if (isValidHomeName(args[1])) {
                    setHome(player, args[1]);
                } else {
                    player.sendMessage(ChatColor.RED
                            + "Home names must be 1-24 characters using letters, numbers, underscores, or hyphens.");
                }
                return;
            }
            if (args.length == 1 && args[0].equalsIgnoreCase("bed")
                    && !playerData.contains(homePath(player.getUniqueId(), "bed"))) {
                teleportToBed(player);
                return;
            }
            if (args.length != 1 || !isValidHomeName(args[0])) {
                player.sendMessage(ChatColor.YELLOW + "Use /home [name], /home bed or /home set [name].");
                return;
            }
            teleportHome(player, args[0]);
        }

        private void teleportToBed(Player player) {
            if (!isWorld(player.getWorld(), SURVIVAL_NAME)) {
                player.sendMessage(ChatColor.RED + "Homes can only be used in Survival.");
                return;
            }
            long now = System.currentTimeMillis();
            Long cooldown = homeTeleportCooldowns.get(player.getUniqueId());
            if (cooldown != null && now < cooldown) {
                player.sendMessage(ChatColor.RED + "Wait " + ((cooldown - now + 999) / 1000)
                        + " seconds before using a home again.");
                return;
            }
            if (pendingHomeTeleports.containsKey(player.getUniqueId())) {
                player.sendMessage(ChatColor.RED + "A home teleport is already pending.");
                return;
            }
            Location bed = player.getRespawnLocation();
            if (bed == null || bed.getWorld() == null || !isWorld(bed.getWorld(), SURVIVAL_NAME)) {
                player.sendMessage(ChatColor.RED + "You don't have a bed set. Sleep in a bed first.");
                return;
            }
            PendingHomeTeleport pending = new PendingHomeTeleport(player.getLocation(), bed, "your bed");
            pendingHomeTeleports.put(player.getUniqueId(), pending);
            player.sendMessage(ChatColor.GREEN + "Teleporting to your bed in 3 seconds. Don't move.");
            getServer().getScheduler().runTaskLater(this,
                    () -> completeHomeTeleport(player.getUniqueId(), pending), 60L);
        }

        private boolean isValidHomeName(String name) {
            return name != null && name.matches("[A-Za-z0-9_-]{1,24}");
        }

        private String homePath(UUID playerId, String name) {
            return playerPath(playerId, "homes." + name.toLowerCase(java.util.Locale.ROOT));
        }

        private void setHome(Player player, String name) {
            if (!isWorld(player.getWorld(), SURVIVAL_NAME)) {
                player.sendMessage(ChatColor.RED + "Homes can only be set in Survival.");
                return;
            }
            Location location = player.getLocation();
            String path = homePath(player.getUniqueId(), name);
            playerData.set(path + ".world", location.getWorld().getName());
            playerData.set(path + ".x", location.getX());
            playerData.set(path + ".y", location.getY());
            playerData.set(path + ".z", location.getZ());
            playerData.set(path + ".yaw", location.getYaw());
            playerData.set(path + ".pitch", location.getPitch());
            playerData.set(playerPath(player.getUniqueId(), "default-home"), name.toLowerCase(java.util.Locale.ROOT));
            dataDirty = true;
            savePlayerData();
            player.sendMessage(ChatColor.GREEN + "Saved home " + name + ".");
        }

        private void teleportHome(Player player, String name) {
            if (!isWorld(player.getWorld(), SURVIVAL_NAME)) {
                player.sendMessage(ChatColor.RED + "Homes can only be used in Survival. Use /hub to change games.");
                return;
            }
            long now = System.currentTimeMillis();
            Long cooldown = homeTeleportCooldowns.get(player.getUniqueId());
            if (cooldown != null && now < cooldown) {
                player.sendMessage(ChatColor.RED + "Wait " + ((cooldown - now + 999) / 1000)
                        + " seconds before using a home again.");
                return;
            }
            if (pendingHomeTeleports.containsKey(player.getUniqueId())) {
                player.sendMessage(ChatColor.RED + "A home teleport is already pending.");
                return;
            }
            String path = homePath(player.getUniqueId(), name);
            if (!playerData.contains(path)) {
                player.sendMessage(ChatColor.RED + "You do not have a home named " + name + ".");
                return;
            }
            World world = Bukkit.getWorld(playerData.getString(path + ".world", ""));
            if (world == null || !isWorld(world, SURVIVAL_NAME)) {
                player.sendMessage(ChatColor.RED + "That home is unavailable because its Survival world is missing.");
                return;
            }
            double x = playerData.getDouble(path + ".x", Double.NaN);
            double y = playerData.getDouble(path + ".y", Double.NaN);
            double z = playerData.getDouble(path + ".z", Double.NaN);
            if (!Double.isFinite(x) || !Double.isFinite(y) || !Double.isFinite(z)
                    || y < world.getMinHeight() + 1 || y >= world.getMaxHeight() - 2) {
                player.sendMessage(ChatColor.RED + "That home has invalid coordinates and cannot be used.");
                return;
            }
            Location target = new Location(world, x, y, z,
                    (float) playerData.getDouble(path + ".yaw"),
                    (float) playerData.getDouble(path + ".pitch"));
            PendingHomeTeleport pending = new PendingHomeTeleport(player.getLocation(), target, name);
            pendingHomeTeleports.put(player.getUniqueId(), pending);
            player.sendMessage(ChatColor.GREEN + "Teleporting to " + name + " in 3 seconds. Don't move.");
            getServer().getScheduler().runTaskLater(this, () -> completeHomeTeleport(player.getUniqueId(), pending), 60L);
        }

        private void completeHomeTeleport(UUID playerId, PendingHomeTeleport pending) {
            if (pendingHomeTeleports.get(playerId) != pending) {
                return;
            }
            pendingHomeTeleports.remove(playerId, pending);
            Player player = Bukkit.getPlayer(playerId);
            if (player == null || !isWorld(player.getWorld(), SURVIVAL_NAME)
                    || !sameBlock(player.getLocation(), pending.start)) {
                return;
            }
            Location target = pending.target;
            World world = target.getWorld();
            if (world == null) {
                player.sendMessage(ChatColor.RED + "That home is unavailable because its Survival world is missing.");
                return;
            }
            world.getChunkAt(target.getBlockX() >> 4, target.getBlockZ() >> 4);
            if (!isSafeHomeLocation(target)) {
                target = findSafeSurfaceLocation(world, target.getBlockX(), target.getBlockZ(),
                        target.getYaw(), target.getPitch());
            }
            if (target == null || !player.teleport(target)) {
                player.sendMessage(ChatColor.RED + "Could not find a safe location for that home.");
                return;
            }
            homeTeleportCooldowns.put(playerId, System.currentTimeMillis() + HOME_TELEPORT_COOLDOWN_MILLIS);
            player.sendMessage(ChatColor.GREEN + "Teleported to " + pending.homeName + ".");
        }

        private boolean isSafeHomeLocation(Location location) {
            World world = location.getWorld();
            if (world == null || location.getBlockY() < world.getMinHeight() + 1
                    || location.getBlockY() >= world.getMaxHeight() - 1) {
                return false;
            }
            Material ground = world.getBlockAt(location.getBlockX(), location.getBlockY() - 1,
                    location.getBlockZ()).getType();
            Material feet = world.getBlockAt(location).getType();
            Material head = world.getBlockAt(location.getBlockX(), location.getBlockY() + 1,
                    location.getBlockZ()).getType();
            return ground.isSolid() && !isLiquidMaterial(ground) && isSafeBodyBlock(feet) && isSafeBodyBlock(head);
        }

        private boolean sameBlock(Location first, Location second) {
            return first.getWorld() == second.getWorld()
                    && first.getBlockX() == second.getBlockX()
                    && first.getBlockY() == second.getBlockY()
                    && first.getBlockZ() == second.getBlockZ();
        }

        @EventHandler
        public void cancelHomeTeleportWhenMoving(PlayerMoveEvent event) {
            PendingHomeTeleport pending = pendingHomeTeleports.get(event.getPlayer().getUniqueId());
            Location to = event.getTo();
            Location from = event.getFrom();
            if (pending == null || to == null
                    || (from.getX() == to.getX() && from.getY() == to.getY() && from.getZ() == to.getZ())) {
                return;
            }
            pendingHomeTeleports.remove(event.getPlayer().getUniqueId(), pending);
            event.getPlayer().sendMessage(ChatColor.RED + "Home teleport cancelled because you moved.");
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
        if (command.equals("home")) {
            event.setCancelled(true);
            handleHomeCommand(player, Arrays.copyOfRange(parts, 1, parts.length));
        } else if (command.equals("tp") || command.equals("teleport")) {
            if (player.isOp() || player.hasPermission("xyloragamehub.tp.bypass")) {
                return;
            }
            event.setCancelled(true);
            sendTeleportRequest(player, parts);
        } else if (command.equals("tpaccept")) {
            event.setCancelled(true);
            TeleportRequest request = teleportRequests.get(player.getUniqueId());
            if (request != null && System.currentTimeMillis() >= request.expiresAt) {
                teleportRequests.remove(player.getUniqueId(), request);
                player.sendMessage(ChatColor.RED + "That teleport request has expired.");
            } else if (request != null && isMatchingRequest(player, request, parts)) {
                acceptTeleportRequest(player, request);
            } else {
                player.sendMessage(ChatColor.RED + "You have no matching pending teleport request.");
            }
        } else if (command.equals("tpdeny")) {
            event.setCancelled(true);
            TeleportRequest request = teleportRequests.get(player.getUniqueId());
            if (request != null && System.currentTimeMillis() >= request.expiresAt) {
                teleportRequests.remove(player.getUniqueId(), request);
                player.sendMessage(ChatColor.RED + "That teleport request has expired.");
            } else if (request != null && isMatchingRequest(player, request, parts)) {
                denyTeleportRequest(player, request);
            } else {
                player.sendMessage(ChatColor.RED + "You have no matching pending teleport request.");
            }
        }
    }

    private void sendTeleportRequest(Player requester, String[] parts) {
        if (parts.length != 2) {
            requester.sendMessage(ChatColor.YELLOW + "Use /tp <player> to request permission to teleport.");
            requester.sendMessage(ChatColor.GRAY + "The other player must accept with /tpaccept.");
            return;
        }
        if (!isWorld(requester.getWorld(), SURVIVAL_NAME)) {
            requester.sendMessage(ChatColor.RED + "Teleport requests are available only in Survival.");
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
        if (!isWorld(target.getWorld(), SURVIVAL_NAME)) {
            requester.sendMessage(ChatColor.RED + "Teleport requests can only target players in Survival.");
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
        if (!isWorld(target.getWorld(), SURVIVAL_NAME) || !isWorld(requester.getWorld(), SURVIVAL_NAME)) {
            target.sendMessage(ChatColor.RED + "Both players must be in Survival to accept a teleport request.");
            requester.sendMessage(ChatColor.RED + "Teleport request failed because a player left Survival.");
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

    private void handleClanCommand(Player player, String[] args) {
        if (args.length == 0 || args[0].equalsIgnoreCase("help")) {
            player.sendMessage(ChatColor.GREEN + "Clan: /clan create <name>, invite <player>, accept, leave, kick <player>, disband, info, friendlyfire <on|off>");
            return;
        }
        if (!isWorld(player.getWorld(), SURVIVAL_NAME)) {
            player.sendMessage(ChatColor.RED + "Clan commands are available only in Survival.");
            return;
        }
        UUID playerId = player.getUniqueId();
        String clanName = getClanName(playerId);
        switch (args[0].toLowerCase(java.util.Locale.ROOT)) {
            case "create":
                if (args.length == 2 && args[1].length() > 5) {
                    player.sendMessage(ChatColor.RED + "Clan name can only be 5 letters or less.");
                } else if (args.length != 2 || !args[1].matches("[A-Za-z0-9_-]{3,5}")) {
                    player.sendMessage(ChatColor.YELLOW + "Use /clan create <3-5 character name>.");
                } else if (clanName != null) {
                    player.sendMessage(ChatColor.RED + "Leave your current clan before creating another.");
                } else if (playerData.contains(clanPath(args[1]))) {
                    player.sendMessage(ChatColor.RED + "That clan name is already in use.");
                } else {
                    String normalized = args[1].toLowerCase(java.util.Locale.ROOT);
                    String path = clanPath(normalized);
                    playerData.set(path + ".name", args[1]);
                    playerData.set(path + ".leader", playerId.toString());
                    playerData.set(path + ".members." + playerId, true);
                    playerData.set(path + ".friendly-fire", false);
                    dataDirty = true;
                    savePlayerData();
                    player.sendMessage(ChatColor.GREEN + "Created clan " + args[1] + ".");
                }
                return;
            case "invite":
                if (args.length != 2 || clanName == null || !isClanLeader(playerId, clanName)) {
                    player.sendMessage(ChatColor.YELLOW + "Only a clan leader can use /clan invite <player>.");
                } else {
                    Player invitee = findOnlinePlayer(args[1]);
                    if (invitee == null || invitee.equals(player)
                            || !isWorld(invitee.getWorld(), SURVIVAL_NAME)) {
                        player.sendMessage(ChatColor.RED + "Invite an online Survival player other than yourself.");
                    } else if (getClanName(invitee.getUniqueId()) != null) {
                        player.sendMessage(ChatColor.RED + "That player is already in a clan.");
                    } else {
                        String normalized = clanName.toLowerCase(java.util.Locale.ROOT);
                        clanInvitations.put(invitee.getUniqueId(),
                                new ClanInvitation(normalized, playerId,
                                        System.currentTimeMillis() + CLAN_INVITE_TIMEOUT_MILLIS));
                        invitee.sendMessage(ChatColor.YELLOW + player.getName() + " invited you to " + clanName + ".");
                        invitee.sendMessage(ChatColor.GRAY + "Use /clan accept within 2 minutes.");
                        player.sendMessage(ChatColor.GREEN + "Clan invitation sent to " + invitee.getName() + ".");
                    }
                }
                return;
            case "accept":
                ClanInvitation invitation = clanInvitations.remove(playerId);
                if (args.length != 1 || invitation == null || System.currentTimeMillis() >= invitation.expiresAt
                        || getClanName(playerId) != null || !playerData.contains(clanPath(invitation.clanName))) {
                    player.sendMessage(ChatColor.RED + "You have no valid clan invitation.");
                } else {
                    String path = clanPath(invitation.clanName);
                    playerData.set(path + ".members." + playerId, true);
                    dataDirty = true;
                    savePlayerData();
                    player.sendMessage(ChatColor.GREEN + "You joined "
                            + playerData.getString(path + ".name", invitation.clanName) + ".");
                }
                return;
            case "leave":
                if (args.length != 1 || clanName == null) {
                    player.sendMessage(ChatColor.RED + "You are not in a clan.");
                } else if (isClanLeader(playerId, clanName)) {
                    player.sendMessage(ChatColor.RED + "The leader must use /clan disband.");
                } else {
                    playerData.set(clanPath(clanName) + ".members." + playerId, null);
                    dataDirty = true;
                    savePlayerData();
                    player.sendMessage(ChatColor.YELLOW + "You left " + clanName + ".");
                }
                return;
            case "kick":
                if (clanName == null || !isClanLeader(playerId, clanName)) {
                    player.sendMessage(ChatColor.RED + "Only your clan leader can kick members.");
                } else if (args.length != 2) {
                    player.sendMessage(ChatColor.YELLOW + "Use /clan kick <player>.");
                } else {
                    UUID target = null;
                    org.bukkit.configuration.ConfigurationSection members =
                            playerData.getConfigurationSection(clanPath(clanName) + ".members");
                    if (members != null) {
                        for (String key : members.getKeys(false)) {
                            try {
                                UUID memberId = UUID.fromString(key);
                                String memberName = Bukkit.getOfflinePlayer(memberId).getName();
                                if (memberName != null && memberName.equalsIgnoreCase(args[1])) {
                                    target = memberId;
                                    break;
                                }
                            } catch (IllegalArgumentException ignored) {
                                // not a member UUID
                            }
                        }
                    }
                    if (target == null) {
                        player.sendMessage(ChatColor.RED + args[1] + " is not in your clan.");
                    } else if (target.equals(playerId)) {
                        player.sendMessage(ChatColor.RED + "You can't kick yourself. Use /clan disband to close the clan.");
                    } else {
                        playerData.set(clanPath(clanName) + ".members." + target, null);
                        dataDirty = true;
                        savePlayerData();
                        player.sendMessage(ChatColor.GREEN + "Kicked " + args[1] + " from " + clanName + ".");
                        Player kicked = Bukkit.getPlayer(target);
                        if (kicked != null) {
                            kicked.sendMessage(ChatColor.RED + "You were kicked from the clan " + clanName + ".");
                        }
                    }
                }
                return;
            case "disband":
                if (args.length != 1 || clanName == null || !isClanLeader(playerId, clanName)) {
                    player.sendMessage(ChatColor.RED + "Only your clan leader can disband the clan.");
                } else {
                    for (Player online : Bukkit.getOnlinePlayers()) {
                        if (clanName.equalsIgnoreCase(getClanName(online.getUniqueId()))) {
                            online.sendMessage(ChatColor.RED + "Your clan was disbanded.");
                        }
                    }
                    playerData.set(clanPath(clanName), null);
                    dataDirty = true;
                    savePlayerData();
                }
                return;
            case "friendlyfire":
                if (args.length != 2 || clanName == null || !isClanLeader(playerId, clanName)
                        || !(args[1].equalsIgnoreCase("on") || args[1].equalsIgnoreCase("off"))) {
                    player.sendMessage(ChatColor.YELLOW + "Clan leaders can use /clan friendlyfire <on|off>.");
                } else {
                    boolean enabled = args[1].equalsIgnoreCase("on");
                    playerData.set(clanPath(clanName) + ".friendly-fire", enabled);
                    dataDirty = true;
                    savePlayerData();
                    player.sendMessage(ChatColor.GREEN + "Clan friendly fire is now "
                            + (enabled ? "enabled." : "disabled."));
                }
                return;
            case "info":
                if (args.length != 1 || clanName == null) {
                    player.sendMessage(ChatColor.RED + "You are not in a clan.");
                } else {
                    String path = clanPath(clanName);
                    org.bukkit.configuration.ConfigurationSection members =
                            playerData.getConfigurationSection(path + ".members");
                    int memberCount = members == null ? 0 : members.getKeys(false).size();
                    player.sendMessage(ChatColor.GREEN + "Clan " + playerData.getString(path + ".name", clanName)
                            + " | leader: " + getNameForUuid(playerData.getString(path + ".leader", ""))
                            + " | members: " + memberCount
                            + " | friendly fire: " + (playerData.getBoolean(path + ".friendly-fire") ? "on" : "off"));
                }
                return;
            default:
                player.sendMessage(ChatColor.YELLOW + "Use /clan help for clan commands.");
        }
    }

    private String clanPath(String name) {
        return "clans." + name.toLowerCase(java.util.Locale.ROOT);
    }

    public boolean sameClan(UUID first, UUID second) {
        String clan = getClanName(first);
        return clan != null && clan.equalsIgnoreCase(getClanName(second));
    }

    // Locator bar (the strip above the XP bar): nobody is shown to others, only clanmates see each other
    private final Map<UUID, Set<UUID>> locatorShown = new HashMap<>();
    private final Set<UUID> locatorHidden = new HashSet<>();
    private final net.minecraft.world.waypoints.Waypoint.Icon locatorIcon = new net.minecraft.world.waypoints.Waypoint.Icon();

    private void sendLocatorPacket(Player viewer, net.minecraft.network.protocol.game.ClientboundTrackedWaypointPacket packet) {
        ((org.bukkit.craftbukkit.entity.CraftPlayer) viewer).getHandle().connection.send(packet);
    }

    private void updateClanLocatorBar() {
        Map<UUID, String> clanOf = new HashMap<>();
        for (Player player : Bukkit.getOnlinePlayers()) {
            org.bukkit.attribute.AttributeInstance range = player.getAttribute(org.bukkit.attribute.Attribute.WAYPOINT_TRANSMIT_RANGE);
            if (range != null && range.getBaseValue() != 0.0) {
                range.setBaseValue(0.0);
            }
            String clan = getClanName(player.getUniqueId());
            if (clan != null) {
                clanOf.put(player.getUniqueId(), clan.toLowerCase(java.util.Locale.ROOT));
            }
        }
        locatorShown.keySet().removeIf(id -> Bukkit.getPlayer(id) == null);
        for (Player viewer : Bukkit.getOnlinePlayers()) {
            Set<UUID> before = locatorShown.computeIfAbsent(viewer.getUniqueId(), k -> new HashSet<>());
            Set<UUID> now = new HashSet<>();
            String clan = clanOf.get(viewer.getUniqueId());
            if (clan != null && viewer.getGameMode() != GameMode.SPECTATOR) {
                for (Player mate : Bukkit.getOnlinePlayers()) {
                    if (mate.equals(viewer) || !clan.equals(clanOf.get(mate.getUniqueId()))
                            || !mate.getWorld().equals(viewer.getWorld()) || mate.getGameMode() == GameMode.SPECTATOR
                            || mate.hasPotionEffect(org.bukkit.potion.PotionEffectType.INVISIBILITY)) {
                        continue;
                    }
                    Location at = mate.getLocation();
                    net.minecraft.core.Vec3i pos = new net.minecraft.core.Vec3i(at.getBlockX(), at.getBlockY(), at.getBlockZ());
                    sendLocatorPacket(viewer, before.contains(mate.getUniqueId())
                            ? net.minecraft.network.protocol.game.ClientboundTrackedWaypointPacket.updateWaypointPosition(mate.getUniqueId(), locatorIcon, pos)
                            : net.minecraft.network.protocol.game.ClientboundTrackedWaypointPacket.addWaypointPosition(mate.getUniqueId(), locatorIcon, pos));
                    now.add(mate.getUniqueId());
                }
            }
            for (UUID gone : before) {
                if (!now.contains(gone)) {
                    sendLocatorPacket(viewer, net.minecraft.network.protocol.game.ClientboundTrackedWaypointPacket.removeWaypoint(gone));
                }
            }
            locatorShown.put(viewer.getUniqueId(), now);
        }
    }

    private String getClanName(UUID playerId) {
        for (String name : playerData.getConfigurationSection("clans") == null
                ? Collections.<String>emptySet() : playerData.getConfigurationSection("clans").getKeys(false)) {
            if (playerData.getBoolean(clanPath(name) + ".members." + playerId, false)) {
                return name;
            }
        }
        return null;
    }

    private boolean isClanLeader(UUID playerId, String clanName) {
        return playerId.toString().equals(playerData.getString(clanPath(clanName) + ".leader"));
    }

    private String getNameForUuid(String uuid) {
        try {
            Player online = Bukkit.getPlayer(UUID.fromString(uuid));
            return online == null ? uuid : online.getName();
        } catch (IllegalArgumentException exception) {
            return "unknown";
        }
    }

    @EventHandler
    public void preventClanFriendlyFire(EntityDamageByEntityEvent event) {
        if (!(event.getEntity() instanceof Player victim) || !isWorld(victim.getWorld(), SURVIVAL_NAME)) {
            return;
        }
        Player attacker = null;
        if (event.getDamager() instanceof Player directAttacker) {
            attacker = directAttacker;
        } else if (event.getDamager() instanceof Projectile projectile
                && projectile.getShooter() instanceof Player projectileShooter) {
            attacker = projectileShooter;
        }
        if (attacker == null || !isWorld(attacker.getWorld(), SURVIVAL_NAME)) {
            return;
        }
        String victimClan = getClanName(victim.getUniqueId());
        if (victimClan != null && victimClan.equalsIgnoreCase(getClanName(attacker.getUniqueId()))
                && !playerData.getBoolean(clanPath(victimClan) + ".friendly-fire", false)) {
            event.setCancelled(true);
        }
    }

    @EventHandler
    public void onNpcClick(PlayerInteractEntityEvent event) {
        if (!(event.getRightClicked() instanceof Mannequin)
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
            enterSurvival(player);
        } else if (name.contains("ONEBLOCK")) {
            joinOneBlock(player);
        } else if (name.contains("PROP HUNT")) {
            propHunt.join(player);
        } else if (name.contains("PVP") || name.contains("DUELS")) {
            player.sendMessage(ChatColor.YELLOW + "Coming soon!");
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

    @EventHandler(priority = EventPriority.HIGHEST)
    public void keepOneBlockCoreStationary(BlockPhysicsEvent event) {
        if (isOneBlockCore(event.getBlock().getLocation())
                && isFallingBlockMaterial(event.getBlock().getType())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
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
        getServer().getScheduler().runTaskLater(this, () -> {
            deathsAwaitingRespawn.remove(player.getUniqueId());
            if (player.isOnline()) {
                saveGameState(player, gameForWorld(player.getWorld()));
            }
        }, 2L);
        boolean voidDeath = oneBlockVoidDeaths.remove(player.getUniqueId());
        UUID hostIsland = isWorld(player.getWorld(), ONEBLOCK_NAME) ? activeIsland(player.getUniqueId()) : null;
        if (hostIsland != null) {
            Location host = islandLocation(hostIsland, 2.5);
            host.getWorld().getChunkAt(host.getBlockX() >> 4, host.getBlockZ() >> 4);
            ensureOneBlockBlock(hostIsland);
            event.setRespawnLocation(host);
            getServer().getScheduler().runTaskLater(this, () -> {
                if (player.isOnline()) {
                    player.setGameMode(GameMode.SURVIVAL);
                    player.sendMessage(ChatColor.GREEN + "You respawned on the island you were invited to. Type /ob to return to your own.");
                }
            }, 1L);
            return;
        }
        if (voidDeath) {
            World oneBlock = Bukkit.getWorld(ONEBLOCK_NAME);
            if (oneBlock == null) {
                getLogger().severe("Could not respawn a OneBlock void-fall player: OneBlock world is unavailable.");
            } else {
                ensureIsland(player.getUniqueId());
                Location island = islandLocation(player.getUniqueId(), 0.0);
                int blockX = island.getBlockX();
                int blockZ = island.getBlockZ();
                oneBlock.getChunkAt(blockX >> 4, blockZ >> 4);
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
                    player.sendMessage(ChatColor.GREEN
                            + "You fell into the void and respawned at your OneBlock island.");
                    sendGameJoinTitle(player, "ONEBLOCK", "/ob help");
                }, 1L);
                return;
            }
        }

        World lobby = Bukkit.getWorld(LOBBY_NAME);
        if (lobby == null) {
            getLogger().severe("Could not send a respawning player to the lobby: lobby world is unavailable.");
            return;
        }
        event.setRespawnLocation(lobby.getSpawnLocation());
        getServer().getScheduler().runTaskLater(this, () -> {
            if (!player.isOnline()) {
                return;
            }
            loadGameState(player, "lobby");
            player.setGameMode(GameMode.ADVENTURE);
            player.sendMessage(ChatColor.GREEN + "You respawned at the hub. Use /hub or choose a game NPC.");
        }, 1L);
    }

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
        event.setDropItems(false);
        event.setExpToDrop(0);
        int breaks;
        try {
        Block oneBlock = event.getBlock();
        Material brokenType = oneBlock.getType();
        Location dropLocation = oneBlock.getLocation().add(0.5, 1.1, 0.5);
        if (oneBlock.getType() == Material.CHEST && oneBlock.getState() instanceof Chest chest) {
            for (ItemStack drop : chest.getBlockInventory().getContents()) {
                if (drop != null && drop.getType() != Material.AIR) {
                    oneBlock.getWorld().dropItem(dropLocation, drop.clone(),
                            item -> item.setVelocity(new org.bukkit.util.Vector(0.0, 0.2, 0.0)));
                }
            }
        } else {
            for (ItemStack drop : oneBlock.getDrops(player.getInventory().getItemInMainHand(), player)) {
                if (drop == null || drop.getType() == Material.AIR) {
                    continue;
                }
                oneBlock.getWorld().dropItem(dropLocation, drop,
                        item -> item.setVelocity(new org.bukkit.util.Vector(0.0, 0.2, 0.0)));
            }
        }
        damageCoreTool(player);
        breaks = getBreaks(owner) + 1;
        playerData.set(playerPath(owner, "breaks"), breaks);
        boolean chestSpawn = brokenType != Material.CHEST && ThreadLocalRandom.current().nextInt(20) == 0;
        playerData.set(playerPath(owner, ONEBLOCK_CHEST_LOOT_KEY), null);
        Material next = chestSpawn ? Material.CHEST : nextProgressBlock(breaks, brokenType);
        playerData.set(playerPath(owner, "block-type"), next.name());
        dataDirty = true;
        setBlock(oneBlock.getWorld(), blockLocation.getBlockX(), blockLocation.getBlockY(),
                blockLocation.getBlockZ(), next);
        if (chestSpawn) {
            populateOneBlockChest(blockLocation);
            playerData.set(playerPath(owner, ONEBLOCK_CHEST_LOOT_KEY), 1);
            dataDirty = true;
            player.playSound(blockLocation, org.bukkit.Sound.BLOCK_CHEST_OPEN, 0.8F, 1.15F);
            for (Player viewer : Bukkit.getOnlinePlayers()) {
                if (viewer.getWorld() == blockLocation.getWorld()
                        && canManageIsland(owner, viewer.getUniqueId())) {
                    viewer.sendMessage(ChatColor.GOLD + "A supply chest appeared at the OneBlock!");
                }
            }
        }
        synchronizeOneBlockBreak(blockLocation);
        getServer().getScheduler().runTaskLater(this, () -> {
            synchronizeOneBlockBreak(blockLocation);
            regeneratingBlocks.remove(blockLocation);
        }, 1L);
        } catch (RuntimeException exception) {
            regeneratingBlocks.remove(blockLocation);
            ensureOneBlockBlock(owner);
            throw exception;
        }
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
        Block block = location.getBlock();
        BlockData data = block.getBlockData();
        for (Player online : Bukkit.getOnlinePlayers()) {
            if (online.getWorld() == world && online.getLocation().distanceSquared(location) <= 64.0 * 64.0) {
                online.sendBlockDamage(location, 0.0F);
                online.sendBlockChange(location, data);
            }
        }
    }

    private void showOneBlockCoreEffects() {
        World world = Bukkit.getWorld(ONEBLOCK_NAME);
        if (world == null) {
            return;
        }
        Set<UUID> shown = new HashSet<>();
        for (Player player : world.getPlayers()) {
            UUID owner = findIslandOwner(player.getLocation());
            if (owner == null || !shown.add(owner)) {
                continue;
            }
            Location center = islandLocation(owner, 0.0).add(0.5, 0.75, 0.5);
            for (int point = 0; point < 8; point++) {
                double angle = Math.PI * 2.0 * point / 8.0;
                world.spawnParticle(Particle.END_ROD,
                        center.clone().add(Math.cos(angle) * 0.75, Math.sin(angle) * 0.25,
                                Math.sin(angle) * 0.75),
                        1, 0, 0, 0, 0);
            }
        }
    }

    private Material nextProgressBlock(int breaks) {
        return nextProgressBlock(breaks, null);
    }

    private Material nextProgressBlock(int breaks, Material previous) {
        int levelIndex = getOneBlockLevelIndex(breaks);
        int levelStart = ONEBLOCK_LEVEL_STARTS[levelIndex];
        Material[] blocks = ONEBLOCK_LEVEL_BLOCKS[levelIndex];
        int previousIndex = -1;
        if (previous != null) {
            for (int index = 0; index < blocks.length; index++) {
                if (blocks[index] == previous) {
                    previousIndex = index;
                    break;
                }
            }
        }
        if (previousIndex < 0 || blocks.length < 2) {
            return blocks[ThreadLocalRandom.current().nextInt(blocks.length)];
        }
        int nextIndex = ThreadLocalRandom.current().nextInt(blocks.length - 1);
        if (nextIndex >= previousIndex) {
            nextIndex++;
        }
        return blocks[nextIndex];
    }

    private void populateOneBlockChest(Location location) {
        Block block = location.getBlock();
        if (!(block.getState() instanceof Chest chest)) {
            throw new IllegalStateException("OneBlock chest state was unavailable at " + location);
        }
        chest.clearLootTable();
        var inventory = chest.getSnapshotInventory();
        inventory.clear();
        Material[] food = {
            Material.BREAD, Material.COOKED_BEEF, Material.COOKED_PORKCHOP, Material.BAKED_POTATO,
            Material.COOKED_CHICKEN, Material.CARROT, Material.APPLE, Material.COOKED_MUTTON, Material.COOKED_RABBIT
        };
        Set<Integer> used = new HashSet<>();
        for (int slot = 0; slot < 3; slot++) {
            Material type = food[ThreadLocalRandom.current().nextInt(food.length)];
            int foodSlot;
            do {
                foodSlot = ThreadLocalRandom.current().nextInt(inventory.getSize());
            } while (!used.add(foodSlot));
            inventory.setItem(foodSlot, new ItemStack(type, ThreadLocalRandom.current().nextInt(2, 5)));
        }
        Material[] caveLoot = {
            Material.TORCH, Material.COAL, Material.IRON_INGOT, Material.GOLD_INGOT, Material.BONE,
            Material.STRING, Material.WHEAT_SEEDS, Material.OAK_PLANKS, Material.GLOW_BERRIES,
            Material.MELON_SEEDS, Material.RAIL, Material.NAME_TAG
        };
        for (int index = 0; index < 5; index++) {
            int slot;
            do {
                slot = ThreadLocalRandom.current().nextInt(inventory.getSize());
            } while (!used.add(slot));
            Material type = caveLoot[ThreadLocalRandom.current().nextInt(caveLoot.length)];
            inventory.setItem(slot, new ItemStack(type, ThreadLocalRandom.current().nextInt(1, 5)));
        }
        if (!chest.update(true, true)) {
            throw new IllegalStateException("Could not save OneBlock chest contents at " + location);
        }
        if (!(block.getState() instanceof Chest savedChest)
                || !hasOneBlockFood(savedChest.getBlockInventory().getContents())) {
            throw new IllegalStateException("OneBlock chest contents did not persist at " + location);
        }
    }

    private boolean hasOneBlockFood(ItemStack[] contents) {
        for (ItemStack item : contents) {
            if (item != null && switch (item.getType()) {
                case BREAD, COOKED_BEEF, COOKED_PORKCHOP, BAKED_POTATO, COOKED_CHICKEN,
                        CARROT, APPLE, COOKED_MUTTON, COOKED_RABBIT -> true;
                default -> false;
            }) {
                return true;
            }
        }
        return false;
    }

    private void ensureOneBlockChestLoot(UUID owner, Location center) {
        String path = playerPath(owner, ONEBLOCK_CHEST_LOOT_KEY);
        if (center.getBlock().getType() != Material.CHEST) {
            return;
        }
        if (playerData.getInt(path, 0) >= 1
                && center.getBlock().getState() instanceof Chest chest
                && hasOneBlockFood(chest.getBlockInventory().getContents())) {
            return;
        }
        if (center.getBlock().getState() instanceof Chest chest
                && playerData.getInt(path, 0) < 1
                && hasOneBlockFood(chest.getBlockInventory().getContents())) {
            playerData.set(path, 1);
            dataDirty = true;
            return;
        }
        populateOneBlockChest(center);
        playerData.set(path, 1);
        dataDirty = true;
    }

    private void spawnOneBlockAnimals() {
        World world = Bukkit.getWorld(ONEBLOCK_NAME);
        if (world == null || world.getDifficulty() == org.bukkit.Difficulty.PEACEFUL
                || !world.getGameRuleValue(GameRule.DO_MOB_SPAWNING)) {
            return;
        }
        Set<UUID> checkedIslands = new HashSet<>();
        EntityType[] animals = {EntityType.COW, EntityType.PIG, EntityType.SHEEP, EntityType.CHICKEN};
        for (Player player : world.getPlayers()) {
            UUID owner = findIslandOwner(player.getLocation());
            if (owner == null || !checkedIslands.add(owner)) {
                continue;
            }
            Location center = islandLocation(owner, 0.0);
            if (world.getNearbyEntities(center, 24, 16, 24,
                    entity -> entity instanceof org.bukkit.entity.Animals).size() >= 4) {
                continue;
            }
            spawnSpot:
            for (int x = -8; x <= 8; x++) {
                for (int z = -8; z <= 8; z++) {
                    Block ground = world.getBlockAt(center.getBlockX() + x, ISLAND_Y, center.getBlockZ() + z);
                    if (ground.getType() != Material.GRASS_BLOCK || ground.getLightFromSky() < 9
                            || !ground.getRelative(0, 1, 0).getType().isAir()
                            || !ground.getRelative(0, 2, 0).getType().isAir()) {
                        continue;
                    }
                    int grass = 0;
                    for (int dx = 0; dx < 4; dx++) {
                        for (int dz = 0; dz < 4; dz++) {
                            if (world.getBlockAt(ground.getX() + dx, ISLAND_Y, ground.getZ() + dz).getType()
                                    == Material.GRASS_BLOCK) {
                                grass++;
                            }
                        }
                    }
                    if (grass >= 12) {
                        world.spawnEntity(ground.getRelative(0, 1, 0).getLocation().add(0.5, 0, 0.5),
                                animals[ThreadLocalRandom.current().nextInt(animals.length)]);
                        break spawnSpot;
                    }
                }
            }
        }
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
        playerData.set(playerPath(uuid, ACTIVE_ISLAND_KEY), null);
        dataDirty = true;
        ensureIsland(uuid);
        ensureOneBlockBlock(uuid);
        if (teleportToGame(player, "oneblock", islandLocation(uuid, 0.0), GameMode.SURVIVAL, true)) {
            int level = getOneBlockLevelIndex(getBreaks(uuid));
            player.sendMessage(ChatColor.GREEN + "Welcome to OneBlock Level " + (level + 1) + ": "
                    + ONEBLOCK_LEVEL_NAMES[level] + ". Your progress bar is shown above.");
            player.sendMessage(ChatColor.GRAY + "Use /hub or choose a game NPC to return to the hub.");
            player.sendMessage(ChatColor.GRAY + "Type /ob help for the list of OneBlock commands.");
            sendGameJoinTitle(player, "ONEBLOCK", "/ob help");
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
        if (ownerId.equals(activeIsland(member.getUniqueId()))) {
            owner.sendMessage(ChatColor.YELLOW + member.getName() + " is already on your island.");
            return;
        }

        UUID memberId = member.getUniqueId();
        IslandInvite pending = islandInvites.get(memberId);
        if (pending != null && pending.owner.equals(ownerId)) {
            owner.sendMessage(ChatColor.RED + "You already sent " + member.getName() + " an invite.");
            return;
        }
        IslandInvite invite = new IslandInvite(ownerId);
        islandInvites.put(memberId, invite);
        owner.sendMessage(ChatColor.GREEN + "Invite sent to " + member.getName() + ". They have 30 seconds to answer.");
        member.sendMessage(ChatColor.GREEN + owner.getName() + " invited you to their OneBlock island.");
        member.sendMessage(ChatColor.YELLOW + "Type /ob invite accept or /ob invite deny within 30 seconds.");
        getServer().getScheduler().runTaskLater(this, () -> {
            if (islandInvites.remove(memberId, invite)) {
                Player onlineOwner = Bukkit.getPlayer(ownerId);
                if (onlineOwner != null) {
                    onlineOwner.sendMessage(ChatColor.RED + member.getName() + " didn't answer your island invite.");
                }
                Player onlineMember = Bukkit.getPlayer(memberId);
                if (onlineMember != null) {
                    onlineMember.sendMessage(ChatColor.GRAY + "The island invite from " + owner.getName() + " expired.");
                }
            }
        }, ISLAND_INVITE_TIMEOUT_TICKS);
    }

    private UUID activeIsland(UUID member) {
        String path = playerPath(member, ACTIVE_ISLAND_KEY);
        String saved = playerData.getString(path, null);
        if (saved == null) {
            return null;
        }
        try {
            UUID owner = UUID.fromString(saved);
            if (!owner.equals(member) && hasIsland(owner) && canManageIsland(owner, member)) {
                return owner;
            }
        } catch (IllegalArgumentException exception) {
            getLogger().warning("Ignoring an invalid active island for " + member + ".");
        }
        playerData.set(path, null);
        dataDirty = true;
        return null;
    }

    private void answerIslandInvite(Player member, boolean accept) {
        IslandInvite invite = islandInvites.remove(member.getUniqueId());
        if (invite == null) {
            member.sendMessage(ChatColor.RED + "You have no pending island invite.");
            return;
        }
        Player owner = Bukkit.getPlayer(invite.owner);
        if (!accept) {
            member.sendMessage(ChatColor.GRAY + "Island invite denied.");
            if (owner != null) {
                owner.sendMessage(ChatColor.RED + member.getName() + " denied your island invite.");
            }
            return;
        }
        playerData.set(playerPath(invite.owner, ISLAND_MEMBERS_KEY + "." + member.getUniqueId()), true);
        dataDirty = true;
        savePlayerData();
        if (!hasIsland(invite.owner)) {
            member.sendMessage(ChatColor.RED + "That island no longer exists.");
            return;
        }
        playerData.set(playerPath(member.getUniqueId(), ACTIVE_ISLAND_KEY), invite.owner.toString());
        dataDirty = true;
        member.sendMessage(ChatColor.GREEN + "Island invite accepted. You are now on "
                + (owner != null ? owner.getName() + "'s" : "the") + " OneBlock island.");
        member.sendMessage(ChatColor.YELLOW + "Type /ob to return to your own OneBlock island.");
        if (owner != null) {
            owner.sendMessage(ChatColor.GREEN + member.getName() + " accepted your invite and can now build on your island.");
        }
        teleportToGame(member, "oneblock", islandLocation(invite.owner, 2.5), GameMode.SURVIVAL, true);
        sendGameJoinTitle(member, "ONEBLOCK", "/ob help");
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
                world.getChunkAt(chunkX, chunkZ);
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
        playerData.set(playerPath(uuid, "block-type"), Material.GRASS_BLOCK.name());
        playerData.set(playerPath(uuid, ONEBLOCK_PROGRESSION_KEY), 1);
        dataDirty = true;
        world.getBlockAt(centerX, ISLAND_Y, centerZ).setType(Material.GRASS_BLOCK, false);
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

    void sendToLobby(Player player) {
        World lobby = Bukkit.getWorld(LOBBY_NAME);
        if (lobby == null) {
            player.sendMessage(ChatColor.RED + "The spawn island is unavailable. Please contact an administrator.");
            return;
        }
        if (teleportToGame(player, "lobby", lobby.getSpawnLocation(), GameMode.ADVENTURE, true)) {
            sendGameJoinTitle(player, "XYLORA", "Spawn hub");
        } else {
            player.sendMessage(ChatColor.RED + "Could not return you to the spawn hub.");
        }
    }

    private String gameForWorld(World world) {
        if (isWorld(world, LOBBY_NAME)) {
            return "lobby";
        }
        if (isWorld(world, ONEBLOCK_NAME) || isWorld(world, ONEBLOCK_NETHER_NAME)) {
            return "oneblock";
        }
        if (isWorld(world, PropHunt.WORLD)) {
            return "prophunt";
        }
        return "survival";
    }

    boolean teleportToGame(Player player, String game, Location destination, GameMode mode,
            boolean persistCurrentState) {
        String currentGame = gameForWorld(player.getWorld());
        if (!currentGame.equals(game) && persistCurrentState) {
            saveGameState(player, currentGame);
            if (currentGame.equals("survival")) {
                saveSurvivalLocation(player);
            }
        }
        gameSwitching.add(player.getUniqueId());
        try {
            if (!player.teleport(destination)) {
                return false;
            }
            if (!currentGame.equals(game)) {
                loadGameState(player, game);
            }
            activeGame.put(player.getUniqueId(), game);
        } finally {
            gameSwitching.remove(player.getUniqueId());
        }
        if (!game.equals("lobby")) {
            scheduleStuckCheck(player, destination);
        }
        if (!game.equals("lobby") && !currentGame.equals(game)) {
            player.sendMessage(net.kyori.adventure.text.Component.text("Need help? Type ",
                    net.kyori.adventure.text.format.NamedTextColor.GRAY)
                    .append(net.kyori.adventure.text.Component.text("/commands",
                            net.kyori.adventure.text.format.NamedTextColor.GREEN)
                            .clickEvent(net.kyori.adventure.text.event.ClickEvent.runCommand("/commands")))
                    .append(net.kyori.adventure.text.Component.text(" to see every command (click here).",
                            net.kyori.adventure.text.format.NamedTextColor.GRAY)));
        }
        player.setGameMode(mode);
        player.setFlying(false);
        player.setAllowFlight(false);
        player.setWalkSpeed(0.2F);
        player.setFlySpeed(0.1F);
        savePlayerData();
        return true;
    }

    private void removeLobbyPortals(World lobby) {
        Location spawn = lobby.getSpawnLocation();
        int cx = spawn.getBlockX() >> 4, cz = spawn.getBlockZ() >> 4;
        int removed = 0;
        for (int chunkX = cx - 8; chunkX <= cx + 8; chunkX++) {
            for (int chunkZ = cz - 8; chunkZ <= cz + 8; chunkZ++) {
                if (!lobby.isChunkGenerated(chunkX, chunkZ)) {
                    continue;
                }
                org.bukkit.Chunk chunk = lobby.getChunkAt(chunkX, chunkZ);
                for (int x = 0; x < 16; x++) {
                    for (int z = 0; z < 16; z++) {
                        for (int y = lobby.getMinHeight(); y <= HUB_Y + 60; y++) {
                            Block block = chunk.getBlock(x, y, z);
                            if (block.getType() != Material.NETHER_PORTAL) {
                                continue;
                            }
                            for (int dx = -2; dx <= 2; dx++) {
                                for (int dy = -2; dy <= 2; dy++) {
                                    for (int dz = -2; dz <= 2; dz++) {
                                        Block near = block.getRelative(dx, dy, dz);
                                        if (near.getType() == Material.NETHER_PORTAL || near.getType() == Material.OBSIDIAN
                                                || near.getType() == Material.CRYING_OBSIDIAN) {
                                            near.setType(Material.AIR, false);
                                            removed++;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        removed += clearPortalRemnants(lobby, spawn);
        if (removed > 0) {
            getLogger().info("Removed " + removed + " hub portal blocks.");
        }
    }

    private int clearPortalRemnants(World lobby, Location spawn) {
        int minX = Integer.MAX_VALUE, maxX = Integer.MIN_VALUE, minZ = Integer.MAX_VALUE, maxZ = Integer.MIN_VALUE;
        int count = 0;
        int sx = spawn.getBlockX(), sz = spawn.getBlockZ();
        for (int x = sx - 48; x <= sx + 48; x++) {
            for (int z = sz - 48; z <= sz + 48; z++) {
                if (!lobby.isChunkLoaded(x >> 4, z >> 4)) {
                    continue;
                }
                for (int y = HUB_Y - 70; y <= HUB_Y + 10; y++) {
                    Block block = lobby.getBlockAt(x, y, z);
                    Material type = block.getType();
                    if (type == Material.OBSIDIAN || type == Material.CRYING_OBSIDIAN || type == Material.NETHER_PORTAL) {
                        block.setType(Material.AIR, false);
                        count++;
                        minX = Math.min(minX, x);
                        maxX = Math.max(maxX, x);
                        minZ = Math.min(minZ, z);
                        maxZ = Math.max(maxZ, z);
                    }
                }
            }
        }
        if (count == 0) {
            return 0;
        }
        minX -= 3;
        maxX += 3;
        minZ -= 3;
        maxZ += 3;
        Map<Integer, Integer> heights = new HashMap<>();
        for (int x = minX; x <= maxX; x++) {
            for (int z = minZ; z <= maxZ; z++) {
                if (x == minX || x == maxX || z == minZ || z == maxZ) {
                    heights.merge(lobby.getHighestBlockYAt(x, z), 1, Integer::sum);
                }
            }
        }
        int ringY = heights.entrySet().stream().max(Map.Entry.comparingByValue()).get().getKey();
        for (int x = minX; x <= maxX; x++) {
            for (int z = minZ; z <= maxZ; z++) {
                int top = lobby.getHighestBlockYAt(x, z);
                for (int y = top; y > ringY; y--) {
                    Material m = lobby.getBlockAt(x, y, z).getType();
                    if (m.name().contains("MOSSY_COBBLESTONE") || m == Material.OBSIDIAN) {
                        lobby.getBlockAt(x, y, z).setType(Material.AIR, false);
                    }
                }
                top = lobby.getHighestBlockYAt(x, z);
                for (int y = top + 1; y < ringY; y++) {
                    lobby.getBlockAt(x, y, z).setType(Material.DIRT, false);
                }
                if (top <= ringY) {
                    lobby.getBlockAt(x, ringY, z).setType(Material.GRASS_BLOCK, false);
                }
            }
        }
        return count;
    }

    private String modeFor(World world) {
        String name = world.getName().toLowerCase(java.util.Locale.ROOT);
        if (name.contains("prop")) {
            return "Prop Hunt";
        }
        if (name.contains("duel")) {
            return "Duels";
        }
        if (name.contains("pvp")) {
            return "PvP";
        }
        String game = gameForWorld(world);
        return game.equals("lobby") ? "Hub" : game.equals("oneblock") ? "OneBlock" : "Survival";
    }

    private void syncPlayers() {
        int online = Bukkit.getOnlinePlayers().size();
        for (Player player : Bukkit.getOnlinePlayers()) {
            UUID id = player.getUniqueId();
            if (gameSwitching.contains(id)) {
                continue;
            }
            String game = gameForWorld(player.getWorld());
            String known = activeGame.get(id);
            if (known != null && !known.equals(game)) {
                saveGameState(player, known);
                loadGameState(player, game);
                dataDirty = true;
            }
            activeGame.put(id, game);
            if (!game.equals("lobby") && player.getGameMode() == GameMode.ADVENTURE) {
                player.setGameMode(GameMode.SURVIVAL);
            } else if (game.equals("lobby") && player.getGameMode() == GameMode.SURVIVAL) {
                player.setGameMode(GameMode.ADVENTURE);
            }
            if (!game.equals("oneblock") && playerData.getString(playerPath(id, ACTIVE_ISLAND_KEY), null) != null) {
                playerData.set(playerPath(id, ACTIVE_ISLAND_KEY), null);
                dataDirty = true;
            }
            updateSidebar(player, online);
        }
    }

    private void updateSidebar(Player player, int online) {
        List<String> lines = List.of("§7Players: §f" + online + "/" + PLAYER_CAPACITY,
                "§7Mode: §a" + modeFor(player.getWorld()));
        if (lines.equals(sidebarLines.get(player.getUniqueId()))) {
            return;
        }
        org.bukkit.scoreboard.Scoreboard board = Bukkit.getScoreboardManager().getNewScoreboard();
        org.bukkit.scoreboard.Objective objective = board.registerNewObjective("xylora",
                org.bukkit.scoreboard.Criteria.DUMMY,
                net.kyori.adventure.text.serializer.legacy.LegacyComponentSerializer.legacySection()
                        .deserialize("§a§lXYLORA"));
        objective.setDisplaySlot(org.bukkit.scoreboard.DisplaySlot.SIDEBAR);
        int score = lines.size();
        for (String line : lines) {
            objective.getScore(line).setScore(score--);
        }
        player.setScoreboard(board);
        sidebarLines.put(player.getUniqueId(), lines);
    }

    @EventHandler
    public void onWorldChange(org.bukkit.event.player.PlayerChangedWorldEvent event) {
        Player player = event.getPlayer();
        UUID id = player.getUniqueId();
        Location portal = pendingNetherEntries.remove(id);
        if (portal != null && portal.getWorld().equals(event.getFrom())
                && ((isWorld(event.getFrom(), SURVIVAL_NAME) && isWorld(player.getWorld(), SURVIVAL_NETHER_NAME))
                || (isWorld(event.getFrom(), ONEBLOCK_NAME) && isWorld(player.getWorld(), ONEBLOCK_NETHER_NAME)))) {
            String path = playerPath(id, "nether-return." + gameForWorld(event.getFrom()));
            playerData.set(path, portal);
            dataDirty = true;
        }
        if (gameSwitching.contains(id)) {
            return;
        }
        String from = activeGame.getOrDefault(id, gameForWorld(event.getFrom()));
        String to = gameForWorld(player.getWorld());
        if (!from.equals(to)) {
            saveGameState(player, from);
            loadGameState(player, to);
            dataDirty = true;
        }
        activeGame.put(id, to);
        if (!to.equals("lobby") && player.getGameMode() == GameMode.ADVENTURE) {
            player.setGameMode(GameMode.SURVIVAL);
        } else if (to.equals("lobby") && player.getGameMode() == GameMode.SURVIVAL) {
            player.setGameMode(GameMode.ADVENTURE);
        }
    }

    @EventHandler(ignoreCancelled = true)
    public void onPlayerPortal(org.bukkit.event.player.PlayerPortalEvent event) {
        // The lobby's default End has structures disabled.
        if (routeEndPortal(event, Bukkit.getWorld(SURVIVAL_NAME), Bukkit.getWorld("world_the_end"),
                Bukkit.getWorld(org.bukkit.NamespacedKey.minecraft("the_end")), getLogger())) {
            return;
        }
        if (event.getCause() != org.bukkit.event.player.PlayerTeleportEvent.TeleportCause.NETHER_PORTAL) {
            return;
        }
        Location from = event.getFrom();
        World nether = Bukkit.getWorld(ONEBLOCK_NETHER_NAME);
        World oneBlock = Bukkit.getWorld(ONEBLOCK_NAME);
        World survival = Bukkit.getWorld(SURVIVAL_NAME);
        World survivalNether = Bukkit.getWorld(SURVIVAL_NETHER_NAME);
        boolean oneBlockSide = isWorld(from.getWorld(), ONEBLOCK_NAME) || isWorld(from.getWorld(), ONEBLOCK_NETHER_NAME);
        if (!oneBlockSide && survival != null && survivalNether != null) {
            // Survival has its own nether; the default dimensions belong to the lobby.
            if (isWorld(from.getWorld(), SURVIVAL_NAME)) {
                event.setTo(new Location(survivalNether, from.getX() / 8.0, Math.max(40, Math.min(110, from.getY())),
                        from.getZ() / 8.0, from.getYaw(), from.getPitch()));
                event.setCanCreatePortal(true);
            } else if (isWorld(from.getWorld(), SURVIVAL_NETHER_NAME)) {
                Location fallback = new Location(survival, from.getX() * 8.0, Math.max(63, Math.min(120, from.getY())),
                        from.getZ() * 8.0, from.getYaw(), from.getPitch());
                event.setTo(netherReturn(event, "survival", survival, fallback));
                event.setCanCreatePortal(true);
            }
            return;
        }
        if (nether == null || oneBlock == null) {
            return;
        }
        if (isWorld(from.getWorld(), ONEBLOCK_NAME)) {
            event.setTo(new Location(nether, from.getX() / 8.0, Math.max(40, Math.min(110, from.getY())),
                    from.getZ() / 8.0, from.getYaw(), from.getPitch()));
            event.setCanCreatePortal(true);
        } else if (isWorld(from.getWorld(), ONEBLOCK_NETHER_NAME)) {
            Location fallback = new Location(oneBlock, from.getX() * 8.0, ISLAND_Y + 1, from.getZ() * 8.0,
                    from.getYaw(), from.getPitch());
            event.setTo(netherReturn(event, "oneblock", oneBlock, fallback));
            event.setCanCreatePortal(true);
        }
    }

    static boolean routeEndPortal(org.bukkit.event.player.PlayerPortalEvent event, World survival,
            World end, World legacyEnd, java.util.logging.Logger logger) {
        if (event.getCause() != org.bukkit.event.player.PlayerTeleportEvent.TeleportCause.END_PORTAL) {
            return false;
        }
        World from = event.getFrom().getWorld();
        if (SURVIVAL_NAME.equals(from.getName())) {
            if (end == null) {
                event.setCancelled(true);
                event.getPlayer().sendMessage(ChatColor.RED + "The Survival End is unavailable. Please try again later.");
                logger.severe("Cannot enter the Survival End: world_the_end is not loaded.");
            } else {
                // The world spawn can be the exit fountain; enter at the vanilla landing platform.
                event.setTo(new Location(end, 100, 49, 0, event.getFrom().getYaw(), event.getFrom().getPitch()));
            }
        } else if (from.equals(end) || from.equals(legacyEnd)) {
            if (survival == null) {
                event.setCancelled(true);
                event.getPlayer().sendMessage(ChatColor.RED + "Survival is unavailable. Please try again later.");
                logger.severe("Cannot leave the End: Survival world is not loaded.");
            } else {
                Location respawn = event.getPlayer().getRespawnLocation();
                event.setTo(respawn != null && survival.equals(respawn.getWorld())
                        ? respawn : survival.getSpawnLocation());
            }
        }
        return true;
    }

    private Location netherReturn(org.bukkit.event.player.PlayerPortalEvent event, String game, World world,
            Location fallback) {
        Location saved = playerData.getLocation(playerPath(event.getPlayer().getUniqueId(), "nether-return." + game));
        if (saved == null || !world.equals(saved.getWorld()) || saved.getBlock().getType() != Material.NETHER_PORTAL) {
            return fallback;
        }
        event.setSearchRadius(16);
        saved.setYaw(event.getFrom().getYaw());
        saved.setPitch(event.getFrom().getPitch());
        return saved;
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void rememberNetherEntry(org.bukkit.event.player.PlayerPortalEvent event) {
        if (event.getCause() != org.bukkit.event.player.PlayerTeleportEvent.TeleportCause.NETHER_PORTAL
                || event.getTo() == null) {
            return;
        }
        World from = event.getFrom().getWorld();
        World to = event.getTo().getWorld();
        if ((isWorld(from, SURVIVAL_NAME) && isWorld(to, SURVIVAL_NETHER_NAME))
                || (isWorld(from, ONEBLOCK_NAME) && isWorld(to, ONEBLOCK_NETHER_NAME))) {
            pendingNetherEntries.put(event.getPlayer().getUniqueId(), event.getFrom().clone());
        }
    }

    @EventHandler(priority = EventPriority.HIGH, ignoreCancelled = true)
    public void preventDropBurstKick(PlayerKickEvent event) {
        if (event.getCause() == PlayerKickEvent.Cause.ILLEGAL_ACTION
                && "You dropped your items too quickly (Hacking?)".equals(
                        net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer.plainText()
                                .serialize(event.reason()))) {
            event.setCancelled(true);
        }
    }

    @EventHandler
    public void onQuitCleanup(PlayerQuitEvent event) {
        UUID id = event.getPlayer().getUniqueId();
        pendingNetherEntries.remove(id);
        pendingRtp.remove(id);
        activeGame.remove(id);
        sidebars.remove(id);
        sidebarLines.remove(id);
    }

    private void damageCoreTool(Player player) {
        ItemStack tool = player.getInventory().getItemInMainHand();
        if (tool == null || tool.getType().getMaxDurability() <= 0
                || !(tool.getItemMeta() instanceof org.bukkit.inventory.meta.Damageable meta) || meta.isUnbreakable()) {
            return;
        }
        int unbreaking = tool.getEnchantmentLevel(org.bukkit.enchantments.Enchantment.UNBREAKING);
        if (unbreaking > 0 && java.util.concurrent.ThreadLocalRandom.current().nextInt(unbreaking + 1) != 0) {
            return;
        }
        meta.setDamage(meta.getDamage() + 1);
        if (meta.getDamage() >= tool.getType().getMaxDurability()) {
            player.getInventory().setItemInMainHand(null);
            player.playSound(player.getLocation(), org.bukkit.Sound.ENTITY_ITEM_BREAK, 1f, 1f);
        } else {
            tool.setItemMeta(meta);
        }
    }

    private void saveGameState(Player player, String game) {
        if (deathsAwaitingRespawn.contains(player.getUniqueId())) {
            return;
        }
        String path = playerPath(player.getUniqueId(), "games." + game);
        org.bukkit.inventory.PlayerInventory inventory = player.getInventory();
        playerData.set(path + ".storage", serializeItems(inventory.getStorageContents()));
        playerData.set(path + ".armor", serializeItems(inventory.getArmorContents()));
        ItemStack offhand = inventory.getItemInOffHand();
        playerData.set(path + ".offhand", offhand == null || offhand.getType() == Material.AIR ? null : offhand.serialize());
        playerData.set(path + ".health", Math.max(0.0, player.getHealth()));
        playerData.set(path + ".food", player.getFoodLevel());
        playerData.set(path + ".saturation", player.getSaturation());
        playerData.set(path + ".exhaustion", player.getExhaustion());
        playerData.set(path + ".level", player.getLevel());
        playerData.set(path + ".experience", player.getExp());
        playerData.set(path + ".fire-ticks", player.getFireTicks());
        List<Map<String, Object>> effects = new ArrayList<>();
        for (PotionEffect effect : player.getActivePotionEffects()) {
            effects.add(effect.serialize());
        }
        playerData.set(path + ".effects", effects);
        playerData.set(path + ".initialized", true);
        dataDirty = true;
    }

    private List<Map<String, Object>> serializeItems(ItemStack[] items) {
        List<Map<String, Object>> result = new ArrayList<>(items.length);
        for (ItemStack item : items) {
            result.add(item == null || item.getType() == Material.AIR ? null : item.serialize());
        }
        return result;
    }

    private void loadGameState(Player player, String game) {
        String path = playerPath(player.getUniqueId(), "games." + game);
        if (!playerData.getBoolean(path + ".initialized", false)) {
            clearGameInventory(player);
            playerData.set(path + ".initialized", true);
            dataDirty = true;
            return;
        }

        org.bukkit.inventory.PlayerInventory inventory = player.getInventory();
        inventory.setStorageContents(deserializeItems(player, path + ".storage",
                inventory.getStorageContents().length));
        inventory.setArmorContents(deserializeItems(player, path + ".armor", inventory.getArmorContents().length));
        Object rawOffhand = playerData.get(path + ".offhand");
        inventory.setItemInOffHand(deserializeItem(player, path + ".offhand", rawOffhand));
        for (PotionEffect effect : player.getActivePotionEffects()) {
            player.removePotionEffect(effect.getType());
        }
        for (Object rawEffect : playerData.getList(path + ".effects", Collections.emptyList())) {
            if (!(rawEffect instanceof Map<?, ?>)) {
                getLogger().warning("Skipping an invalid potion effect in " + path + ".");
                continue;
            }
            try {
                Map<String, Object> effectData = new HashMap<>();
                ((Map<?, ?>) rawEffect).forEach((key, value) -> {
                    if (key instanceof String) {
                        effectData.put((String) key, value);
                    }
                });
                player.addPotionEffect(new PotionEffect(effectData));
            } catch (IllegalArgumentException exception) {
                getLogger().warning("Skipping an invalid potion effect in " + path + ": " + exception.getMessage());
            }
        }
        player.setHealth(Math.min(player.getMaxHealth(), Math.max(1.0, playerData.getDouble(path + ".health", 20.0))));
        player.setFoodLevel(playerData.getInt(path + ".food", 20));
        player.setSaturation((float) playerData.getDouble(path + ".saturation", 5.0));
        player.setExhaustion((float) playerData.getDouble(path + ".exhaustion", 0.0));
        player.setLevel(playerData.getInt(path + ".level", 0));
        player.setExp((float) playerData.getDouble(path + ".experience", 0.0));
        player.setFireTicks(playerData.getInt(path + ".fire-ticks", 0));
    }

    private ItemStack[] deserializeItems(Player player, String path, int size) {
        ItemStack[] result = new ItemStack[size];
        List<?> items = playerData.getList(path, Collections.emptyList());
        if (items.size() > size) {
            getLogger().warning("Truncating oversized inventory state at " + path + ".");
        }
        for (int slot = 0; slot < Math.min(size, items.size()); slot++) {
            result[slot] = deserializeItem(player, path + "[" + slot + "]", items.get(slot));
        }
        return result;
    }

    private ItemStack deserializeItem(Player player, String path, Object rawItem) {
        if (rawItem == null) {
            return null;
        }
        if (rawItem instanceof ItemStack) {
            return ((ItemStack) rawItem).clone();
        }
        if (rawItem instanceof org.bukkit.configuration.ConfigurationSection) {
            rawItem = configurationSectionToMap((org.bukkit.configuration.ConfigurationSection) rawItem);
        }
        if (!(rawItem instanceof Map<?, ?>)) {
            getLogger().warning("Skipping invalid inventory data for " + player.getUniqueId() + " at " + path + ".");
            return null;
        }
        try {
            Map<String, Object> itemData = new HashMap<>();
            ((Map<?, ?>) rawItem).forEach((key, value) -> {
                if (key instanceof String) {
                    itemData.put((String) key, value);
                }
            });
            return ItemStack.deserialize(itemData);
        } catch (IllegalArgumentException exception) {
            getLogger().warning("Skipping invalid inventory data for " + player.getUniqueId() + " at " + path
                    + ": " + exception.getMessage());
            return null;
        }
    }

    private Map<String, Object> configurationSectionToMap(org.bukkit.configuration.ConfigurationSection section) {
        Map<String, Object> result = new HashMap<>();
        section.getValues(false).forEach((key, value) -> result.put(key,
                value instanceof org.bukkit.configuration.ConfigurationSection
                        ? configurationSectionToMap((org.bukkit.configuration.ConfigurationSection) value) : value));
        return result;
    }

    private void clearGameInventory(Player player) {
        player.getInventory().clear();
        player.getInventory().setArmorContents(new ItemStack[player.getInventory().getArmorContents().length]);
        player.getInventory().setItemInOffHand(null);
        for (PotionEffect effect : player.getActivePotionEffects()) {
            player.removePotionEffect(effect.getType());
        }
        player.setHealth(player.getMaxHealth());
        player.setFoodLevel(20);
        player.setSaturation(5.0F);
        player.setExhaustion(0.0F);
        player.setLevel(0);
        player.setExp(0.0F);
        player.setFireTicks(0);
    }

    private void sendGameJoinTitle(Player player, String game, String helpCommand) {
        player.sendTitle(ChatColor.GREEN + "" + ChatColor.BOLD + game,
                ChatColor.WHITE + helpCommand, 10, 40, 10);
    }

    private void sendToSurvival(Player player) {
        World survival = Bukkit.getWorld(SURVIVAL_NAME);
        if (survival == null) {
            player.sendMessage(ChatColor.RED + "The Survival world is unavailable. Please contact an administrator.");
            return;
        }
        Location spawn = survival.getSpawnLocation();
        Location safeSpawn = findSafeSurfaceLocation(survival, spawn.getBlockX(), spawn.getBlockZ(),
                spawn.getYaw(), spawn.getPitch());
        if (safeSpawn == null) {
            player.sendMessage(ChatColor.RED + "Could not find safe terrain at the Survival spawn.");
            return;
        }
        if (teleportToGame(player, "survival",
                safeSpawn, GameMode.SURVIVAL, true)) {
            player.sendMessage(ChatColor.GRAY + "Use /hub or choose a game NPC to return to the hub.");
            sendGameJoinTitle(player, "SURVIVAL", "/help");
        } else {
            player.sendMessage(ChatColor.RED + "Could not teleport you to Survival.");
        }
    }

    private void sendToSurvivalRtp(Player player, int minimumRadius, int maximumRadius) {
        World survival = Bukkit.getWorld(SURVIVAL_NAME);
        if (survival == null) {
            player.sendMessage(ChatColor.RED + "The Survival world is unavailable. Please contact an administrator.");
            return;
        }
        if (!pendingRtp.add(player.getUniqueId())) {
            player.sendMessage(ChatColor.YELLOW + "Already searching for a safe location. Please wait.");
            return;
        }
        player.sendMessage(ChatColor.GRAY + "Searching for a safe spot...");
        rtpAttempt(player, survival, minimumRadius, maximumRadius, 0);
    }

    private void rtpAttempt(Player player, World survival, int minimumRadius, int maximumRadius, int attempt) {
        if (!player.isOnline() || !pendingRtp.contains(player.getUniqueId())) {
            return;
        }
        if (attempt >= 30) {
            pendingRtp.remove(player.getUniqueId());
            Location fallback = minimumRadius < 3000
                    ? findSafeRandomLocation(survival, survival.getSpawnLocation(), 0, 300) : null;
            if (fallback != null && teleportToGame(player, "survival", fallback, GameMode.SURVIVAL, true)) {
                return;
            }
            player.sendMessage(ChatColor.RED + "Could not find a safe random Survival location. Please try again.");
            return;
        }
        ThreadLocalRandom random = ThreadLocalRandom.current();
        Location center = survival.getSpawnLocation();
        double angle = random.nextDouble() * Math.PI * 2.0;
        double radius = Math.sqrt(random.nextDouble((double) minimumRadius * minimumRadius,
                (double) maximumRadius * maximumRadius));
        int x = center.getBlockX() + (int) Math.round(Math.cos(angle) * radius);
        int z = center.getBlockZ() + (int) Math.round(Math.sin(angle) * radius);
        Location candidate = new Location(survival, x + 0.5, 0, z + 0.5);
        if (!survival.getWorldBorder().isInside(candidate)
                || (minimumRadius >= 3000 && Math.hypot(candidate.getX() - center.getX(),
                        candidate.getZ() - center.getZ()) < minimumRadius)) {
            rtpAttempt(player, survival, minimumRadius, maximumRadius, attempt + 1);
            return;
        }
        survival.getChunkAtAsync(x >> 4, z >> 4, true).whenComplete((chunk, error) -> getServer().getScheduler().runTask(this, () -> {
            if (!player.isOnline() || !pendingRtp.contains(player.getUniqueId())) {
                return;
            }
            if (error != null) {
                pendingRtp.remove(player.getUniqueId());
                getLogger().warning("Could not load a random teleport destination: " + error);
                player.sendMessage(ChatColor.RED + "Could not load a random Survival location. Please try again.");
                return;
            }
            Location safe = findSafeSurfaceLocation(survival, x, z, center.getYaw(), center.getPitch());
            if (safe == null) {
                rtpAttempt(player, survival, minimumRadius, maximumRadius, attempt + 1);
                return;
            }
            if (minimumRadius >= 3000 && player.getWorld().equals(survival)
                    && Math.hypot(player.getLocation().getX() - safe.getX(),
                            player.getLocation().getZ() - safe.getZ()) < minimumRadius) {
                rtpAttempt(player, survival, minimumRadius, maximumRadius, attempt + 1);
                return;
            }
            pendingRtp.remove(player.getUniqueId());
            if (teleportToGame(player, "survival", safe, GameMode.SURVIVAL, true)) {
                player.sendMessage(ChatColor.GRAY + "Random teleport: " + safe.getBlockX() + ", " + safe.getBlockZ()
                        + " (" + Math.round(Math.hypot(safe.getX() - center.getX(), safe.getZ() - center.getZ()))
                        + " blocks from spawn).");
                player.sendMessage(ChatColor.GRAY + "Use /hub or choose a game NPC to return to the hub.");
                sendGameJoinTitle(player, "SURVIVAL", "/help");
            } else {
                player.sendMessage(ChatColor.RED + "Could not teleport you to Survival.");
            }
        }));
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
        if (!world.getWorldBorder().isInside(new Location(world, x + 0.5, 0.0, z + 0.5))) {
            return null;
        }
        // getChunkAt loads the chunk without adding an extra plugin ticket.
        world.getChunkAt(x >> 4, z >> 4);
        // MOTION_BLOCKING_NO_LEAVES ignores treetops but counts water, so lakes are rejected below
        int groundY = world.getHighestBlockYAt(x, z, org.bukkit.HeightMap.MOTION_BLOCKING_NO_LEAVES);
        if (groundY <= world.getMinHeight() + 1 || groundY >= world.getMaxHeight() - 4) {
            return null;
        }
        Block ground = world.getBlockAt(x, groundY, z);
        if (!isSafeGround(ground.getType())) {
            return null;
        }
        Block feet = ground.getRelative(0, 1, 0);
        Block head = ground.getRelative(0, 2, 0);
        if (!isSafeBodyBlock(feet.getType()) || !isSafeBodyBlock(head.getType())
                || isLiquidMaterial(ground.getRelative(0, 3, 0).getType()) || feet.getLightFromSky() < 8) {
            return null;
        }
        for (int dx = -1; dx <= 1; dx++) {
            for (int dz = -1; dz <= 1; dz++) {
                Material side = world.getBlockAt(x + dx, groundY, z + dz).getType();
                Material sideFeet = world.getBlockAt(x + dx, groundY + 1, z + dz).getType();
                if (isLiquidMaterial(side) || isLiquidMaterial(sideFeet) || side == Material.MAGMA_BLOCK) {
                    return null;
                }
            }
        }
        return new Location(world, x + 0.5, groundY + 1.0, z + 0.5, yaw, pitch);
    }

    private boolean isSafeGround(Material material) {
        String name = material.name();
        return material.isSolid() && !isLiquidMaterial(material) && !name.endsWith("_LEAVES")
                && material != Material.CACTUS && material != Material.FIRE && material != Material.MAGMA_BLOCK
                && !name.contains("CAMPFIRE") && material != Material.POWDER_SNOW && material != Material.BEDROCK
                && !name.endsWith("_TRAPDOOR") && !name.contains("PORTAL");
    }

    // The client can lag behind a teleport and fall through unloaded terrain or hang in the air, so re-check shortly after
    private void scheduleStuckCheck(Player player, Location intended) {
        for (long delay : new long[] {15L, 50L, 100L}) {
            getServer().getScheduler().runTaskLater(this, () -> {
                if (!player.isOnline() || player.getWorld() != intended.getWorld() || player.isFlying()) {
                    return;
                }
                Location now = player.getLocation();
                double dx = now.getX() - intended.getX();
                double dz = now.getZ() - intended.getZ();
                if (dx * dx + dz * dz > 25.0) {
                    return;
                }
                boolean inBlock = now.getBlock().getType().isOccluding()
                        || now.clone().add(0, 1, 0).getBlock().getType().isOccluding();
                boolean fellThrough = now.getY() < intended.getY() - 2.0;
                boolean hanging = now.getY() > intended.getY() + 3.0
                        && !now.clone().add(0, -1, 0).getBlock().getType().isSolid();
                if (inBlock || fellThrough || hanging) {
                    Location fix = findSafeSurfaceLocation(intended.getWorld(), intended.getBlockX(),
                            intended.getBlockZ(), now.getYaw(), now.getPitch());
                    player.teleport(fix != null ? fix : intended);
                }
            }, delay);
        }
    }

    private boolean isSafeBodyBlock(Material material) {
        return !material.isSolid() && !isLiquidMaterial(material)
                && material != Material.FIRE && material != Material.CACTUS;
    }

    private boolean isLiquidMaterial(Material material) {
        return material == Material.WATER || material == Material.LAVA;
    }

    private void ensureIsland(UUID uuid) {
        String idPath = playerPath(uuid, "island");
        if (!playerData.contains(idPath)) {
            playerData.set(idPath, playerData.getInt("next-island-id", 0));
            playerData.set("next-island-id", playerData.getInt("next-island-id", 0) + 1);
            playerData.set(playerPath(uuid, "breaks"), 0);
            playerData.set(playerPath(uuid, "created"), false);
            playerData.set(playerPath(uuid, "block-type"), Material.GRASS_BLOCK.name());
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
        world.getChunkAt(center.getBlockX() >> 4, center.getBlockZ() >> 4);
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
            Material orderedBlock = breaks == 0 ? Material.GRASS_BLOCK : nextProgressBlock(breaks);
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
            world.getChunkAt(centerX >> 4, centerZ >> 4);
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
                    || playerData.getInt(path + "." + ONEBLOCK_STABLE_BLOCKS_KEY, 0)
                            >= ONEBLOCK_STABLE_BLOCKS_VERSION) {
                continue;
            }
            try {
                UUID uuid = UUID.fromString(id);
                ensureOneBlockBlock(uuid);
                playerData.set(path + "." + ONEBLOCK_STABLE_BLOCKS_KEY, ONEBLOCK_STABLE_BLOCKS_VERSION);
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
        world.getChunkAt(center.getBlockX() >> 4, center.getBlockZ() >> 4);
        Block block = world.getBlockAt(center);
        Material current = savedOneBlockMaterial(uuid);
        if (block.getType() == current) {
            if (current == Material.CHEST) {
                ensureOneBlockChestLoot(uuid, center);
            }
            return;
        }
        setBlock(world, center.getBlockX(), ISLAND_Y, center.getBlockZ(), current);
        playerData.set(playerPath(uuid, "block-type"), current.name());
        dataDirty = true;
        if (current == Material.CHEST) {
            ensureOneBlockChestLoot(uuid, center);
        }
    }

    private Material savedOneBlockMaterial(UUID uuid) {
        String saved = playerData.getString(playerPath(uuid, "block-type"), null);
        Material material = saved == null ? null : Material.getMaterial(saved);
        if (material == null || material == Material.AIR || isFallingBlockMaterial(material)) {
            int breaks = getBreaks(uuid);
            return breaks == 0 ? Material.GRASS_BLOCK : nextProgressBlock(breaks);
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
        String name = material.name();
        return name.equals("SAND") || name.equals("RED_SAND") || name.equals("GRAVEL")
                || name.equals("ANVIL") || name.endsWith("_ANVIL") || name.equals("DRAGON_EGG")
                || name.endsWith("_CONCRETE_POWDER") || name.equals("POINTED_DRIPSTONE")
                || name.equals("SCAFFOLDING");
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
                world.getChunkAt(chunkX, chunkZ);
            }
        }
        int count = 0;
        for (int x = centerX - radius; x <= centerX + radius; x++) {
            for (int z = centerZ - radius; z <= centerZ + radius; z++) {
                for (int y = SAFETY_FLOOR_Y + 1; y <= ISLAND_Y + 32; y++) {
                    Material material = world.getBlockAt(x, y, z).getType();
                    if (material != Material.AIR && material != Material.BARRIER
                            && material != Material.WATER && material != Material.WATER
                            && material != Material.LAVA && material != Material.LAVA) {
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
            if (playerDataWriter == null) {
                playerDataWriter = new PlayerDataWriter(this);
            }
            playerDataWriter.save(playerData, playerDataFile, isEnabled() && !Bukkit.isStopping());
            dataDirty = false;
        } catch (RuntimeException exception) {
            getLogger().severe("Could not prepare player data for saving: " + exception);
        }
    }

    private boolean handlePasswordCommand(CommandSender sender, String[] args) {
        if (!sender.hasPermission("xylora.password.reset")) {
            sender.sendMessage(ChatColor.RED + "You do not have permission to reset passwords.");
            return true;
        }
        if (args.length != 2 || !args[0].equalsIgnoreCase("reset")
                || !args[1].matches("[A-Za-z0-9_]{3,16}")) {
            sender.sendMessage(ChatColor.YELLOW + "Usage: /password reset <user>");
            return true;
        }

        String username = args[1];
        String tokenPath = getConfig().getString("password-reset.token-file",
                "/home/ubuntu/xylorav2/data/mc-password-reset.token");
        Bukkit.getScheduler().runTaskAsynchronously(this, () -> {
            try {
                String token = Files.readString(Path.of(tokenPath), StandardCharsets.UTF_8).trim();
                if (!token.matches("[0-9a-f]{64}")) {
                    throw new IOException("Password reset token has an invalid format.");
                }
                HttpRequest request = HttpRequest.newBuilder(URI.create(
                                "http://127.0.0.1:18721/api/admin/minecraft/password-reset"))
                        .timeout(Duration.ofSeconds(8))
                        .header("Authorization", "Bearer " + token)
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString("{\"name\":\"" + username + "\"}"))
                        .build();
                HttpResponse<Void> response = PASSWORD_RESET_HTTP.send(
                        request, HttpResponse.BodyHandlers.discarding());
                Bukkit.getScheduler().runTask(this, () -> {
                    if (response.statusCode() == 200) {
                        Player target = Bukkit.getOnlinePlayers().stream()
                                .filter(player -> player.getName().equalsIgnoreCase(username))
                                .findFirst().orElse(null);
                        if (target != null) {
                            target.kickPlayer(ChatColor.YELLOW
                                    + "Your password was reset. Reconnect to create a new password.");
                        }
                        sender.sendMessage(ChatColor.GREEN + "Password reset for " + username
                                + (target == null ? ". They can register a new password next time they join."
                                        : ". They were disconnected to register a new password."));
                    } else if (response.statusCode() == 404) {
                        sender.sendMessage(ChatColor.RED + "No password account exists for " + username + ".");
                    } else {
                        sender.sendMessage(ChatColor.RED + "Password reset failed (HTTP "
                                + response.statusCode() + "). Check the server logs.");
                    }
                });
            } catch (Exception exception) {
                getLogger().warning("Password reset request failed: " + exception.getMessage());
                Bukkit.getScheduler().runTask(this, () -> sender.sendMessage(
                        ChatColor.RED + "Password reset could not reach the authentication service."));
            }
        });
        sender.sendMessage(ChatColor.YELLOW + "Resetting password for " + username + "...");
        return true;
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (command.getName().equalsIgnoreCase("password")) {
            return handlePasswordCommand(sender, args);
        }
        if (command.getName().equalsIgnoreCase("commands") && sender instanceof Player cp) {
            CommandHelp.open(cp);
            return true;
        }
        if (command.getName().equalsIgnoreCase("prophunt") && sender instanceof Player pp) {
            propHunt.command(pp, args);
            return true;
        }
        if (command.getName().equalsIgnoreCase("set")) {
            if (!(sender instanceof Player player)) {
                sender.sendMessage("This command can only be used by a player.");
            } else if (args.length >= 1 && args[0].equalsIgnoreCase("home") && args.length <= 2) {
                handleHomeCommand(player, args.length == 1
                        ? new String[] {"set"} : new String[] {"set", args[1]});
            } else {
                sender.sendMessage(ChatColor.YELLOW + "Usage: /set home [name]");
            }
            return true;
        }
        if (command.getName().equalsIgnoreCase("clan")) {
            if (!(sender instanceof Player player)) {
                sender.sendMessage("This command can only be used by a player.");
            } else {
                handleClanCommand(player, args);
            }
            return true;
        }
        if (command.getName().equalsIgnoreCase("rtp")) {
            if (!(sender instanceof Player)) {
                sender.sendMessage("This command can only be used by a player.");
                return true;
            }
            Player player = (Player) sender;
            if (args.length != 0) {
                player.sendMessage(ChatColor.YELLOW + "Usage: /rtp");
                return true;
            }
            sendToSurvivalRtp(player, 3000, RTP_RADIUS);
            return true;
        }
        if (command.getName().equalsIgnoreCase("survival")) {
            if (!(sender instanceof Player player)) {
                sender.sendMessage("This command can only be used by a player.");
            } else if (args.length != 0) {
                player.sendMessage(ChatColor.YELLOW + "Usage: /survival");
            } else {
                enterSurvival(player);
            }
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
                && args[1].equalsIgnoreCase("accept")) {
            answerIslandInvite(player, true);
        } else if (args[0].equalsIgnoreCase("invite") && args.length == 2
                && args[1].equalsIgnoreCase("deny")) {
            answerIslandInvite(player, false);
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
                if (player.getUniqueId().equals(activeIsland(member.getUniqueId()))) {
                    playerData.set(playerPath(member.getUniqueId(), ACTIVE_ISLAND_KEY), null);
                }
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
        player.sendMessage(ChatColor.YELLOW + "/ob invite <player>, /ob invite accept|deny, /ob kick <member>, /ob reset");
        player.sendMessage(ChatColor.YELLOW + "/ob returns you to your own island if you accepted an invite to another.");
        player.sendMessage(ChatColor.YELLOW + "/ob request <owner>, /ob accept <player>, /ob deny <player>");
        player.sendMessage(ChatColor.YELLOW + "/ob visit <owner>");
        player.sendMessage(ChatColor.GRAY + "Island reset requires two /ob reset confirm commands.");
    }

    private static final class IslandInvite {
        private final UUID owner;

        private IslandInvite(UUID owner) {
            this.owner = owner;
        }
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

    private static final class PendingHomeTeleport {
        private final Location start;
        private final Location target;
        private final String homeName;

        private PendingHomeTeleport(Location start, Location target, String homeName) {
            this.start = start.clone();
            this.target = target.clone();
            this.homeName = homeName;
        }
    }

    private static final class ClanInvitation {
        private final String clanName;
        private final UUID inviter;
        private final long expiresAt;

        private ClanInvitation(String clanName, UUID inviter, long expiresAt) {
            this.clanName = clanName;
            this.inviter = inviter;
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
