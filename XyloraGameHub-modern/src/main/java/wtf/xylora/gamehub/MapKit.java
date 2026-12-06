package wtf.xylora.gamehub;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.data.BlockData;

/** Block placement helpers and reusable structures for the Prop Hunt maps. */
final class MapKit {
    record Style(Material wall, Material frame, Material floor, Material roofStair, Material roofBlock,
            Material window, boolean flat) {}

    final World w;
    final int ox, oy, oz, size;
    final Random r;
    boolean dry;
    final List<Material> props = new ArrayList<>();
    final List<int[]> used = new ArrayList<>();
    private final Map<String, BlockData> cache = new HashMap<>();

    MapKit(World w, int ox, int oz, int size, long seed) {
        this.w = w;
        this.ox = ox;
        this.oy = 64;
        this.oz = oz;
        this.size = size;
        this.r = new Random(seed);
    }

    // ---------- primitives ----------

    private BlockData data(String key) {
        return cache.computeIfAbsent(key, Bukkit::createBlockData);
    }

    private static boolean needsPhysics(Material m) {
        String n = m.name();
        return n.endsWith("_FENCE") || n.endsWith("_PANE") || n.endsWith("_WALL") || n.equals("IRON_BARS")
                || n.endsWith("_FENCE_GATE") || n.contains("CHAIN");
    }

    void set(int x, int y, int z, Material m) {
        if (dry) {
            return;
        }
        w.getBlockAt(x, y, z).setBlockData(data(m.getKey().toString()), needsPhysics(m));
    }

    void set(int x, int y, int z, String blockData) {
        if (dry) {
            return;
        }
        w.getBlockAt(x, y, z).setBlockData(data(blockData), false);
    }

    void fill(int x1, int y1, int z1, int x2, int y2, int z2, Material m) {
        if (dry) {
            return;
        }
        BlockData d = data(m.getKey().toString());
        boolean phys = needsPhysics(m);
        for (int x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) {
            for (int y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
                for (int z = Math.min(z1, z2); z <= Math.max(z1, z2); z++) {
                    w.getBlockAt(x, y, z).setBlockData(d, phys);
                }
            }
        }
    }

    void stair(int x, int y, int z, Material m, String facing, boolean top) {
        set(x, y, z, m.getKey() + "[facing=" + facing + ",half=" + (top ? "top" : "bottom") + "]");
    }

    void slab(int x, int y, int z, Material m, boolean top) {
        set(x, y, z, m.getKey() + "[type=" + (top ? "top" : "bottom") + "]");
    }

    Material at(int x, int y, int z) {
        return w.getBlockAt(x, y, z).getType();
    }

    boolean free(int x, int z, int sx, int sz, int margin) {
        if (x - margin < ox + 3 || z - margin < oz + 3 || x + sx + margin > ox + size - 3 || z + sz + margin > oz + size - 3) {
            return false;
        }
        for (int[] u : used) {
            if (x - margin < u[0] + u[2] && x + sx + margin > u[0] && z - margin < u[1] + u[3] && z + sz + margin > u[1]) {
                return false;
            }
        }
        return true;
    }

    void reserve(int x, int z, int sx, int sz) {
        used.add(new int[] {x, z, sx, sz});
    }

    int ground() {
        return oy - 1;
    }

    // ---------- terrain ----------

    void terrain(Material subsoil, Material top) {
        fill(ox, oy - 5, oz, ox + size - 1, oy - 2, oz + size - 1, subsoil);
        fill(ox, oy - 1, oz, ox + size - 1, oy - 1, oz + size - 1, top);
        // invisible boundary so nobody leaves the map
        fill(ox - 1, oy, oz - 1, ox + size, oy + 40, oz - 1, Material.BARRIER);
        fill(ox - 1, oy, oz + size, ox + size, oy + 40, oz + size, Material.BARRIER);
        fill(ox - 1, oy, oz, ox - 1, oy + 40, oz + size - 1, Material.BARRIER);
        fill(ox + size, oy, oz, ox + size, oy + 40, oz + size - 1, Material.BARRIER);
    }

    void road(int x1, int z1, int x2, int z2, Material m) {
        fill(x1, oy - 1, z1, x2, oy - 1, z2, m);
        reserve(Math.min(x1, x2), Math.min(z1, z2), Math.abs(x2 - x1) + 1, Math.abs(z2 - z1) + 1);
    }

    void pond(int cx, int cz, int rx, int rz, Material bank, Material water) {
        for (int x = cx - rx - 1; x <= cx + rx + 1; x++) {
            for (int z = cz - rz - 1; z <= cz + rz + 1; z++) {
                double d = Math.pow((x - cx) / (double) rx, 2) + Math.pow((z - cz) / (double) rz, 2);
                if (d <= 1.0) {
                    fill(x, oy - 4, z, x, oy - 2, z, Material.CLAY);
                    set(x, oy - 1, z, water);
                    fill(x, oy, z, x, oy + 3, z, Material.AIR);
                } else if (d <= 1.5) {
                    set(x, oy - 1, z, bank);
                }
            }
        }
        reserve(cx - rx - 1, cz - rz - 1, rx * 2 + 3, rz * 2 + 3);
    }

    // ---------- nature ----------

    void oak(int x, int z, int height) {
        int y = oy;
        fill(x, y, z, x, y + height - 1, z, Material.OAK_LOG);
        String leaves = "minecraft:oak_leaves[persistent=true]";
        for (int dy = height - 3; dy <= height + 1; dy++) {
            int rad = dy >= height ? 1 : 2;
            for (int dx = -rad; dx <= rad; dx++) {
                for (int dz = -rad; dz <= rad; dz++) {
                    if (Math.abs(dx) == rad && Math.abs(dz) == rad && (dy >= height || r.nextBoolean())) {
                        continue;
                    }
                    if (at(x + dx, y + dy, z + dz) == Material.AIR) {
                        set(x + dx, y + dy, z + dz, leaves);
                    }
                }
            }
        }
    }

    void spruce(int x, int z, int height, boolean snowy) {
        int y = oy;
        fill(x, y, z, x, y + height, z, Material.SPRUCE_LOG);
        String leaves = "minecraft:spruce_leaves[persistent=true]";
        int rad = 1;
        for (int dy = 2; dy <= height + 1; dy++) {
            int layer = (height + 1 - dy);
            rad = Math.min(3, 1 + layer / 2);
            if (dy % 2 == 1 && rad > 1) {
                rad--;
            }
            for (int dx = -rad; dx <= rad; dx++) {
                for (int dz = -rad; dz <= rad; dz++) {
                    if (Math.abs(dx) + Math.abs(dz) > rad + 1) {
                        continue;
                    }
                    if (at(x + dx, y + dy, z + dz) == Material.AIR) {
                        set(x + dx, y + dy, z + dz, leaves);
                    }
                }
            }
        }
        set(x, y + height + 2, z, leaves);
        if (snowy) {
            set(x, y + height + 3, z, "minecraft:snow[layers=2]");
        }
    }

    void palm(int x, int z, int height) {
        int lean = r.nextInt(4);
        int dx = lean == 0 ? 1 : lean == 1 ? -1 : 0;
        int dz = lean == 2 ? 1 : lean == 3 ? -1 : 0;
        int cx = x, cz = z;
        for (int i = 0; i < height; i++) {
            set(cx, oy + i, cz, Material.JUNGLE_LOG);
            if (i == height / 2 || i == height - 2) {
                cx += dx;
                cz += dz;
            }
        }
        int top = oy + height;
        String leaf = "minecraft:jungle_leaves[persistent=true]";
        for (int[] d : new int[][] {{1, 0}, {-1, 0}, {0, 1}, {0, -1}}) {
            set(cx + d[0], top, cz + d[1], leaf);
            set(cx + d[0] * 2, top, cz + d[1] * 2, leaf);
            set(cx + d[0] * 3, top - 1, cz + d[1] * 3, leaf);
        }
        set(cx, top, cz, leaf);
        set(cx, top + 1, cz, leaf);
        set(cx + 1, top, cz + 1, leaf);
        set(cx - 1, top, cz - 1, leaf);
    }

    void cactus(int x, int z, int h) {
        for (int i = 0; i < h; i++) {
            set(x, oy + i, z, Material.CACTUS);
        }
    }

    void lamp(int x, int z, Material post) {
        fill(x, oy, z, x, oy + 3, z, post);
        set(x, oy + 4, z, Material.LANTERN);
    }

    void well(int cx, int cz, Material stone, Material roof) {
        fill(cx - 1, oy, cz - 1, cx + 1, oy, cz + 1, stone);
        set(cx, oy, cz, Material.WATER);
        for (int[] c : new int[][] {{-1, -1}, {1, -1}, {-1, 1}, {1, 1}}) {
            fill(cx + c[0], oy + 1, cz + c[1], cx + c[0], oy + 3, cz + c[1], Material.OAK_FENCE);
        }
        fill(cx - 2, oy + 4, cz - 2, cx + 2, oy + 4, cz + 2, roof);
        reserve(cx - 3, cz - 3, 7, 7);
    }

    void stall(int x, int z, Material awningA, Material awningB, Material post, Material counter, Material goods) {
        fill(x, oy, z, x, oy + 2, z, post);
        fill(x + 4, oy, z, x + 4, oy + 2, z, post);
        fill(x, oy, z + 3, x, oy + 2, z + 3, post);
        fill(x + 4, oy, z + 3, x + 4, oy + 2, z + 3, post);
        for (int dx = 0; dx <= 4; dx++) {
            for (int dz = 0; dz <= 3; dz++) {
                set(x + dx, oy + 3, z + dz, (dx + dz) % 2 == 0 ? awningA : awningB);
            }
        }
        fill(x + 1, oy, z + 1, x + 3, oy, z + 1, counter);
        set(x + 1, oy + 1, z + 1, goods);
        set(x + 3, oy + 1, z + 1, goods);
        set(x + 2, oy + 1, z + 1, Material.LANTERN);
        reserve(x - 1, z - 1, 7, 6);
    }

    void dome(int cx, int cy, int cz, int rad, Material m) {
        for (int x = -rad; x <= rad; x++) {
            for (int y = 0; y <= rad; y++) {
                for (int z = -rad; z <= rad; z++) {
                    double d = Math.sqrt(x * x + y * y + z * z);
                    if (d <= rad + 0.3 && d >= rad - 1.0) {
                        set(cx + x, cy + y, cz + z, m);
                    }
                }
            }
        }
    }

    void cylinder(int cx, int cz, int rad, int y1, int y2, Material m, boolean hollow) {
        for (int x = -rad; x <= rad; x++) {
            for (int z = -rad; z <= rad; z++) {
                double d = Math.sqrt(x * x + z * z);
                if (d <= rad + 0.3 && (!hollow || d >= rad - 1.0)) {
                    fill(cx + x, y1, cz + z, cx + x, y2, cz + z, m);
                }
            }
        }
    }

    // ---------- buildings ----------

    /** door: 0 = south (+z), 1 = north (-z), 2 = east (+x), 3 = west (-x). */
    void house(int x, int z, int bw, int bd, int floors, Style s, int door) {
        int y = oy;
        int h = floors * 4;
        reserve(x - 1, z - 1, bw + 2, bd + 2);
        fill(x, y - 1, z, x + bw - 1, y - 1, z + bd - 1, s.floor());
        fill(x, y, z, x + bw - 1, y + h - 1, z + bd - 1, s.wall());
        fill(x + 1, y, z + 1, x + bw - 2, y + h - 2, z + bd - 2, Material.AIR);
        for (int[] c : new int[][] {{x, z}, {x + bw - 1, z}, {x, z + bd - 1}, {x + bw - 1, z + bd - 1}}) {
            fill(c[0], y - 1, c[1], c[0], y + h - 1, c[1], s.frame());
        }
        for (int k = 1; k <= floors; k++) {
            int fy = y + 4 * k - 1;
            fill(x + 1, fy, z + 1, x + bw - 2, fy, z + bd - 2, s.floor());
            fill(x, fy, z, x + bw - 1, fy, z, s.frame());
            fill(x, fy, z + bd - 1, x + bw - 1, fy, z + bd - 1, s.frame());
            fill(x, fy, z, x, fy, z + bd - 1, s.frame());
            fill(x + bw - 1, fy, z, x + bw - 1, fy, z + bd - 1, s.frame());
        }
        for (int f = 0; f < floors; f++) {
            int wy = y + 4 * f + 1;
            for (int xx = x + 2; xx <= x + bw - 3; xx += 3) {
                fill(xx, wy, z, xx, wy + 1, z, s.window());
                fill(xx, wy, z + bd - 1, xx, wy + 1, z + bd - 1, s.window());
            }
            for (int zz = z + 2; zz <= z + bd - 3; zz += 3) {
                fill(x, wy, zz, x, wy + 1, zz, s.window());
                fill(x + bw - 1, wy, zz, x + bw - 1, wy + 1, zz, s.window());
            }
        }
        // doorway plus a small porch step
        int cx = x + bw / 2, cz = z + bd / 2;
        switch (door) {
            case 0 -> {
                fill(cx, y, z + bd - 1, cx, y + 1, z + bd - 1, Material.AIR);
                set(cx, y - 1, z + bd, s.floor());
            }
            case 1 -> {
                fill(cx, y, z, cx, y + 1, z, Material.AIR);
                set(cx, y - 1, z - 1, s.floor());
            }
            case 2 -> {
                fill(x + bw - 1, y, cz, x + bw - 1, y + 1, cz, Material.AIR);
                set(x + bw, y - 1, cz, s.floor());
            }
            default -> {
                fill(x, y, cz, x, y + 1, cz, Material.AIR);
                set(x - 1, y - 1, cz, s.floor());
            }
        }
        // ladder between floors
        for (int f = 1; f < floors; f++) {
            set(x + 1, y + 4 * f - 1, z + 1, Material.AIR);
        }
        if (floors > 1) {
            for (int yy = y; yy < y + h - 4; yy++) {
                set(x + 1, yy, z + 1, "minecraft:ladder[facing=south]");
            }
        }
        roof(x, z, bw, bd, y + h, s);
        for (int f = 0; f < floors; f++) {
            furnish(x, z, bw, bd, y + 4 * f, f > 0 || door < 0);
        }
    }

    private void roof(int x, int z, int bw, int bd, int ry, Style s) {
        if (s.flat()) {
            fill(x, ry, z, x + bw - 1, ry, z + bd - 1, s.roofBlock());
            fill(x, ry + 1, z, x + bw - 1, ry + 1, z, s.wall());
            fill(x, ry + 1, z + bd - 1, x + bw - 1, ry + 1, z + bd - 1, s.wall());
            fill(x, ry + 1, z, x, ry + 1, z + bd - 1, s.wall());
            fill(x + bw - 1, ry + 1, z, x + bw - 1, ry + 1, z + bd - 1, s.wall());
            return;
        }
        if (bw <= bd) {
            for (int i = 0; ; i++) {
                int left = x - 1 + i, right = x + bw - i, y = ry + i;
                if (left > right) {
                    break;
                }
                if (left == right) {
                    fill(left, y, z - 1, left, y, z + bd, s.roofBlock());
                    break;
                }
                for (int zz = z - 1; zz <= z + bd; zz++) {
                    stair(left, y, zz, s.roofStair(), "east", false);
                    stair(right, y, zz, s.roofStair(), "west", false);
                }
                for (int xx = left + 1; xx <= right - 1; xx++) {
                    set(xx, y, z, s.wall());
                    set(xx, y, z + bd - 1, s.wall());
                }
            }
        } else {
            for (int i = 0; ; i++) {
                int near = z - 1 + i, far = z + bd - i, y = ry + i;
                if (near > far) {
                    break;
                }
                if (near == far) {
                    fill(x - 1, y, near, x + bw, y, near, s.roofBlock());
                    break;
                }
                for (int xx = x - 1; xx <= x + bw; xx++) {
                    stair(xx, y, near, s.roofStair(), "south", false);
                    stair(xx, y, far, s.roofStair(), "north", false);
                }
                for (int zz = near + 1; zz <= far - 1; zz++) {
                    set(x, y, zz, s.wall());
                    set(x + bw - 1, y, zz, s.wall());
                }
            }
        }
    }

    private void furnish(int x, int z, int bw, int bd, int fy, boolean upper) {
        int ix1 = x + 2, ix2 = x + bw - 3, iz1 = z + 2, iz2 = z + bd - 3;
        if (ix2 < ix1 || iz2 < iz1) {
            return;
        }
        Material[] rugs = {Material.RED_CARPET, Material.BLUE_CARPET, Material.GREEN_CARPET, Material.BROWN_CARPET,
            Material.CYAN_CARPET, Material.YELLOW_CARPET};
        Material rug = rugs[r.nextInt(rugs.length)];
        int rx = ix1 + r.nextInt(Math.max(1, ix2 - ix1 - 1)), rz = iz1 + r.nextInt(Math.max(1, iz2 - iz1 - 1));
        fill(rx, fy, rz, Math.min(ix2, rx + 2), fy, Math.min(iz2, rz + 2), rug);
        set(rx + 1 > ix2 ? rx : rx + 1, fy, rz + 1 > iz2 ? rz : rz + 1, Material.OAK_FENCE);
        set(rx + 1 > ix2 ? rx : rx + 1, fy + 1, rz + 1 > iz2 ? rz : rz + 1, Material.OAK_PRESSURE_PLATE);
        Material[] pieces = {Material.CRAFTING_TABLE, Material.FURNACE, Material.BARREL, Material.BOOKSHELF,
            Material.CHEST, Material.BOOKSHELF, Material.BARREL};
        int cx = x + 1;
        for (int i = 0; i < 4; i++) {
            int px = x + 1 + r.nextInt(Math.max(1, bw - 2)), pz = r.nextBoolean() ? z + 1 : z + bd - 2;
            if (px == x + 1 && pz == z + 1) {
                continue;
            }
            if (at(px, fy, pz) == Material.AIR) {
                set(px, fy, pz, pieces[r.nextInt(pieces.length)]);
            }
        }
        int lx = x + bw / 2, lz = z + bd / 2;
        set(lx, fy + 2, lz, "minecraft:lantern[hanging=true]");
    }

    void crate(int x, int y, int z, Material m) {
        set(x, y, z, m);
    }

    // ---------- scatter ----------

    void scatterHouses(int count, Style[] palettes, int minW, int maxW, int minD, int maxD, int maxFloors, int cx, int cz) {
        for (int tries = 0; tries < 6000 && count > 0; tries++) {
            int bw = minW + r.nextInt(maxW - minW + 1), bd = minD + r.nextInt(maxD - minD + 1);
            int x = ox + 6 + r.nextInt(size - 12 - bw), z = oz + 6 + r.nextInt(size - 12 - bd);
            if (!free(x, z, bw, bd, 3)) {
                continue;
            }
            int hx = x + bw / 2, hz = z + bd / 2;
            int door;
            if (Math.abs(hx - cx) > Math.abs(hz - cz)) {
                door = hx < cx ? 2 : 3;
            } else {
                door = hz < cz ? 0 : 1;
            }
            Style s = palettes[r.nextInt(palettes.length)];
            house(x, z, bw, bd, 1 + r.nextInt(maxFloors), s, door);
            count--;
        }
    }

    private boolean inReserved(int x, int z) {
        for (int[] u : used) {
            if (x >= u[0] && x < u[0] + u[2] && z >= u[1] && z < u[1] + u[3]) {
                return true;
            }
        }
        return false;
    }

    /** Small themed piles (wood stacks, crates, rubble) with a block or two missing where a hider can sit. */
    void scatterProps(int count, Material[] pool) {
        for (int i = 0; i < count; i++) {
            int x = ox + 4 + r.nextInt(size - 10), z = oz + 4 + r.nextInt(size - 10);
            int sx = 2 + r.nextInt(3), sz = 2 + r.nextInt(2);
            if (!free(x, z, sx, sz, 1) || !at(x, oy - 1, z).isSolid() || at(x, oy, z) != Material.AIR) {
                continue;
            }
            reserve(x, z, sx, sz);
            Material m = pool[r.nextInt(pool.length)];
            Material top = pool[r.nextInt(pool.length)];
            int hgt = 1 + r.nextInt(3);
            for (int dx = 0; dx < sx; dx++) {
                for (int dz = 0; dz < sz; dz++) {
                    int hh = Math.max(1, hgt - r.nextInt(2));
                    for (int dy = 0; dy < hh; dy++) {
                        set(x + dx, oy + dy, z + dz, dy == hh - 1 && hh > 1 ? top : m);
                    }
                }
            }
            // missing blocks
            set(x + r.nextInt(sx), oy, z + r.nextInt(sz), Material.AIR);
            if (r.nextInt(2) == 0) {
                set(x + r.nextInt(sx), oy + 1, z + r.nextInt(sz), Material.AIR);
            }
        }
    }

    /** Knock a few single blocks out of the outer walls of the houses built so far. */
    void holes(int fromIndex, int perHouse) {
        for (int i = fromIndex; i < used.size(); i++) {
            int[] u = used.get(i);
            int x = u[0] + 1, z = u[1] + 1, bw = u[2] - 2, bd = u[3] - 2;
            if (bw < 5 || bd < 5) {
                continue;
            }
            for (int n = 0; n < perHouse; n++) {
                int px, pz;
                if (r.nextBoolean()) {
                    px = x + 1 + r.nextInt(bw - 2);
                    pz = r.nextBoolean() ? z : z + bd - 1;
                } else {
                    px = r.nextBoolean() ? x : x + bw - 1;
                    pz = z + 1 + r.nextInt(bd - 2);
                }
                int py = oy + r.nextInt(2);
                Material m = at(px, py, pz);
                if (m != Material.AIR && !m.name().endsWith("_PANE") && !m.name().contains("LOG")) {
                    set(px, py, pz, Material.AIR);
                }
            }
        }
    }

    void scatterTrees(int count, int kind) {
        for (int i = 0; i < count; i++) {
            int x = ox + 4 + r.nextInt(size - 8), z = oz + 4 + r.nextInt(size - 8);
            if (!free(x - 2, z - 2, 5, 5, 0) || !at(x, oy - 1, z).isSolid()) {
                continue;
            }
            switch (kind) {
                case 0 -> oak(x, z, 4 + r.nextInt(3));
                case 1 -> spruce(x, z, 5 + r.nextInt(4), true);
                case 2 -> palm(x, z, 5 + r.nextInt(3));
                default -> cactus(x, z, 2 + r.nextInt(3));
            }
            reserve(x - 2, z - 2, 5, 5);
        }
    }

    void scatterFlowers(int count, Material[] flowers, Material ground) {
        for (int i = 0; i < count; i++) {
            int x = ox + 3 + r.nextInt(size - 6), z = oz + 3 + r.nextInt(size - 6);
            if (at(x, oy, z) == Material.AIR && at(x, oy - 1, z) == ground) {
                boolean inside = false;
                for (int[] u : used) {
                    if (x >= u[0] && x < u[0] + u[2] && z >= u[1] && z < u[1] + u[3]) {
                        inside = true;
                        break;
                    }
                }
                if (!inside) {
                    set(x, oy, z, flowers[r.nextInt(flowers.length)]);
                }
            }
        }
    }

    void lampsAlong(int x1, int z1, int x2, int z2, int step, Material post) {
        if (x1 == x2) {
            for (int z = z1; z <= z2; z += step) {
                lamp(x1, z, post);
            }
        } else {
            for (int x = x1; x <= x2; x += step) {
                lamp(x, z1, post);
            }
        }
    }

    List<Location> spawns(int count) {
        List<Location> out = new ArrayList<>();
        for (int tries = 0; tries < 40000 && out.size() < count; tries++) {
            int x = ox + 3 + r.nextInt(size - 6), z = oz + 3 + r.nextInt(size - 6);
            Material below = at(x, oy - 1, z);
            if (below.isSolid() && below != Material.BARRIER && !below.name().endsWith("_LEAVES") && !below.name().contains("ICE")
                    && at(x, oy, z) == Material.AIR && at(x, oy + 1, z) == Material.AIR && at(x, oy + 2, z) == Material.AIR) {
                out.add(new Location(w, x + 0.5, oy, z + 0.5));
            }
        }
        return out;
    }

    // ---------- landmarks ----------

    void fence(int x, int z, int bw, int bd, int doorSide) {
        for (int i = 0; i < bw; i++) {
            boolean gap = Math.abs(i - bw / 2) <= 1;
            if (!(doorSide == 1 && gap)) {
                fenceAt(x + i, z);
            }
            if (!(doorSide == 0 && gap)) {
                fenceAt(x + i, z + bd - 1);
            }
        }
        for (int i = 1; i < bd - 1; i++) {
            fenceAt(x, z + i);
            fenceAt(x + bw - 1, z + i);
        }
    }

    private void fenceAt(int x, int z) {
        if (at(x, oy, z) == Material.AIR && at(x, oy - 1, z).isSolid()) {
            set(x, oy, z, Material.OAK_FENCE);
        }
    }

    void lighthouse(int x, int z) {
        reserve(x - 8, z - 8, 17, 17);
        for (int i = 0; i < 24; i++) {
            int rad = 5 - i / 9;
            cylinder(x, z, rad, oy + i, oy + i, (i / 3) % 2 == 0 ? Material.WHITE_CONCRETE : Material.RED_CONCRETE, true);
        }
        cylinder(x, z, 5, oy - 1, oy - 1, Material.STONE_BRICKS, false);
        fill(x, oy, z + 5, x, oy + 1, z + 5, Material.AIR);
        for (int yy = oy; yy < oy + 24; yy++) {
            set(x, yy, z + 2, "minecraft:ladder[facing=north]");
        }
        cylinder(x, z, 3, oy + 24, oy + 24, Material.IRON_BLOCK, false);
        fill(x, oy + 24, z + 2, x, oy + 24, z + 2, Material.AIR);
        for (int dx = -2; dx <= 2; dx++) {
            for (int dz = -2; dz <= 2; dz++) {
                if (Math.abs(dx) == 2 || Math.abs(dz) == 2) {
                    fill(x + dx, oy + 25, z + dz, x + dx, oy + 26, z + dz, Material.GLASS);
                }
            }
        }
        set(x, oy + 25, z, Material.SEA_LANTERN);
        cylinder(x, z, 3, oy + 27, oy + 27, Material.RED_CONCRETE, false);
        set(x, oy + 28, z, Material.LIGHTNING_ROD);
    }

    void igloo(int x, int z) {
        reserve(x - 6, z - 6, 13, 13);
        for (int dx = -4; dx <= 4; dx++) {
            for (int dy = 0; dy <= 4; dy++) {
                for (int dz = -4; dz <= 4; dz++) {
                    double d = Math.sqrt(dx * dx + dy * dy + dz * dz);
                    if (d <= 4.4 && d >= 3.3) {
                        set(x + dx, oy + dy, z + dz, Material.SNOW_BLOCK);
                    }
                }
            }
        }
        fill(x - 3, oy - 1, z - 3, x + 3, oy - 1, z + 3, Material.SPRUCE_PLANKS);
        fill(x - 1, oy, z + 3, x + 1, oy + 2, z + 4, Material.AIR);
        fill(x - 2, oy, z + 5, x + 2, oy + 3, z + 6, Material.AIR);
        for (int dx = -1; dx <= 1; dx += 2) {
            fill(x + dx * 2, oy, z + 4, x + dx * 2, oy + 2, z + 5, Material.SNOW_BLOCK);
        }
        fill(x - 1, oy + 3, z + 3, x + 1, oy + 3, z + 5, Material.SNOW_BLOCK);
        set(x, oy, z, Material.CRAFTING_TABLE);
        set(x - 2, oy, z - 2, Material.RED_BED);
        set(x + 2, oy, z - 1, Material.BARREL);
        set(x, oy + 3, z, "minecraft:lantern[hanging=true]");
    }

    void warehouse(int x, int z, int bw, int bd) {
        reserve(x - 2, z - 2, bw + 4, bd + 4);
        int h = 12;
        fill(x, oy - 1, z, x + bw - 1, oy - 1, z + bd - 1, Material.SMOOTH_STONE);
        fill(x, oy, z, x + bw - 1, oy + h, z + bd - 1, Material.LIGHT_GRAY_CONCRETE);
        fill(x + 1, oy, z + 1, x + bw - 2, oy + h - 1, z + bd - 2, Material.AIR);
        fill(x, oy + h + 1, z, x + bw - 1, oy + h + 1, z + bd - 1, Material.IRON_BLOCK);
        for (int i = 6; i < bw - 4; i += 6) {
            fill(x + i, oy + 6, z, x + i + 2, oy + 8, z, Material.GLASS_PANE);
            fill(x + i, oy + 6, z + bd - 1, x + i + 2, oy + 8, z + bd - 1, Material.GLASS_PANE);
        }
        fill(x + bw / 2 - 3, oy, z + bd - 1, x + bw / 2 + 3, oy + 6, z + bd - 1, Material.AIR);
        fill(x + 3, oy, z, x + 8, oy + 5, z, Material.AIR);
        for (int i = 8; i < bw - 8; i += 12) {
            fill(x + i, oy, z, x + i, oy + h, z, Material.GRAY_CONCRETE);
        }
        // shelving racks
        for (int rx = x + 5; rx < x + bw - 6; rx += 8) {
            for (int rz = z + 6; rz < z + bd - 12; rz += 10) {
                for (int lvl = 0; lvl < 4; lvl++) {
                    fill(rx, oy + lvl * 3, rz, rx + 3, oy + lvl * 3, rz + 1, Material.OAK_PLANKS);
                    set(rx + r.nextInt(4), oy + lvl * 3 + 1, rz, r.nextBoolean() ? Material.BARREL : Material.OAK_PLANKS);
                }
                for (int[] c : new int[][] {{rx, rz}, {rx + 3, rz}, {rx, rz + 1}, {rx + 3, rz + 1}}) {
                    fill(c[0], oy, c[1], c[0], oy + 9, c[1], Material.IRON_BARS);
                }
            }
        }
        set(x + bw / 2, oy + h - 1, z + bd / 2, "minecraft:lantern[hanging=true]");
        for (int lx = x + 8; lx < x + bw - 6; lx += 12) {
            for (int lz = z + 8; lz < z + bd - 6; lz += 12) {
                set(lx, oy + h - 1, lz, "minecraft:lantern[hanging=true]");
            }
        }
    }

    void container(int x, int z, int cw, int cd, Material m, boolean alongX, boolean stacked) {
        reserve(x - 1, z - 1, cw + 2, cd + 2);
        for (int lvl = 0; lvl < (stacked ? 2 : 1); lvl++) {
            int y = oy + lvl * 4;
            fill(x, y, z, x + cw - 1, y + 3, z + cd - 1, m);
            fill(x + 1, y + 1, z + 1, x + cw - 2, y + 2, z + cd - 2, Material.AIR);
            if (alongX) {
                fill(x + cw - 1, y + 1, z + 1, x + cw - 1, y + 2, z + cd - 2, Material.AIR);
            } else {
                fill(x + 1, y + 1, z + cd - 1, x + cw - 2, y + 2, z + cd - 1, Material.AIR);
            }
            set(x + 1, y + 1, z + 1, Material.BARREL);
        }
    }

    void car(int x, int z, Material body) {
        if (!free(x, z, 4, 2, 0)) {
            return;
        }
        reserve(x, z, 4, 2);
        fill(x, oy, z, x + 3, oy, z + 1, body);
        fill(x + 1, oy + 1, z, x + 2, oy + 1, z + 1, Material.GLASS);
        fill(x + 1, oy + 2, z, x + 2, oy + 2, z + 1, body);
        set(x, oy + 1, z, Material.BLACK_CONCRETE);
        set(x + 3, oy + 1, z + 1, Material.BLACK_CONCRETE);
    }

    void pool(int x, int z, int bw, int bd) {
        reserve(x - 3, z - 3, bw + 6, bd + 6);
        fill(x - 2, oy - 1, z - 2, x + bw + 1, oy - 1, z + bd + 1, Material.QUARTZ_BLOCK);
        fill(x, oy - 3, z, x + bw - 1, oy - 2, z + bd - 1, Material.LIGHT_BLUE_CONCRETE);
        fill(x, oy - 1, z, x + bw - 1, oy - 1, z + bd - 1, Material.WATER);
        for (int i = 0; i < bw; i += 4) {
            set(x + i, oy, z - 2, Material.WHITE_CARPET);
            set(x + i + 1, oy, z - 2, Material.WHITE_CARPET);
        }
        fill(x - 2, oy, z + bd + 1, x - 2, oy + 2, z + bd + 1, Material.IRON_BARS);
        set(x + bw + 1, oy, z, Material.IRON_BARS);
    }

    void playground(int x, int z) {
        reserve(x - 1, z - 1, 14, 16);
        fill(x, oy - 1, z, x + 12, oy - 1, z + 14, Material.SAND);
        // slide tower
        fill(x + 1, oy, z + 1, x + 1, oy + 4, z + 1, Material.OAK_FENCE);
        fill(x + 4, oy, z + 1, x + 4, oy + 4, z + 1, Material.OAK_FENCE);
        fill(x + 1, oy + 4, z + 1, x + 4, oy + 4, z + 3, Material.OAK_PLANKS);
        for (int i = 0; i < 4; i++) {
            stair(x + 2, oy + 3 - i, z + 4 + i, Material.OAK_STAIRS, "north", false);
        }
        // swings
        fill(x + 7, oy, z + 8, x + 7, oy + 4, z + 8, Material.OAK_FENCE);
        fill(x + 12, oy, z + 8, x + 12, oy + 4, z + 8, Material.OAK_FENCE);
        fill(x + 7, oy + 4, z + 8, x + 12, oy + 4, z + 8, Material.OAK_LOG);
        for (int sx = 8; sx <= 11; sx += 3) {
            set(x + sx, oy + 3, z + 8, Material.IRON_CHAIN);
            set(x + sx, oy + 2, z + 8, Material.IRON_CHAIN);
            slab(x + sx, oy + 1, z + 8, Material.OAK_SLAB, true);
        }
        // sandbox + seesaw
        fill(x + 1, oy, z + 9, x + 4, oy, z + 12, Material.OAK_PLANKS);
        fill(x + 2, oy, z + 10, x + 3, oy, z + 11, Material.AIR);
        slab(x + 8, oy, z + 2, Material.OAK_SLAB, false);
        slab(x + 9, oy, z + 2, Material.OAK_SLAB, false);
        slab(x + 10, oy, z + 2, Material.OAK_SLAB, false);
        set(x + 9, oy - 1, z + 2, Material.OAK_PLANKS);
    }
}
