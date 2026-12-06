package wtf.xylora.gamehub;

import java.io.File;
import java.io.IOException;
import java.util.Random;
import org.bukkit.Chunk;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.TreeType;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.data.type.Leaves;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitRunnable;

/** One-time lobby polish: grass instead of bare dirt, tree-themed spawn, persistent leaves and edge barriers. */
final class LobbyUpgrader {
    private static final int MIN_CX = -11;
    private static final int MAX_CX = 14;
    private static final int MIN_CZ = -16;
    private static final int MAX_CZ = 7;
    private static final int GROUND_MIN_Y = 48;
    private static final int GROUND_MAX_Y = 120;
    private static final int SPAWN_X = 17;
    private static final int SPAWN_Z = -2;
    private static final int THEME_RADIUS = 48;

    private final JavaPlugin plugin;
    private final World world;
    private final File marker;

    LobbyUpgrader(JavaPlugin plugin, World world, String markerName) {
        this.plugin = plugin;
        this.world = world;
        this.marker = new File(plugin.getDataFolder(), markerName);
    }

    void runOnce() {
        if (marker.exists()) {
            return;
        }
        new BukkitRunnable() {
            private int cx = MIN_CX;
            private int cz = MIN_CZ;
            private boolean barrierPass;
            private int paths;
            private int trees;
            private int moss;
            private int leaves;
            private int barriers;

            @Override
            public void run() {
                for (int step = 0; step < 2; step++) {
                    Chunk chunk = world.getChunkAt(cx, cz);
                    chunk.load(true);
                    if (!barrierPass) {
                        int[] r = upgradeChunk(chunk);
                        paths += r[0];
                        trees += r[1];
                        moss += r[2];
                        leaves += r[3];
                    } else {
                        barriers += barrierChunk(chunk);
                    }
                    if (++cz > MAX_CZ) {
                        cz = MIN_CZ;
                        if (++cx > MAX_CX) {
                            cx = MIN_CX;
                            if (barrierPass) {
                                finish();
                                cancel();
                                return;
                            }
                            barrierPass = true;
                        }
                    }
                }
            }

            private void finish() {
                plugin.getLogger().info("Lobby upgrade done: paths=" + paths + " trees=" + trees
                        + " moss=" + moss + " leaves=" + leaves + " barriers=" + barriers);
                try {
                    marker.getParentFile().mkdirs();
                    marker.createNewFile();
                } catch (IOException exception) {
                    plugin.getLogger().warning("Could not write lobby upgrade marker: " + exception.getMessage());
                }
            }
        }.runTaskTimer(plugin, 100L, 1L);
    }

    private int groundY(int x, int z) {
        for (int y = GROUND_MAX_Y; y >= GROUND_MIN_Y; y--) {
            Material type = world.getBlockAt(x, y, z).getType();
            if (type.isAir() || !type.isSolid() || isLeaves(type) || type == Material.BARRIER) {
                continue;
            }
            if (!world.getBlockAt(x, y + 1, z).getType().isSolid()
                    && !world.getBlockAt(x, y + 2, z).getType().isSolid()) {
                return y;
            }
        }
        return Integer.MIN_VALUE;
    }

    private static boolean isLeaves(Material type) {
        return type.name().endsWith("_LEAVES");
    }

    private boolean nearCrops(int x, int y, int z) {
        for (int dx = -4; dx <= 4; dx++) {
            for (int dz = -4; dz <= 4; dz++) {
                for (int dy = -2; dy <= 2; dy++) {
                    Material type = world.getBlockAt(x + dx, y + dy, z + dz).getType();
                    if (type == Material.FARMLAND || type == Material.WHEAT || type == Material.CARROTS
                            || type == Material.POTATOES || type == Material.BEETROOTS) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    private boolean openGrassArea(int x, int y, int z) {
        for (int dx = -3; dx <= 3; dx++) {
            for (int dz = -3; dz <= 3; dz++) {
                Material ground = world.getBlockAt(x + dx, y, z + dz).getType();
                if (ground != Material.GRASS_BLOCK && ground != Material.MOSS_BLOCK) {
                    return false;
                }
                for (int dy = 1; dy <= 9; dy++) {
                    if (!world.getBlockAt(x + dx, y + dy, z + dz).getType().isAir()) {
                        return false;
                    }
                }
            }
        }
        return true;
    }

    private int[] upgradeChunk(Chunk chunk) {
        int paths = 0;
        int trees = 0;
        int moss = 0;
        int leaves = 0;
        Random random = new Random(0x7265657CL * 31L + chunk.getX() * 7919L + chunk.getZ());
        int baseX = chunk.getX() << 4;
        int baseZ = chunk.getZ() << 4;
        for (int lx = 0; lx < 16; lx++) {
            for (int lz = 0; lz < 16; lz++) {
                int x = baseX + lx;
                int z = baseZ + lz;
                for (int y = GROUND_MIN_Y; y <= 140; y++) {
                    Block block = world.getBlockAt(x, y, z);
                    if (isLeaves(block.getType()) && block.getBlockData() instanceof Leaves) {
                        Leaves data = (Leaves) block.getBlockData();
                        if (!data.isPersistent()) {
                            data.setPersistent(true);
                            block.setBlockData(data, false);
                            leaves++;
                        }
                    }
                }
                int gy = groundY(x, z);
                if (gy == Integer.MIN_VALUE) {
                    continue;
                }
                Block ground = world.getBlockAt(x, gy, z);
                Material type = ground.getType();
                boolean airAbove = world.getBlockAt(x, gy + 1, z).getType().isAir();
                int dx = x - SPAWN_X;
                int dz = z - SPAWN_Z;
                boolean nearSpawn = dx * dx + dz * dz <= THEME_RADIUS * THEME_RADIUS;
                if ((type == Material.DIRT || type == Material.COARSE_DIRT || type == Material.DIRT_PATH) && airAbove
                        && !nearCrops(x, gy, z)) {
                    ground.setType(Material.GRASS_BLOCK, false);
                    paths++;
                } else if (nearSpawn && airAbove && (type == Material.STONE || type == Material.ANDESITE
                        || type == Material.GRAVEL || type == Material.TUFF)) {
                    ground.setType(Material.MOSS_BLOCK, false);
                    moss++;
                } else if (nearSpawn && airAbove && type == Material.GRASS_BLOCK && random.nextInt(70) == 0
                        && openGrassArea(x, gy, z)) {
                    TreeType tree = random.nextInt(3) == 0 ? TreeType.BIRCH
                            : random.nextInt(4) == 0 ? TreeType.REDWOOD : TreeType.TREE;
                    if (world.generateTree(new Location(world, x, gy + 1, z), random, tree)) {
                        trees++;
                    }
                }
            }
        }
        return new int[] {paths, trees, moss, leaves};
    }

    private boolean isVoidColumn(int x, int z) {
        for (int y = GROUND_MIN_Y; y <= GROUND_MAX_Y; y++) {
            Material type = world.getBlockAt(x, y, z).getType();
            if (!type.isAir() && type != Material.BARRIER) {
                return false;
            }
        }
        return true;
    }

    private int columnTop(int x, int z) {
        for (int y = 140; y >= GROUND_MIN_Y; y--) {
            Material type = world.getBlockAt(x, y, z).getType();
            if (!type.isAir() && type != Material.BARRIER) {
                return y;
            }
        }
        return Integer.MIN_VALUE;
    }

    private int barrierChunk(Chunk chunk) {
        int count = 0;
        int baseX = chunk.getX() << 4;
        int baseZ = chunk.getZ() << 4;
        for (int lx = 0; lx < 16; lx++) {
            for (int lz = 0; lz < 16; lz++) {
                int x = baseX + lx;
                int z = baseZ + lz;
                if (!isVoidColumn(x, z)) {
                    continue;
                }
                int top = Integer.MIN_VALUE;
                for (int dx = -1; dx <= 1; dx++) {
                    for (int dz = -1; dz <= 1; dz++) {
                        if (dx != 0 || dz != 0) {
                            top = Math.max(top, columnTop(x + dx, z + dz));
                        }
                    }
                }
                if (top == Integer.MIN_VALUE) {
                    continue;
                }
                int ceiling = Math.min(150, top + 8);
                for (int y = GROUND_MIN_Y - 8; y <= ceiling; y++) {
                    Block block = world.getBlockAt(x, y, z);
                    if (block.getType().isAir()) {
                        block.setType(Material.BARRIER, false);
                        count++;
                    }
                }
            }
        }
        return count;
    }
}
