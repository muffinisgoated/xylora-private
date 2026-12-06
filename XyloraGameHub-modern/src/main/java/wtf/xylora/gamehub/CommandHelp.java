package wtf.xylora.gamehub;

import com.destroystokyo.paper.event.server.AsyncTabCompleteEvent;
import java.util.ArrayList;
import java.util.List;
import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.Material;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;

final class CommandHelp implements Listener {
    private static final String TITLE = "Xylora Commands";
    private record Cmd(String usage, String info, Material icon, boolean runnable) {}

    private static final List<Cmd> COMMANDS = List.of(
            new Cmd("/tp <user>", "Ask a player to teleport to them", Material.ENDER_PEARL, false),
            new Cmd("/tpaccept [user]", "Accept a teleport request", Material.LIME_DYE, true),
            new Cmd("/tpdeny [user]", "Deny a teleport request", Material.RED_DYE, true),
            new Cmd("/rtp", "Random teleport in Survival", Material.COMPASS, true),
            new Cmd("/home [name]", "Go to one of your homes", Material.RED_BED, true),
            new Cmd("/set home [name]", "Save a home at your location", Material.OAK_SIGN, false),
            new Cmd("/hub", "Return to the spawn hub", Material.NETHER_STAR, true),
            new Cmd("/survival", "Join the Survival world", Material.GRASS_BLOCK, true),
            new Cmd("/ob <join|home|leave|invite|kick|reset|level>", "OneBlock island commands", Material.DIRT, false),
            new Cmd("/clan <create|invite|accept|leave|info>", "Clan commands", Material.WHITE_BANNER, false),
            new Cmd("/prophunt join", "Join Prop Hunt", Material.SPYGLASS, true),
            new Cmd("/prophunt spectate", "Watch a running Prop Hunt match", Material.ENDER_EYE, true),
            new Cmd("/prophunt invite <user>", "Invite a friend to Prop Hunt", Material.PAPER, false),
            new Cmd("/prophunt leave", "Leave Prop Hunt", Material.BARRIER, true));

    private final XyloraGameHub plugin;

    CommandHelp(XyloraGameHub plugin) {
        this.plugin = plugin;
    }

    static void open(Player player) {
        Inventory inv = Bukkit.createInventory(null, 27, TITLE);
        ItemStack pane = new ItemStack(Material.GRAY_STAINED_GLASS_PANE);
        ItemMeta pm = pane.getItemMeta();
        pm.setDisplayName(" ");
        pane.setItemMeta(pm);
        for (int i = 0; i < 27; i++) {
            inv.setItem(i, pane);
        }
        int[] slots = {1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 19};
        for (int i = 0; i < COMMANDS.size(); i++) {
            Cmd c = COMMANDS.get(i);
            ItemStack item = new ItemStack(c.icon());
            ItemMeta meta = item.getItemMeta();
            meta.setDisplayName(ChatColor.GREEN + c.usage());
            meta.setLore(List.of(ChatColor.GRAY + c.info(),
                    c.runnable() ? ChatColor.YELLOW + "Click to run" : ChatColor.YELLOW + "Click to show usage"));
            item.setItemMeta(meta);
            inv.setItem(slots[i], item);
        }
        player.openInventory(inv);
    }

    @EventHandler
    public void onClick(InventoryClickEvent event) {
        if (!TITLE.equals(event.getView().getTitle())) {
            return;
        }
        event.setCancelled(true);
        ItemStack item = event.getCurrentItem();
        if (item == null || !(event.getWhoClicked() instanceof Player player) || !item.hasItemMeta()
                || item.getType().name().endsWith("_PANE")) {
            return;
        }
        String usage = ChatColor.stripColor(item.getItemMeta().getDisplayName());
        player.closeInventory();
        for (Cmd c : COMMANDS) {
            if (c.usage().equals(usage)) {
                if (c.runnable()) {
                    String run = usage.replaceAll(" [<\\[].*$", "");
                    Bukkit.getScheduler().runTask(plugin, () -> player.performCommand(run.substring(1)));
                } else {
                    player.sendMessage(ChatColor.YELLOW + "Usage: " + ChatColor.WHITE + usage);
                }
            }
        }
    }

    @EventHandler
    public void onDrag(InventoryDragEvent event) {
        if (TITLE.equals(event.getView().getTitle())) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onCommand(PlayerCommandPreprocessEvent event) {
        String[] p = event.getMessage().substring(1).trim().split("\\s+");
        String c = p[0].toLowerCase();
        if (c.equals("commands") || c.equals("cmds")) {
            event.setCancelled(true);
            open(event.getPlayer());
        } else if ((c.equals("tp") || c.equals("teleport")) && p.length == 1) {
            event.setCancelled(true);
            event.getPlayer().sendMessage(ChatColor.YELLOW + "Usage: " + ChatColor.WHITE + "/tp <user>");
        }
    }

    @EventHandler
    public void onTab(AsyncTabCompleteEvent event) {
        String buf = event.getBuffer();
        if (!buf.startsWith("/")) {
            return;
        }
        String[] p = buf.substring(1).split(" ", -1);
        String c = p[0].toLowerCase();
        if (c.equals("prophunt") || c.equals("ph")) {
            List<AsyncTabCompleteEvent.Completion> o = new ArrayList<>();
            if (p.length == 2) {
                for (String x : new String[] {"join", "leave", "spectate", "invite", "accept"}) {
                    if (x.startsWith(p[1].toLowerCase())) {
                        o.add(AsyncTabCompleteEvent.Completion.completion(x));
                    }
                }
            } else if (p.length == 3 && p[1].equalsIgnoreCase("invite")) {
                o.add(AsyncTabCompleteEvent.Completion.completion("<user>"));
                for (Player online : Bukkit.getOnlinePlayers()) {
                    if (online.getName().toLowerCase().startsWith(p[2].toLowerCase())) {
                        o.add(AsyncTabCompleteEvent.Completion.completion(online.getName()));
                    }
                }
            }
            event.completions(o);
            event.setHandled(true);
            return;
        }
        boolean userArg = (c.equals("tp") || c.equals("teleport") || c.equals("tpaccept") || c.equals("tpdeny"))
                && p.length == 2;
        if (!userArg) {
            return;
        }
        List<AsyncTabCompleteEvent.Completion> out = new ArrayList<>();
        String prefix = p[1].toLowerCase();
        if (prefix.isEmpty()) {
            out.add(AsyncTabCompleteEvent.Completion.completion("<user>"));
        }
        for (Player online : Bukkit.getOnlinePlayers()) {
            if (online.getName().toLowerCase().startsWith(prefix)) {
                out.add(AsyncTabCompleteEvent.Completion.completion(online.getName()));
            }
        }
        event.completions(out);
        event.setHandled(true);
    }
}
