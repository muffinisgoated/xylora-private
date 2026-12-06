package wtf.xylora.gamehub;

import java.io.File;
import java.io.IOException;
import java.lang.reflect.Array;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.logging.Logger;
import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.configuration.InvalidConfigurationException;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.configuration.serialization.ConfigurationSerializable;
import org.bukkit.configuration.serialization.ConfigurationSerialization;
import org.bukkit.plugin.java.JavaPlugin;

final class PlayerDataWriter {
    private static volatile Map<UUID, String> clansByPlayer = Map.of();
    private final JavaPlugin plugin;
    private final Object stateLock = new Object();
    private final Object writeLock = new Object();
    private final ScheduledThreadPoolExecutor scheduler;
    private final Map<String, CachedPlayer> serializedPlayers = new LinkedHashMap<>();
    private YamlConfiguration pending;
    private boolean scheduled;

    private record CachedPlayer(Object value, String yaml) {}

    PlayerDataWriter(JavaPlugin plugin) {
        this.plugin = plugin;
        scheduler = new ScheduledThreadPoolExecutor(1, task -> {
            Thread thread = new Thread(task, "Xylora player-data writer");
            thread.setDaemon(true);
            return thread;
        });
        scheduler.setKeepAliveTime(10, TimeUnit.SECONDS);
        scheduler.allowCoreThreadTimeOut(true);
    }

    static YamlConfiguration load(File file) {
        TrackedConfiguration data = new TrackedConfiguration();
        if (file.exists()) {
            try {
                data.load(file);
            } catch (IOException | InvalidConfigurationException exception) {
                throw new IllegalStateException("Could not load player data from " + file, exception);
            }
        }
        data.initializeSnapshot();
        return data;
    }

    static String clanForChat(UUID player) {
        return clansByPlayer.get(player);
    }

    private static void updateClans(ConfigurationSection data) {
        Map<UUID, String> clans = new LinkedHashMap<>();
        ConfigurationSection section = data.getConfigurationSection("clans");
        if (section != null) {
            for (String id : section.getKeys(false)) {
                ConfigurationSection members = section.getConfigurationSection(id + ".members");
                if (members == null) continue;
                String name = section.getString(id + ".name", id);
                for (String member : members.getKeys(false)) {
                    try {
                        clans.put(UUID.fromString(member), name);
                    } catch (IllegalArgumentException exception) {
                        Logger.getLogger("Minecraft").warning("Skipping an invalid clan member UUID.");
                    }
                }
            }
        }
        clansByPlayer = Map.copyOf(clans);
    }

    void save(YamlConfiguration source, File file, boolean asynchronous) {
        YamlConfiguration snapshot = source instanceof TrackedConfiguration tracked
                ? tracked.snapshotChanges() : snapshot(source);
        synchronized (stateLock) {
            pending = snapshot;
            if (asynchronous && !scheduled) {
                scheduled = true;
                try {
                    scheduler.schedule(() -> writePending(file), 5, TimeUnit.SECONDS);
                } catch (RuntimeException exception) {
                    scheduled = false;
                    throw exception;
                }
            }
        }
        if (!asynchronous && !writePending(file)) {
            throw new IllegalStateException("Could not flush player data to disk");
        }
    }

    private boolean writePending(File file) {
        synchronized (writeLock) {
            while (true) {
                YamlConfiguration snapshot;
                synchronized (stateLock) {
                    snapshot = pending;
                    if (snapshot == null) {
                        scheduled = false;
                        return true;
                    }
                    pending = null;
                }
                try {
                    Path target = file.toPath();
                    Path temp = target.resolveSibling(target.getFileName() + ".tmp");
                    Files.writeString(temp, serialize(snapshot));
                    Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
                } catch (IOException | RuntimeException exception) {
                    synchronized (stateLock) {
                        if (pending == null) {
                            pending = snapshot;
                        }
                        scheduled = false;
                    }
                    plugin.getLogger().severe("Could not save player data: " + exception);
                    return false;
                }
            }
        }
    }

    private String serialize(YamlConfiguration snapshot) {
        Object value = snapshot.get("players");
        if (!(value instanceof Map<?, ?> players) || players.isEmpty()
                || players.keySet().stream().anyMatch(key -> !(key instanceof String))) {
            serializedPlayers.clear();
            return snapshot.saveToString();
        }

        StringBuilder result = new StringBuilder();
        for (Map.Entry<String, Object> root : snapshot.getValues(false).entrySet()) {
            YamlConfiguration part = new YamlConfiguration();
            if (!root.getKey().equals("players")) {
                part.set(root.getKey(), root.getValue());
                result.append(part.saveToString());
                continue;
            }

            result.append("players:\n");
            Map<String, CachedPlayer> next = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : players.entrySet()) {
                String key = (String) entry.getKey();
                CachedPlayer cached = serializedPlayers.get(key);
                if (cached == null || cached.value() != entry.getValue()) {
                    part = new YamlConfiguration();
                    part.set("players", java.util.Collections.singletonMap(key, entry.getValue()));
                    String yaml = part.saveToString();
                    if (!yaml.startsWith("players:\n")) {
                        throw new IllegalStateException("Could not serialize player data section");
                    }
                    cached = new CachedPlayer(entry.getValue(), yaml.substring("players:\n".length()));
                }
                next.put(key, cached);
                result.append(cached.yaml());
            }
            serializedPlayers.clear();
            serializedPlayers.putAll(next);
        }
        return result.toString();
    }

    static YamlConfiguration snapshot(ConfigurationSection source) {
        YamlConfiguration copy = new YamlConfiguration();
        for (Map.Entry<String, Object> entry : source.getValues(false).entrySet()) {
            copy.set(entry.getKey(), detach(entry.getValue()));
        }
        return copy;
    }

    private static final class TrackedConfiguration extends YamlConfiguration {
        private final Map<String, Object> cached = new LinkedHashMap<>();
        private final Set<String> dirtyRoots = new LinkedHashSet<>();
        private final Set<String> dirtyPlayers = new LinkedHashSet<>();
        private boolean initialized;

        void initializeSnapshot() {
            for (Map.Entry<String, Object> entry : getValues(false).entrySet()) {
                cached.put(entry.getKey(), detach(entry.getValue()));
            }
            updateClans(this);
            initialized = true;
        }

        @Override
        public void set(String path, Object value) {
            super.set(path, value);
            if (!initialized) return;
            String[] parts = path.split("\\.", 3);
            if (parts[0].equals("players") && parts.length > 1 && !dirtyRoots.contains("players")) {
                dirtyPlayers.add(parts[1]);
            } else {
                dirtyRoots.add(parts[0]);
                if (parts[0].equals("players")) dirtyPlayers.clear();
            }
        }

        YamlConfiguration snapshotChanges() {
            Map<String, Object> next = new LinkedHashMap<>(cached);
            for (String root : dirtyRoots) {
                Object value = get(root);
                if (value == null) next.remove(root);
                else next.put(root, detach(value));
            }
            if (!dirtyRoots.contains("players") && !dirtyPlayers.isEmpty()) {
                Object current = next.get("players");
                if (current != null && !(current instanceof Map<?, ?>)) {
                    throw new IllegalStateException("Player data is not a map");
                }
                Map<String, Object> players = new LinkedHashMap<>();
                if (current instanceof Map<?, ?> existing) {
                    for (Map.Entry<?, ?> entry : existing.entrySet()) {
                        if (!(entry.getKey() instanceof String key)) {
                            throw new IllegalStateException("Invalid player data key");
                        }
                        players.put(key, entry.getValue());
                    }
                }
                for (String player : dirtyPlayers) {
                    Object value = get("players." + player);
                    if (value == null) players.remove(player);
                    else players.put(player, detach(value));
                }
                next.put("players", players);
            }
            YamlConfiguration snapshot = new YamlConfiguration();
            next.forEach(snapshot::set);
            if (dirtyRoots.contains("clans")) updateClans(this);
            cached.clear();
            cached.putAll(next);
            dirtyRoots.clear();
            dirtyPlayers.clear();
            return snapshot;
        }
    }

    private static Object detach(Object value) {
        if (value == null || value instanceof String || value instanceof Number
                || value instanceof Boolean || value instanceof Character) {
            return value;
        }
        if (value instanceof ConfigurationSection section) {
            return detach(section.getValues(false));
        }
        if (value instanceof ConfigurationSerializable serializable) {
            Map<String, Object> tagged = new LinkedHashMap<>();
            tagged.put(ConfigurationSerialization.SERIALIZED_TYPE_KEY,
                    ConfigurationSerialization.getAlias(value.getClass().asSubclass(ConfigurationSerializable.class)));
            serializable.serialize().forEach((key, item) -> tagged.put(key, detach(item)));
            return tagged;
        }
        if (value instanceof Map<?, ?> map) {
            Map<Object, Object> copy = new LinkedHashMap<>();
            map.forEach((key, item) -> copy.put(detach(key), detach(item)));
            return copy;
        }
        if (value instanceof List<?> list) {
            List<Object> copy = new ArrayList<>(list.size());
            list.forEach(item -> copy.add(detach(item)));
            return copy;
        }
        if (value instanceof Set<?> set) {
            Set<Object> copy = new LinkedHashSet<>();
            set.forEach(item -> copy.add(detach(item)));
            return copy;
        }
        if (value.getClass().isArray()) {
            int length = Array.getLength(value);
            if (value.getClass().getComponentType().isPrimitive()) {
                Object copy = Array.newInstance(value.getClass().getComponentType(), length);
                System.arraycopy(value, 0, copy, 0, length);
                return copy;
            }
            Object[] copy = new Object[length];
            for (int i = 0; i < length; i++) {
                copy[i] = detach(Array.get(value, i));
            }
            return copy;
        }
        throw new IllegalArgumentException("Unsupported player data type: " + value.getClass().getName());
    }
}
