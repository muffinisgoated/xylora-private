package wtf.xylora.visuals;

import java.io.File;
import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import ai.resourcepack.engine.RPEnginePlugin;
import org.bukkit.ChatColor;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerResourcePackStatusEvent;
import org.bukkit.plugin.java.JavaPlugin;

public final class XyloraVisuals extends JavaPlugin implements Listener {
    // Merged 3D Vanilla Lite + Ray's 3D Rails/Ladders + Sparkly Ores; credits are inside the zip.
    private static final UUID PACK_ID = UUID.fromString("7b0f5f8e-1c55-4a8e-9a1e-58a3c4d2e901");
    private static final String PACK_NAME = "Xylora Visuals";
    private static final String PACK_URL = "https://xylora.org/apps/xc/xylora-visuals-v2.zip";
    private static final String PACK_SHA1 = "7d6ff32e47b411d84aefb137e51d1da31189d577";
    private static final List<UUID> LEGACY_IDS = List.of(
        UUID.fromString("de1d6b1a-74f4-4b9a-93ae-57cdb260227f"),
        UUID.fromString("58c83a72-cf58-455f-bdae-e26192be64ef"));

    private final Set<UUID> optedOut = new HashSet<>();
    private File optOutFile;

    @Override public void onEnable() {
        optOutFile = new File(getDataFolder(), "opted-out.yml");
        for (String id : YamlConfiguration.loadConfiguration(optOutFile).getStringList("players")) {
            try { optedOut.add(UUID.fromString(id)); } catch (IllegalArgumentException ignored) { }
        }
        getServer().getPluginManager().registerEvents(this, this);
    }

    private void saveOptOuts() {
        YamlConfiguration data = new YamlConfiguration();
        data.set("players", optedOut.stream().map(UUID::toString).sorted().toList());
        try {
            getDataFolder().mkdirs();
            data.save(optOutFile);
        } catch (IOException error) {
            getLogger().warning("Could not save visual pack opt-outs: " + error);
        }
    }

    private boolean send(Player player) {
        var emotes = getServer().getPluginManager().getPlugin("XyloraEmotes");
        if (emotes != null && emotes.isEnabled()) {
            var plugin = getServer().getPluginManager().getPlugin("RPEngine");
            if (!(plugin instanceof RPEnginePlugin engine)
                    || !engine.packs().isExternal(player.getUniqueId(), "main")) {
                player.sendMessage(ChatColor.YELLOW + "Wait for the required emote pack to finish loading before enabling optional visuals.");
                return false;
            }
        }
        player.addResourcePack(PACK_ID, PACK_URL, java.util.HexFormat.of().parseHex(PACK_SHA1),
            "Xylora's built-in block textures (3D blocks, sparkly ores). Turn off anytime with /visuals off", false);
        return true;
    }

    @Override public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!(sender instanceof Player player)) {
            sender.sendMessage("Only players can use visual packs.");
            return true;
        }
        String arg = args.length == 1 ? args[0].toLowerCase(java.util.Locale.ROOT) : "";
        if (arg.equals("off")) {
            player.removeResourcePack(PACK_ID);
            for (UUID id : LEGACY_IDS) player.removeResourcePack(id);
            if (optedOut.add(player.getUniqueId())) saveOptOuts();
            player.sendMessage(ChatColor.YELLOW + "Xylora Visuals turned off. It will stay off when you rejoin. /visuals on to turn it back on.");
        } else if (arg.equals("on") || arg.equals("3d") || arg.equals("ores")) {
            if (!send(player)) return true;
            if (optedOut.remove(player.getUniqueId())) saveOptOuts();
            player.sendMessage(ChatColor.AQUA + "Loading Xylora Visuals...");
        } else {
            player.sendMessage(ChatColor.AQUA + "Optional Xylora Visuals: /visuals on after the emote pack loads; /visuals off. They no longer load automatically on join.");
        }
        return true;
    }

    @EventHandler public void onPackStatus(PlayerResourcePackStatusEvent event) {
        if (!PACK_ID.equals(event.getID())) return;
        switch (event.getStatus()) {
            case SUCCESSFULLY_LOADED -> event.getPlayer().sendMessage(ChatColor.GREEN + PACK_NAME + " loaded. "
                + ChatColor.GRAY + "Lagging? /visuals off");
            case DECLINED -> event.getPlayer().sendMessage(ChatColor.YELLOW + PACK_NAME + " was declined. /visuals on to try again.");
            case FAILED_DOWNLOAD, INVALID_URL, FAILED_RELOAD, DISCARDED -> {
                getLogger().warning(PACK_NAME + " failed for " + event.getPlayer().getName() + ": " + event.getStatus());
                event.getPlayer().sendMessage(ChatColor.RED + "Could not load " + PACK_NAME + " (" + event.getStatus() + ").");
            }
            default -> { }
        }
    }
}
