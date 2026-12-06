package wtf.xylora.partymodels;

import ai.resourcepack.engine3d.api.Engine3D;
import ai.resourcepack.engine3d.api.ModelInstance;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.Chunk;
import org.bukkit.Location;
import org.bukkit.World;
import org.bukkit.entity.EntityType;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.EntitySpawnEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerTeleportEvent;
import org.bukkit.plugin.java.JavaPlugin;

public final class PartyModels extends JavaPlugin implements Listener {
    private final Set<UUID> viewers = new HashSet<>();
    private final List<ModelInstance> speakers = new ArrayList<>();
    private final Set<Chunk> chunks = new HashSet<>();
    private Location pendingSpawn;

    @Override public void onEnable() {
        Bukkit.getPluginManager().registerEvents(this, this);
        Bukkit.getScheduler().runTaskTimer(this, this::reconcile, 20L, 20L);
    }

    private boolean inside(Location at) {
        return at != null && at.getWorld() != null && at.getWorld().getName().equals("xylora_lobby")
                && Math.abs(at.getX() - 20000) <= 42 && Math.abs(at.getZ() - 20000) <= 42
                && at.getY() >= 135 && at.getY() <= 163;
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void command(PlayerCommandPreprocessEvent event) {
        if (!event.getMessage().trim().equalsIgnoreCase("/party 3d")) return;
        event.setCancelled(true);
        toggle(event.getPlayer());
    }

    private void toggle(Player player) {
        if (viewers.remove(player.getUniqueId())) {
            for (ModelInstance speaker : speakers) player.hideEntity(this, speaker.display());
            player.sendMessage(ChatColor.YELLOW + "3D party speakers disabled.");
            reconcile();
            return;
        }
        if (!inside(player.getLocation())) {
            player.sendMessage(ChatColor.RED + "Join the party before enabling 3D speakers.");
            return;
        }
        if (!"eagler".equals(player.getClientBrandName())) {
            player.sendMessage(ChatColor.RED + "3D speakers require the updated Xylora browser client.");
            return;
        }
        if (!Engine3D.get().ready()) {
            player.sendMessage(ChatColor.RED + "3D speakers are still loading. Try again shortly.");
            return;
        }
        try {
            ensureSpeakers(player.getWorld());
        } catch (IllegalArgumentException | IllegalStateException error) {
            cleanup();
            for (UUID id : viewers) {
                Player viewer = Bukkit.getPlayer(id);
                if (viewer != null) viewer.sendMessage(ChatColor.RED + "3D speakers stopped; use /party 3d to retry.");
            }
            viewers.clear();
            getLogger().severe("Could not start party speakers: " + error);
            player.sendMessage(ChatColor.RED + "3D speakers could not be started.");
            return;
        }
        viewers.add(player.getUniqueId());
        for (ModelInstance speaker : speakers) player.showEntity(this, speaker.display());
        player.sendMessage(ChatColor.AQUA + "3D party speakers enabled. Use /party 3d again to turn them off.");
    }

    private void ensureSpeakers(World world) {
        if (speakers.size() == 2 && speakers.stream().allMatch(ModelInstance::valid)) return;
        cleanup();
        for (int x : new int[] {19986, 20014}) {
            Location location = new Location(world, x, 141, 19976);
            Chunk chunk = world.getChunkAt(location);
            if (chunks.add(chunk)) chunk.addPluginChunkTicket(this);
            pendingSpawn = location;
            ModelInstance speaker;
            try {
                speaker = Engine3D.get().spawn("speaker", location);
            } finally {
                pendingSpawn = null;
            }
            if (!speaker.valid()) throw new IllegalStateException("Speaker display was not added to the world");
            speaker.display().setVisibleByDefault(false);
            speakers.add(speaker);
        }
        for (UUID id : viewers) {
            Player viewer = Bukkit.getPlayer(id);
            if (viewer != null && inside(viewer.getLocation())) {
                for (ModelInstance speaker : speakers) viewer.showEntity(this, speaker.display());
            }
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void allowSpeakerSpawn(EntitySpawnEvent event) {
        if (pendingSpawn != null && event.getEntityType() == EntityType.ITEM_DISPLAY
                && event.getLocation().equals(pendingSpawn)) {
            event.setCancelled(false);
        }
    }

    @EventHandler public void quit(PlayerQuitEvent event) {
        viewers.remove(event.getPlayer().getUniqueId());
        if (viewers.isEmpty()) cleanup();
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void enter(PlayerTeleportEvent event) {
        if (!inside(event.getFrom()) && inside(event.getTo())) {
            Bukkit.getScheduler().runTask(this, () -> hint(event.getPlayer()));
        }
    }

    @EventHandler public void join(PlayerJoinEvent event) {
        Bukkit.getScheduler().runTaskLater(this, () -> hint(event.getPlayer()), 40L);
    }

    private void hint(Player player) {
        if (player.isOnline() && inside(player.getLocation()) && "eagler".equals(player.getClientBrandName())) {
            player.sendMessage(ChatColor.AQUA + "For 3D party speakers, refresh Xylora, then use /party 3d.");
        }
    }

    private void reconcile() {
        viewers.removeIf(id -> {
            Player player = Bukkit.getPlayer(id);
            if (player != null && inside(player.getLocation())) return false;
            if (player != null) for (ModelInstance speaker : speakers) player.hideEntity(this, speaker.display());
            return true;
        });
        if (viewers.isEmpty()) cleanup();
        else if (speakers.size() != 2 || speakers.stream().anyMatch(speaker -> !speaker.valid())) {
            for (UUID id : viewers) {
                Player player = Bukkit.getPlayer(id);
                if (player != null) player.sendMessage(ChatColor.RED + "3D speakers stopped; use /party 3d to retry.");
            }
            viewers.clear();
            cleanup();
        }
    }

    private void cleanup() {
        for (ModelInstance speaker : speakers) speaker.remove();
        speakers.clear();
        for (Chunk chunk : chunks) chunk.removePluginChunkTicket(this);
        chunks.clear();
    }

    @Override public void onDisable() {
        viewers.clear();
        cleanup();
    }
}
