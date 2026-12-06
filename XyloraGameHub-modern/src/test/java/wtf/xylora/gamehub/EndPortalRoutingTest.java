package wtf.xylora.gamehub;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.bukkit.Location;
import org.bukkit.World;
import org.bukkit.entity.Player;
import org.bukkit.event.player.PlayerPortalEvent;
import org.bukkit.event.player.PlayerTeleportEvent.TeleportCause;

public final class EndPortalRoutingTest {
    public static void main(String[] args) {
        World survival = world("world");
        World end = world("world_the_end");
        World legacyEnd = world("xylora_lobby_the_end");
        World lobby = world("xylora_lobby");
        List<String> messages = new ArrayList<>();
        List<String> errors = new ArrayList<>();
        Logger logger = Logger.getAnonymousLogger();
        logger.setUseParentHandlers(false);
        logger.addHandler(new Handler() {
            public void publish(LogRecord record) { errors.add(record.getMessage()); }
            public void flush() {}
            public void close() {}
        });

        PlayerPortalEvent entering = event(player(null, messages), survival, legacyEnd, TeleportCause.END_PORTAL);
        route(entering, survival, end, legacyEnd, logger);
        require(entering.getTo().getWorld() == end, "Survival portal entered the lobby End");
        require(entering.getTo().getBlockX() == 100 && entering.getTo().getBlockY() == 49
                && entering.getTo().getBlockZ() == 0, "End entry used the exit fountain instead of the landing platform");

        Location bed = new Location(survival, 42, 70, 84);
        PlayerPortalEvent leaving = event(player(bed, messages), end, lobby, TeleportCause.END_PORTAL);
        route(leaving, survival, end, legacyEnd, logger);
        require(leaving.getTo().equals(bed), "End exit did not use the Survival bed");

        PlayerPortalEvent legacyExit = event(player(new Location(lobby, 0, 70, 0), messages),
                legacyEnd, lobby, TeleportCause.END_PORTAL);
        route(legacyExit, survival, end, legacyEnd, logger);
        require(legacyExit.getTo().equals(survival.getSpawnLocation()),
                "Legacy End exit used a lobby bed instead of Survival spawn");

        PlayerPortalEvent nether = event(player(null, messages), survival, lobby, TeleportCause.NETHER_PORTAL);
        require(!XyloraGameHub.routeEndPortal(nether, survival, end, legacyEnd, logger),
                "End handler intercepted a Nether portal");
        require(nether.getTo().getWorld() == lobby, "End handler changed a Nether destination");

        PlayerPortalEvent missingEnd = event(player(null, messages), survival, legacyEnd, TeleportCause.END_PORTAL);
        route(missingEnd, survival, null, legacyEnd, logger);
        require(missingEnd.isCancelled(), "Missing End fell through to the wrong dimension");

        PlayerPortalEvent missingSurvival = event(player(null, messages), end, lobby, TeleportCause.END_PORTAL);
        route(missingSurvival, null, end, legacyEnd, logger);
        require(missingSurvival.isCancelled(), "Missing Survival fell through to the lobby");
        require(messages.size() == 2 && errors.size() == 2, "Unavailable worlds were not reported");
        System.out.println("PASS: six End portal routing cases");
    }

    private static void route(PlayerPortalEvent event, World survival, World end, World legacyEnd, Logger logger) {
        require(XyloraGameHub.routeEndPortal(event, survival, end, legacyEnd, logger), "End portal was not handled");
    }

    private static PlayerPortalEvent event(Player player, World from, World to, TeleportCause cause) {
        return new PlayerPortalEvent(player, new Location(from, 100, 50, 0), new Location(to, 0, 70, 0), cause);
    }

    private static World world(String name) {
        return (World) Proxy.newProxyInstance(World.class.getClassLoader(), new Class<?>[] {World.class},
                (proxy, method, args) -> switch (method.getName()) {
                    case "getName" -> name;
                    case "getSpawnLocation" -> new Location((World) proxy, 0, 64, 0);
                    case "equals" -> proxy == args[0];
                    case "hashCode" -> System.identityHashCode(proxy);
                    case "toString" -> name;
                    default -> throw new UnsupportedOperationException(method.getName());
                });
    }

    private static Player player(Location respawn, List<String> messages) {
        return (Player) Proxy.newProxyInstance(Player.class.getClassLoader(), new Class<?>[] {Player.class},
                (proxy, method, args) -> switch (method.getName()) {
                    case "getRespawnLocation" -> respawn;
                    case "sendMessage" -> { messages.add((String) args[0]); yield null; }
                    case "equals" -> proxy == args[0];
                    case "hashCode" -> System.identityHashCode(proxy);
                    case "toString" -> "test-player";
                    default -> throw new UnsupportedOperationException(method.getName());
                });
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
