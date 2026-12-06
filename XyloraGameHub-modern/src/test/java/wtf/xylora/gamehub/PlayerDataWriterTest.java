package wtf.xylora.gamehub;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.bukkit.configuration.file.YamlConfiguration;

public final class PlayerDataWriterTest {
    @SuppressWarnings("unchecked")
    public static void main(String[] args) throws Exception {
        Path directory = Files.createTempDirectory("player-data-test");
        File input = directory.resolve("input.yml").toFile();
        File output = directory.resolve("output.yml").toFile();
        try {
            YamlConfiguration seed = new YamlConfiguration();
            for (int i = 0; i < 4000; i++) {
                seed.set("players.p" + i + ".inventory", new ArrayList<>(List.of("stone", "diamond")));
                seed.set("players.p" + i + ".level", i);
            }
            seed.set("clans.alpha.members.p1", true);
            seed.set("next-island-id", 1);
            seed.save(input);
            YamlConfiguration data = PlayerDataWriter.load(input);
            PlayerDataWriter writer = new PlayerDataWriter(null);

            var snapshotChanges = data.getClass().getDeclaredMethod("snapshotChanges");
            snapshotChanges.setAccessible(true);
            YamlConfiguration frozen = (YamlConfiguration) snapshotChanges.invoke(data);
            String frozenYaml = frozen.saveToString();
            data.set("players.p1.level", 500);
            data.set("players.p2", null);
            data.set("players.new.level", 2);
            data.set("clans.alpha.members.p1", null);
            data.set("next-island-id", 2);
            if (!frozenYaml.equals(frozen.saveToString())) {
                throw new AssertionError("An earlier snapshot changed after source mutations");
            }
            writer.save(data, output, false);
            assertEqual(data, YamlConfiguration.loadConfiguration(output));

            data.set("players.p1.inventory", new ArrayList<>(List.of("new")));
            data.set("players.p1.level", 501);
            writer.save(data, output, false);
            assertEqual(data, YamlConfiguration.loadConfiguration(output));

            data.set("players", null);
            data.set("players.fresh.level", 10);
            writer.save(data, output, false);
            assertEqual(data, YamlConfiguration.loadConfiguration(output));

            UUID member = UUID.randomUUID();
            data.set("clans.alpha.name", "Alpha");
            data.set("clans.alpha.members." + member, true);
            writer.save(data, output, false);
            if (!"Alpha".equals(PlayerDataWriter.clanForChat(member))) {
                throw new AssertionError("Clan cache did not update");
            }
            data.set("clans.alpha.members." + member, null);
            writer.save(data, output, false);
            if (PlayerDataWriter.clanForChat(member) != null) {
                throw new AssertionError("Clan cache retained a removed member");
            }

            Files.delete(output.toPath());
            data.set("players.fresh.level", 11);
            writer.save(data, output, true);
            data.set("players.fresh.level", 12);
            writer.save(data, output, true);
            Thread.sleep(1000);
            if (output.exists()) {
                throw new AssertionError("Asynchronous saves were not batched");
            }
            long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(12);
            while (!output.exists() && System.nanoTime() < deadline) Thread.sleep(50);
            if (!output.exists()) throw new AssertionError("Batched save did not complete");
            assertEqual(data, YamlConfiguration.loadConfiguration(output));

            data.set("players.fresh.level", 13);
            writer.save(data, output, true);
            data.set("players.fresh.level", 14);
            writer.save(data, output, false);
            assertEqual(data, YamlConfiguration.loadConfiguration(output));

            var unusualPlayers = new java.util.LinkedHashMap<String, Object>();
            unusualPlayers.put("quoted: player", java.util.Map.of(
                    "message", "first line\nsecond line", "items", List.of("yes", "1: 2")));
            unusualPlayers.put("another player", java.util.Map.of("level", 7));
            data.set("players", unusualPlayers);
            writer.save(data, output, false);
            assertEqual(data, YamlConfiguration.loadConfiguration(output));
            data.set("players.quoted: player.message", "changed");
            data.set("players.another player", null);
            writer.save(data, output, false);
            assertEqual(data, YamlConfiguration.loadConfiguration(output));
            data.set("players", java.util.Map.of());
            writer.save(data, output, false);
            assertEqual(data, YamlConfiguration.loadConfiguration(output));
            if (args.length > 0) {
                org.yaml.snakeyaml.LoaderOptions options = new org.yaml.snakeyaml.LoaderOptions();
                options.setCodePointLimit(50_000_000);
                org.yaml.snakeyaml.Yaml yaml = new org.yaml.snakeyaml.Yaml(options);
                java.util.Map<String, Object> raw;
                try (var reader = Files.newBufferedReader(Path.of(args[0]))) {
                    raw = yaml.load(reader);
                }
                Class<?> trackedClass = Class.forName("wtf.xylora.gamehub.PlayerDataWriter$TrackedConfiguration");
                var constructor = trackedClass.getDeclaredConstructor();
                constructor.setAccessible(true);
                YamlConfiguration realData = (YamlConfiguration) constructor.newInstance();
                raw.forEach((key, value) -> {
                    if (value instanceof java.util.Map<?, ?> map) realData.createSection(key, map);
                    else realData.set(key, value);
                });
                var initialize = trackedClass.getDeclaredMethod("initializeSnapshot");
                initialize.setAccessible(true);
                initialize.invoke(realData);
                PlayerDataWriter realWriter = new PlayerDataWriter(null);
                realWriter.save(realData, output, false);
                try (var reader = Files.newBufferedReader(output.toPath())) {
                    if (!raw.equals(yaml.load(reader))) throw new AssertionError("Real data changed");
                }
                var players = (java.util.Map<String, Object>) raw.get("players");
                String player = players.keySet().iterator().next();
                var playerData = (java.util.Map<String, Object>) players.get(player);
                realData.set("players." + player + ".writer-test", "temporary");
                playerData.put("writer-test", "temporary");
                long started = System.nanoTime();
                realWriter.save(realData, output, false);
                System.out.printf("Incremental save: %.0f ms%n", (System.nanoTime() - started) / 1_000_000.0);
                try (var reader = Files.newBufferedReader(output.toPath())) {
                    if (!raw.equals(yaml.load(reader))) throw new AssertionError("Incremental real data changed");
                }
            }
            System.out.println("PLAYER_DATA_TEST_PASS");
        } finally {
            Files.deleteIfExists(input.toPath());
            Files.deleteIfExists(output.toPath());
            Files.deleteIfExists(directory);
        }
    }

    private static void assertEqual(YamlConfiguration expected, YamlConfiguration actual) {
        org.yaml.snakeyaml.LoaderOptions options = new org.yaml.snakeyaml.LoaderOptions();
        options.setCodePointLimit(50_000_000);
        org.yaml.snakeyaml.Yaml yaml = new org.yaml.snakeyaml.Yaml(options);
        Object before = yaml.load(PlayerDataWriter.snapshot(expected).saveToString());
        Object after = yaml.load(PlayerDataWriter.snapshot(actual).saveToString());
        if (!java.util.Objects.equals(before, after)) {
            throw new AssertionError("Saved player data differs from source");
        }
    }
}
