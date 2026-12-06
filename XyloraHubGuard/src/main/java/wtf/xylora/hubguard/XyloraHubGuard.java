package wtf.xylora.hubguard;

import org.bukkit.Bukkit;
import org.bukkit.FluidCollisionMode;
import org.bukkit.GameMode;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.PortalType;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Entity;
import org.bukkit.entity.EntityType;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.Action;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockBurnEvent;
import org.bukkit.event.block.BlockExplodeEvent;
import org.bukkit.event.block.BlockIgniteEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.entity.EntityChangeBlockEvent;
import org.bukkit.event.entity.EntityExplodeEvent;
import org.bukkit.event.entity.EntityInteractEvent;
import org.bukkit.event.entity.EntityPortalEvent;
import org.bukkit.event.entity.EntitySpawnEvent;
import org.bukkit.event.entity.EntityTeleportEvent;
import org.bukkit.event.entity.ExplosionPrimeEvent;
import org.bukkit.event.hanging.HangingBreakByEntityEvent;
import org.bukkit.event.hanging.HangingBreakEvent;
import org.bukkit.event.inventory.InventoryOpenEvent;
import org.bukkit.event.inventory.InventoryType;
import org.bukkit.event.player.PlayerBucketEmptyEvent;
import org.bukkit.event.player.PlayerBucketFillEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.SpawnEggMeta;
import org.bukkit.plugin.java.JavaPlugin;
import java.util.UUID;

/**
 * The hub is the level's main overworld, so vanilla sends anything that leaves the Survival End
 * (or uses a Survival portal without plugin routing) to the hub spawn. Players are routed by
 * XyloraGameHub; this plugin routes every other entity and makes the hub indestructible.
 */
public final class XyloraHubGuard extends JavaPlugin implements Listener {
    private static final String LOBBY = "xylora_lobby";
    private static final String SURVIVAL = "world";
    private static final String SURVIVAL_NETHER = "world_nether";
    private static final String SURVIVAL_END = "world_the_end";
    private static final UUID OWNER_UUID = UUID.fromString("ebe57538-2485-305b-9abe-dc6301888aeb");
    private EntityType ownerEggSpawn;

    @Override
    public void onEnable() {
        getServer().getPluginManager().registerEvents(this, this);
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!command.getName().equalsIgnoreCase("duplicate")) {
            return false;
        }
        if (!(sender instanceof Player player) || !isBuilder(player)) {
            sender.sendMessage("Only the owner can use this command.");
            return true;
        }
        if (args.length != 0) {
            player.sendMessage("Usage: /duplicate");
            return true;
        }
        ItemStack held = player.getInventory().getItemInMainHand();
        if (held.getType().isAir()) {
            player.sendMessage("Hold an item in your main hand to duplicate it.");
            return true;
        }
        int capacity = 0;
        int stackLimit = Math.min(held.getMaxStackSize(), player.getInventory().getMaxStackSize());
        for (ItemStack item : player.getInventory().getStorageContents()) {
            if (item == null || item.getType().isAir()) {
                capacity += stackLimit;
            } else if (item.isSimilar(held)) {
                capacity += Math.max(0, stackLimit - item.getAmount());
            }
        }
        if (capacity < held.getAmount()) {
            player.sendMessage("You need more inventory space to duplicate this item.");
            return true;
        }
        if (!player.getInventory().addItem(held.clone()).isEmpty()) {
            getLogger().warning("Could not add the entire duplicate to the owner's inventory.");
            player.sendMessage("The duplicate could not be added completely. Check your inventory.");
            return true;
        }
        player.sendMessage("Duplicated the item in your hand, including its enchantments and data.");
        return true;
    }

    private static boolean isLobby(World world) {
        return world != null && LOBBY.equals(world.getName());
    }

    /** The overworld, nether and end that belong to the hub level, not to Survival. */
    private static boolean isLobbyDimension(World world) {
        if (world == null) {
            return false;
        }
        if (isLobby(world)) {
            return true;
        }
        NamespacedKey key = world.getKey();
        return NamespacedKey.MINECRAFT.equals(key.getNamespace())
                && ("overworld".equals(key.getKey()) || "the_nether".equals(key.getKey())
                        || "the_end".equals(key.getKey()));
    }

    private static boolean isBuilder(Player player) {
        return player != null && player.isOp() && OWNER_UUID.equals(player.getUniqueId())
                && player.getName().equalsIgnoreCase("mrmuffinpaws");
    }

    private static boolean isPartyArea(Location at) {
        return at != null && isLobby(at.getWorld())
                && Math.abs(at.getX() - 20000) <= 42 && Math.abs(at.getZ() - 20000) <= 42
                && at.getY() >= 135 && at.getY() <= 163;
    }

    @EventHandler(priority = EventPriority.HIGH)
    public void routeEntityPortal(EntityPortalEvent event) {
        World from = event.getFrom().getWorld();
        if (from == null) {
            return;
        }
        String name = from.getName();
        PortalType type = event.getPortalType();
        Location at = event.getFrom();
        if (type == PortalType.ENDER) {
            if (SURVIVAL_END.equals(name)) {
                World survival = Bukkit.getWorld(SURVIVAL);
                if (survival != null) {
                    event.setTo(survival.getSpawnLocation());
                }
            } else if (SURVIVAL.equals(name)) {
                World end = Bukkit.getWorld(SURVIVAL_END);
                if (end != null) {
                    event.setTo(new Location(end, 100.5, 49.0, 0.5));
                }
            }
        } else if (type == PortalType.NETHER) {
            if (SURVIVAL.equals(name)) {
                World nether = Bukkit.getWorld(SURVIVAL_NETHER);
                if (nether != null) {
                    event.setTo(new Location(nether, at.getX() / 8.0, Math.max(40, Math.min(110, at.getY())),
                            at.getZ() / 8.0, at.getYaw(), at.getPitch()));
                }
            } else if (SURVIVAL_NETHER.equals(name)) {
                World survival = Bukkit.getWorld(SURVIVAL);
                if (survival != null) {
                    event.setTo(new Location(survival, at.getX() * 8.0, Math.max(63, Math.min(120, at.getY())),
                            at.getZ() * 8.0, at.getYaw(), at.getPitch()));
                }
            }
        }
    }

    /** Nothing but players may arrive in the hub level from another world. */
    @EventHandler(priority = EventPriority.HIGHEST)
    public void blockEntitiesEnteringLobby(EntityTeleportEvent event) {
        guardArrival(event);
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void blockPortalEntitiesEnteringLobby(EntityPortalEvent event) {
        guardArrival(event);
    }

    private static void guardArrival(EntityTeleportEvent event) {
        Entity entity = event.getEntity();
        Location to = event.getTo();
        if (entity instanceof Player || to == null || to.getWorld() == null) {
            return;
        }
        World from = event.getFrom().getWorld();
        if (isLobbyDimension(to.getWorld()) && !to.getWorld().equals(from)) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void noLobbyExplosions(EntityExplodeEvent event) {
        if (isLobby(event.getLocation().getWorld())) {
            event.blockList().clear();
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void noLobbyBlockExplosions(BlockExplodeEvent event) {
        if (isLobby(event.getBlock().getWorld())) {
            event.blockList().clear();
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void noLobbyExplosionPrime(ExplosionPrimeEvent event) {
        if (isLobby(event.getEntity().getWorld())) {
            event.setCancelled(true);
            event.getEntity().remove();
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardBreak(BlockBreakEvent event) {
        if (isLobby(event.getBlock().getWorld())) {
            event.setCancelled(isPartyArea(event.getBlock().getLocation()) || !isBuilder(event.getPlayer()));
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardPlace(BlockPlaceEvent event) {
        if (isLobby(event.getBlock().getWorld())) {
            event.setCancelled(isPartyArea(event.getBlock().getLocation()) || !isBuilder(event.getPlayer()));
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardBucketEmpty(PlayerBucketEmptyEvent event) {
        if (isLobby(event.getBlock().getWorld()) && (isPartyArea(event.getBlock().getLocation()) || !isBuilder(event.getPlayer()))) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardBucketFill(PlayerBucketFillEvent event) {
        if (isLobby(event.getBlock().getWorld()) && (isPartyArea(event.getBlock().getLocation()) || !isBuilder(event.getPlayer()))) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardEntityChangeBlock(EntityChangeBlockEvent event) {
        if (isLobby(event.getBlock().getWorld())
                && (isPartyArea(event.getBlock().getLocation())
                    || !(event.getEntity() instanceof Player player && isBuilder(player)))) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardPlayerTrample(PlayerInteractEvent event) {
        Block block = event.getClickedBlock();
        if (event.getAction() == Action.PHYSICAL && block != null && block.getType() == Material.FARMLAND
                && isLobby(block.getWorld())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardEntityTrample(EntityInteractEvent event) {
        if (event.getBlock().getType() == Material.FARMLAND && isLobby(event.getBlock().getWorld())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardSpawnEgg(PlayerInteractEvent event) {
        ItemStack item = event.getItem();
        if (!isLobby(event.getPlayer().getWorld()) || item == null
                || !item.getType().name().endsWith("_SPAWN_EGG")) return;
        if (!isBuilder(event.getPlayer()) || isPartyArea(event.getPlayer().getLocation())) {
            event.setUseItemInHand(org.bukkit.event.Event.Result.DENY);
            return;
        }
        Block clicked = event.getClickedBlock();
        if (event.getAction() == Action.RIGHT_CLICK_AIR) {
            clicked = event.getPlayer().getTargetBlockExact(5, FluidCollisionMode.SOURCE_ONLY);
            if (clicked == null || !clicked.isLiquid()) return;
        } else if (event.getAction() != Action.RIGHT_CLICK_BLOCK || clicked == null) {
            return;
        }
        event.setCancelled(true);
        EquipmentSlot hand = event.getHand();
        if (hand != EquipmentSlot.HAND && hand != EquipmentSlot.OFF_HAND) {
            getLogger().warning("Owner spawn egg had no valid hand");
            event.getPlayer().sendMessage("The spawn egg could not be used.");
            return;
        }
        if (item.getItemMeta() instanceof SpawnEggMeta meta && meta.getSpawnedEntity() != null) {
            event.getPlayer().sendMessage("Custom spawn eggs cannot be used at spawn.");
            return;
        }
        String name = item.getType().name();
        EntityType type;
        try {
            type = EntityType.valueOf(name.substring(0, name.length() - "_SPAWN_EGG".length()));
        } catch (IllegalArgumentException error) {
            getLogger().warning("Unknown spawn egg type: " + name);
            event.getPlayer().sendMessage("This spawn egg cannot be used at spawn.");
            return;
        }
        Block target = clicked.isPassable() ? clicked : clicked.getRelative(event.getBlockFace());
        Location at = target.getLocation().add(.5, 0, .5);
        if (isPartyArea(at)) return;
        Entity spawned;
        ownerEggSpawn = type;
        try {
            spawned = at.getWorld().spawnEntity(at, type, org.bukkit.event.entity.CreatureSpawnEvent.SpawnReason.SPAWNER_EGG);
        } finally {
            ownerEggSpawn = null;
        }
        if (!spawned.isValid()) {
            getLogger().warning("Owner spawn egg failed to spawn " + type);
            event.getPlayer().sendMessage("The spawn egg could not spawn an entity.");
            return;
        }
        if (event.getPlayer().getGameMode() != GameMode.CREATIVE) {
            ItemStack remaining = item.clone();
            remaining.setAmount(item.getAmount() - 1);
            event.getPlayer().getInventory().setItem(hand, remaining);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void allowOwnerEggSpawn(EntitySpawnEvent event) {
        if (ownerEggSpawn != null && event.getEntityType() == ownerEggSpawn
                && isLobby(event.getLocation().getWorld()) && !isPartyArea(event.getLocation())) {
            ownerEggSpawn = null;
            event.setCancelled(false);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardSpawnEggOnEntity(PlayerInteractEntityEvent event) {
        ItemStack item = event.getPlayer().getInventory().getItem(event.getHand());
        if (isLobby(event.getPlayer().getWorld()) && item != null && item.getType().name().endsWith("_SPAWN_EGG")
                && (!isBuilder(event.getPlayer()) || isPartyArea(event.getPlayer().getLocation()))) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardEnderChestInteraction(PlayerInteractEvent event) {
        Block block = event.getClickedBlock();
        if (event.getAction() == Action.RIGHT_CLICK_BLOCK && block != null
                && block.getType() == Material.ENDER_CHEST && isLobby(block.getWorld())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardEnderChestOpen(InventoryOpenEvent event) {
        if (isLobby(event.getPlayer().getWorld())
                && event.getInventory().getType() == InventoryType.ENDER_CHEST) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardIgnite(BlockIgniteEvent event) {
        if (isLobby(event.getBlock().getWorld()) && (isPartyArea(event.getBlock().getLocation()) || !isBuilder(event.getPlayer()))) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardBurn(BlockBurnEvent event) {
        if (isLobby(event.getBlock().getWorld())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void guardHanging(HangingBreakEvent event) {
        if (!isLobby(event.getEntity().getWorld())) {
            return;
        }
        if (!isPartyArea(event.getEntity().getLocation()) && event instanceof HangingBreakByEntityEvent byEntity
                && byEntity.getRemover() instanceof Player player && isBuilder(player)) {
            return;
        }
        event.setCancelled(true);
    }
}
