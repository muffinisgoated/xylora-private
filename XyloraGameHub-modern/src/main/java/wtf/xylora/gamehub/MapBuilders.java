package wtf.xylora.gamehub;

import org.bukkit.Material;
import org.bukkit.World;
import wtf.xylora.gamehub.MapKit.Style;

/** The five hand-built Prop Hunt maps (the sixth, Metro Station, is loaded from a schematic). */
final class MapBuilders {
    static final int SIZE = 160;

    private MapBuilders() {}

    private static void props(MapKit k, Material... m) {
        for (Material x : m) {
            k.props.add(x);
        }
    }

    // ---------------------------------------------------------------- medieval
    static MapKit medieval(World w, int ox, int oz, boolean dry) {
        MapKit k = new MapKit(w, ox, oz, SIZE, 11);
        k.dry = dry;
        int y = k.oy;
        k.terrain(Material.DIRT, Material.GRASS_BLOCK);
        // river along z, with bridges where the roads cross
        int rz = oz + 112;
        for (int x = ox; x < ox + SIZE; x++) {
            for (int z = rz; z < rz + 6; z++) {
                k.fill(x, y - 4, z, x, y - 2, z, Material.CLAY);
                k.set(x, y - 1, z, Material.WATER);
            }
        }
        k.reserve(ox, rz - 1, SIZE, 8);
        int cx = ox + SIZE / 2, cz = oz + 60;
        k.road(cx - 2, oz + 3, cx + 2, oz + SIZE - 4, Material.COBBLESTONE);
        k.road(ox + 3, cz - 2, ox + SIZE - 4, cz + 2, Material.COBBLESTONE);
        for (int z = rz; z < rz + 6; z++) {
            k.fill(cx - 2, y - 1, z, cx + 2, y - 1, z, Material.OAK_PLANKS);
            k.set(cx - 3, y, z, Material.OAK_FENCE);
            k.set(cx + 3, y, z, Material.OAK_FENCE);
        }
        // plaza + well + stalls
        k.fill(cx - 9, y - 1, cz - 9, cx + 9, y - 1, cz + 9, Material.STONE_BRICKS);
        k.reserve(cx - 10, cz - 10, 21, 21);
        k.well(cx, cz, Material.COBBLESTONE, Material.SPRUCE_SLAB);
        k.stall(cx - 8, cz - 8, Material.RED_WOOL, Material.WHITE_WOOL, Material.OAK_FENCE, Material.OAK_PLANKS, Material.MELON);
        k.stall(cx + 4, cz - 8, Material.BLUE_WOOL, Material.WHITE_WOOL, Material.OAK_FENCE, Material.SPRUCE_PLANKS, Material.HAY_BLOCK);
        k.stall(cx - 8, cz + 5, Material.GREEN_WOOL, Material.WHITE_WOOL, Material.OAK_FENCE, Material.OAK_PLANKS, Material.BARREL);
        k.stall(cx + 4, cz + 5, Material.YELLOW_WOOL, Material.WHITE_WOOL, Material.OAK_FENCE, Material.SPRUCE_PLANKS, Material.PUMPKIN);
        // castle
        castle(k, ox + 105, oz + 8, 44);
        // church
        Style stone = new Style(Material.STONE_BRICKS, Material.COBBLESTONE, Material.STONE_BRICKS, Material.STONE_BRICK_STAIRS,
                Material.STONE_BRICK_SLAB, Material.GLASS_PANE, false);
        k.house(ox + 14, oz + 14, 9, 19, 1, stone, 0);
        k.house(ox + 16, oz + 7, 5, 5, 3, stone, 0);
        k.fill(ox + 18, y + 12, oz + 9, ox + 18, y + 16, oz + 9, Material.COBBLESTONE_WALL);
        // windmill
        windmill(k, ox + 30, oz + 100);
        Style tudor = new Style(Material.WHITE_TERRACOTTA, Material.DARK_OAK_LOG, Material.OAK_PLANKS, Material.SPRUCE_STAIRS,
                Material.SPRUCE_SLAB, Material.GLASS_PANE, false);
        Style plain = new Style(Material.OAK_PLANKS, Material.STRIPPED_OAK_LOG, Material.SPRUCE_PLANKS, Material.COBBLESTONE_STAIRS,
                Material.COBBLESTONE_SLAB, Material.GLASS_PANE, false);
        Style brick = new Style(Material.BRICKS, Material.STONE_BRICKS, Material.SPRUCE_PLANKS, Material.BRICK_STAIRS,
                Material.BRICK_SLAB, Material.GLASS_PANE, false);
        int h0 = k.used.size();
        k.scatterHouses(34, new Style[] {tudor, plain, brick}, 7, 11, 7, 12, 2, cx, cz);
        k.holes(h0, 1);
        k.scatterTrees(55, 0);
        k.scatterFlowers(250, new Material[] {Material.DANDELION, Material.POPPY, Material.CORNFLOWER, Material.SHORT_GRASS}, Material.GRASS_BLOCK);
        k.lampsAlong(cx - 3, oz + 4, cx - 3, oz + SIZE - 5, 12, Material.COBBLESTONE_WALL);
        k.scatterProps(70, new Material[] {Material.HAY_BLOCK, Material.BARREL, Material.OAK_LOG, Material.COBBLESTONE, Material.PUMPKIN});
        props(k, Material.OAK_PLANKS, Material.SPRUCE_PLANKS, Material.COBBLESTONE, Material.STONE_BRICKS, Material.HAY_BLOCK,
                Material.BARREL, Material.OAK_LOG, Material.MOSSY_COBBLESTONE, Material.BOOKSHELF, Material.CRAFTING_TABLE);
        return k;
    }

    private static void castle(MapKit k, int x, int z, int s) {
        int y = k.oy;
        k.reserve(x - 2, z - 2, s + 4, s + 4);
        k.fill(x, y - 1, z, x + s - 1, y - 1, z + s - 1, Material.STONE_BRICKS);
        for (int i = 0; i < s; i++) {
            for (int h = 0; h < 7; h++) {
                Material m = (h == 3 && i % 6 == 3) ? Material.AIR : Material.STONE_BRICKS;
                k.set(x + i, y + h, z, m);
                k.set(x + i, y + h, z + s - 1, m);
                k.set(x, y + h, z + i, m);
                k.set(x + s - 1, y + h, z + i, m);
            }
            if (i % 2 == 0) {
                k.set(x + i, y + 7, z, Material.STONE_BRICKS);
                k.set(x + i, y + 7, z + s - 1, Material.STONE_BRICKS);
                k.set(x, y + 7, z + i, Material.STONE_BRICKS);
                k.set(x + s - 1, y + 7, z + i, Material.STONE_BRICKS);
            }
        }
        k.fill(x + s / 2 - 2, y, z + s - 1, x + s / 2 + 2, y + 4, z + s - 1, Material.AIR);
        k.fill(x + s / 2 - 2, y + 5, z + s - 1, x + s / 2 + 2, y + 5, z + s - 1, Material.STONE_BRICKS);
        for (int[] c : new int[][] {{x, z}, {x + s - 1, z}, {x, z + s - 1}, {x + s - 1, z + s - 1}}) {
            k.cylinder(c[0], c[1], 4, y, y + 13, Material.STONE_BRICKS, true);
            k.cylinder(c[0], c[1], 4, y + 9, y + 9, Material.OAK_PLANKS, false);
            k.cylinder(c[0], c[1], 4, y + 14, y + 14, Material.STONE_BRICK_SLAB, false);
            k.fill(c[0], y, c[1] - 4, c[0], y + 1, c[1] - 4, Material.AIR);
            for (int yy = y; yy < y + 9; yy++) {
                k.set(c[0], yy, c[1], "minecraft:ladder[facing=" + (c[1] < z + 2 ? "south" : "north") + "]");
            }
            k.set(c[0], y + 9, c[1], Material.AIR);
            k.fill(c[0] - 1, y + 10, c[1] - 1, c[0] + 1, y + 12, c[1] + 1, Material.AIR);
        }
        Style keep = new Style(Material.STONE_BRICKS, Material.DEEPSLATE_BRICKS, Material.POLISHED_ANDESITE,
                Material.DEEPSLATE_BRICK_STAIRS, Material.DEEPSLATE_BRICK_SLAB, Material.GLASS_PANE, false);
        k.house(x + 12, z + 10, 20, 16, 3, keep, 0);
        k.set(x + s / 2, y + 5, z + s - 1, Material.AIR);
    }

    private static void windmill(MapKit k, int x, int z) {
        int y = k.oy;
        k.reserve(x - 8, z - 8, 17, 17);
        for (int i = 0; i < 12; i++) {
            int rad = 4 - i / 4;
            k.cylinder(x, z, rad, y + i, y + i, i % 4 == 3 ? Material.STONE_BRICKS : Material.WHITE_CONCRETE, true);
        }
        k.cylinder(x, z, 4, y - 1, y - 1, Material.COBBLESTONE, false);
        k.fill(x, y, z + 4, x, y + 1, z + 4, Material.AIR);
        k.cylinder(x, z, 3, y + 12, y + 12, Material.SPRUCE_PLANKS, false);
        for (int i = 0; i < 4; i++) {
            k.cylinder(x, z, 2 - i / 2, y + 13 + i, y + 13 + i, Material.SPRUCE_PLANKS, false);
        }
        for (int yy = y; yy < y + 10; yy++) {
            k.set(x + 2, yy, z, "minecraft:ladder[facing=west]");
        }
        // blades facing south
        for (int i = 3; i <= 9; i++) {
            k.set(x, y + 8 + i, z + 5, Material.OAK_FENCE);
            k.set(x, y + 8 - i + 2, z + 5, Material.OAK_FENCE);
            k.set(x + i, y + 10, z + 5, Material.OAK_FENCE);
            k.set(x - i, y + 10, z + 5, Material.OAK_FENCE);
        }
        k.set(x, y + 10, z + 5, Material.SPRUCE_LOG);
    }

    // ------------------------------------------------------------------ desert
    static MapKit desert(World w, int ox, int oz, boolean dry) {
        MapKit k = new MapKit(w, ox, oz, SIZE, 22);
        k.dry = dry;
        int y = k.oy;
        k.terrain(Material.SANDSTONE, Material.SAND);
        int cx = ox + SIZE / 2, cz = oz + SIZE / 2;
        // bazaar street
        k.road(ox + 6, cz - 3, ox + SIZE - 7, cz + 3, Material.SMOOTH_SANDSTONE);
        for (int x = ox + 10; x < ox + SIZE - 22; x += 14) {
            k.stall(x, cz - 10, Material.ORANGE_WOOL, Material.WHITE_WOOL, Material.JUNGLE_FENCE, Material.JUNGLE_PLANKS, Material.HAY_BLOCK);
            k.stall(x + 6, cz + 6, Material.RED_WOOL, Material.YELLOW_WOOL, Material.JUNGLE_FENCE, Material.JUNGLE_PLANKS, Material.TERRACOTTA);
        }
        // pyramid
        pyramid(k, ox + 15, oz + 12, 41);
        // oasis
        k.pond(ox + 120, oz + 30, 12, 9, Material.GRASS_BLOCK, Material.WATER);
        for (int i = 0; i < 9; i++) {
            double a = i * Math.PI * 2 / 9;
            k.palm(ox + 120 + (int) Math.round(Math.cos(a) * 15), oz + 30 + (int) Math.round(Math.sin(a) * 12), 6 + i % 3);
        }
        k.reserve(ox + 100, oz + 10, 40, 40);
        k.well(cx, cz + 22, Material.SANDSTONE, Material.SANDSTONE_SLAB);
        Style sand = new Style(Material.SANDSTONE, Material.CUT_SANDSTONE, Material.SMOOTH_SANDSTONE, Material.SANDSTONE_STAIRS,
                Material.SMOOTH_SANDSTONE, Material.GLASS_PANE, true);
        Style clay = new Style(Material.TERRACOTTA, Material.ORANGE_TERRACOTTA, Material.SMOOTH_SANDSTONE, Material.SANDSTONE_STAIRS,
                Material.CUT_SANDSTONE, Material.GLASS_PANE, true);
        Style red = new Style(Material.SMOOTH_RED_SANDSTONE, Material.RED_SANDSTONE, Material.SMOOTH_SANDSTONE, Material.RED_SANDSTONE_STAIRS,
                Material.CUT_RED_SANDSTONE, Material.GLASS_PANE, true);
        int before = k.used.size();
        k.scatterHouses(36, new Style[] {sand, clay, red}, 7, 11, 7, 11, 2, cx, cz);
        k.holes(before, 1);
        // domes on a few houses
        for (int i = before; i < Math.min(k.used.size(), before + 8); i++) {
            int[] u = k.used.get(i);
            int dx = u[0] + 1 + (u[2] - 2) / 2, dz = u[1] + 1 + (u[3] - 2) / 2;
            int top = firstAir(k, dx, dz);
            k.dome(dx, top, dz, 3, Material.WHITE_CONCRETE);
            k.set(dx, top + 4, dz, Material.GOLD_BLOCK);
        }
        k.scatterTrees(40, 3);
        k.scatterTrees(8, 2);
        k.scatterProps(70, new Material[] {Material.SANDSTONE, Material.TERRACOTTA, Material.HAY_BLOCK, Material.CUT_SANDSTONE, Material.BARREL});
        props(k, Material.SANDSTONE, Material.CUT_SANDSTONE, Material.SMOOTH_SANDSTONE, Material.TERRACOTTA, Material.ORANGE_TERRACOTTA,
                Material.RED_SANDSTONE, Material.HAY_BLOCK, Material.BARREL, Material.CHISELED_SANDSTONE, Material.JUNGLE_PLANKS);
        return k;
    }

    private static int firstAir(MapKit k, int x, int z) {
        int y = k.oy + 2;
        while (k.at(x, y, z) != Material.AIR && y < k.oy + 20) {
            y++;
        }
        return y;
    }

    private static void pyramid(MapKit k, int x, int z, int s) {
        int y = k.oy;
        k.reserve(x - 2, z - 2, s + 4, s + 4);
        for (int i = 0; i < s / 2 + 1; i++) {
            Material m = i % 5 == 4 ? Material.CHISELED_SANDSTONE : Material.SANDSTONE;
            k.fill(x + i, y + i, z + i, x + s - 1 - i, y + i, z + s - 1 - i, m);
        }
        for (int i = 0; i < s / 2 - 3; i++) {
            int in = i + 3;
            k.fill(x + in, y + i, z + in, x + s - 1 - in, y + i, z + s - 1 - in, Material.AIR);
        }
        k.fill(x + s / 2, y, z + s - 1, x + s / 2, y + 1, z + s - 4, Material.AIR);
        k.fill(x + s / 2 - 1, y, z + s - 4, x + s / 2 + 1, y + 2, z + s - 4, Material.AIR);
        k.fill(x + 5, y - 1, z + 5, x + s - 6, y - 1, z + s - 6, Material.CUT_SANDSTONE);
        k.set(x + s / 2, y, z + s / 2, Material.CHEST);
        k.fill(x + s / 2 - 2, y, z + s / 2 - 2, x + s / 2 - 2, y + 2, z + s / 2 - 2, Material.CUT_SANDSTONE);
        k.fill(x + s / 2 + 2, y, z + s / 2 + 2, x + s / 2 + 2, y + 2, z + s / 2 + 2, Material.CUT_SANDSTONE);
        k.set(x + s / 2, y + 6, z + s / 2, "minecraft:lantern[hanging=true]");
        k.set(x + s / 2, y + s / 2 + 1, z + s / 2, Material.GOLD_BLOCK);
    }

    // ------------------------------------------------------------------ frozen
    static MapKit frozen(World w, int ox, int oz, boolean dry) {
        MapKit k = new MapKit(w, ox, oz, SIZE, 33);
        k.dry = dry;
        int y = k.oy;
        k.terrain(Material.STONE, Material.SNOW_BLOCK);
        int cx = ox + SIZE / 2, cz = oz + SIZE / 2;
        // frozen lake
        for (int x = ox + 90; x < ox + 150; x++) {
            for (int z = oz + 90; z < oz + 150; z++) {
                double d = Math.pow((x - (ox + 120)) / 30.0, 2) + Math.pow((z - (oz + 120)) / 30.0, 2);
                if (d <= 1.0) {
                    k.fill(x, y - 4, z, x, y - 2, z, Material.WATER);
                    k.set(x, y - 1, z, Material.PACKED_ICE);
                } else if (d <= 1.15) {
                    k.set(x, y - 1, z, Material.STONE);
                }
            }
        }
        k.reserve(ox + 88, oz + 88, 64, 64);
        // ice spikes and rocks on the lake
        for (int i = 0; i < 6; i++) {
            int sx = ox + 105 + k.r.nextInt(30), sz = oz + 105 + k.r.nextInt(30);
            int h = 5 + k.r.nextInt(6);
            for (int j = 0; j < h; j++) {
                k.fill(sx - (j < 2 ? 1 : 0), y + j, sz, sx + (j < 2 ? 1 : 0), y + j, sz, Material.PACKED_ICE);
            }
        }
        k.lighthouse(ox + 25, oz + 125);
        k.road(cx - 2, oz + 3, cx + 2, oz + 85, Material.COBBLESTONE);
        k.road(ox + 3, cz - 2, ox + 85, cz + 2, Material.COBBLESTONE);
        k.well(cx, cz - 20, Material.STONE_BRICKS, Material.SPRUCE_SLAB);
        k.stall(cx + 6, cz - 12, Material.LIGHT_BLUE_WOOL, Material.WHITE_WOOL, Material.SPRUCE_FENCE, Material.SPRUCE_PLANKS, Material.BARREL);
        k.stall(cx - 12, cz + 6, Material.BLUE_WOOL, Material.WHITE_WOOL, Material.SPRUCE_FENCE, Material.SPRUCE_PLANKS, Material.HAY_BLOCK);
        // igloos
        int placed = 0;
        for (int tries = 0; tries < 4000 && placed < 9; tries++) {
            int ix = ox + 10 + k.r.nextInt(SIZE - 20), iz = oz + 10 + k.r.nextInt(SIZE - 20);
            if (!k.free(ix - 6, iz - 6, 13, 13, 2)) {
                continue;
            }
            k.igloo(ix, iz);
            placed++;
        }
        Style cabin = new Style(Material.SPRUCE_PLANKS, Material.SPRUCE_LOG, Material.DARK_OAK_PLANKS, Material.SPRUCE_STAIRS,
                Material.SPRUCE_SLAB, Material.GLASS_PANE, false);
        Style stone = new Style(Material.STONE_BRICKS, Material.DEEPSLATE_BRICKS, Material.COBBLESTONE, Material.STONE_BRICK_STAIRS,
                Material.STONE_BRICK_SLAB, Material.GLASS_PANE, false);
        int h0 = k.used.size();
        k.scatterHouses(24, new Style[] {cabin, stone}, 7, 10, 7, 11, 2, cx, cz);
        k.holes(h0, 1);
        k.scatterTrees(80, 1);
        k.scatterProps(70, new Material[] {Material.SNOW_BLOCK, Material.PACKED_ICE, Material.SPRUCE_LOG, Material.BARREL, Material.BLUE_ICE});
        props(k, Material.SPRUCE_PLANKS, Material.PACKED_ICE, Material.SNOW_BLOCK, Material.STONE_BRICKS, Material.SPRUCE_LOG,
                Material.BLUE_ICE, Material.BARREL, Material.COBBLESTONE, Material.CRAFTING_TABLE, Material.DEEPSLATE_BRICKS);
        return k;
    }

    // -------------------------------------------------------------- industrial
    static MapKit industrial(World w, int ox, int oz, boolean dry) {
        MapKit k = new MapKit(w, ox, oz, SIZE, 44);
        k.dry = dry;
        int y = k.oy;
        k.terrain(Material.STONE, Material.GRAY_CONCRETE);
        // yellow lane markings
        for (int x = ox + 4; x < ox + SIZE - 4; x += 2) {
            k.set(x, y - 1, oz + 80, Material.YELLOW_CONCRETE);
            k.set(x, y - 1, oz + 50, Material.YELLOW_CONCRETE);
        }
        k.reserve(ox, oz + 47, SIZE, 8);
        k.reserve(ox, oz + 77, SIZE, 8);
        // central warehouse
        k.warehouse(ox + 50, oz + 90, 60, 40);
        // silos
        for (int i = 0; i < 4; i++) {
            int sx = ox + 12 + i * 13, sz = oz + 12;
            k.cylinder(sx, sz, 5, y, y + 22, i % 2 == 0 ? Material.WHITE_CONCRETE : Material.LIGHT_GRAY_CONCRETE, true);
            k.cylinder(sx, sz, 5, y + 23, y + 23, Material.IRON_BLOCK, false);
            k.dome(sx, y + 24, sz, 4, Material.IRON_BLOCK);
            k.fill(sx, y, sz + 5, sx, y + 2, sz + 5, Material.AIR);
            for (int yy = y; yy < y + 23; yy++) {
                k.set(sx, yy, sz + 4, "minecraft:ladder[facing=north]");
            }
            k.set(sx, y + 23, sz + 4, Material.AIR);
            k.reserve(sx - 7, sz - 7, 15, 15);
        }
        // shipping containers, two levels
        Material[] cols = {Material.RED_CONCRETE, Material.BLUE_CONCRETE, Material.GREEN_CONCRETE, Material.ORANGE_CONCRETE,
            Material.YELLOW_CONCRETE, Material.CYAN_CONCRETE, Material.WHITE_CONCRETE, Material.BROWN_CONCRETE};
        for (int tries = 0, n = 0; tries < 6000 && n < 48; tries++) {
            boolean alongX = k.r.nextBoolean();
            int cw = alongX ? 12 : 4, cd = alongX ? 4 : 12;
            int x = ox + 6 + k.r.nextInt(SIZE - 12 - cw), z = oz + 30 + k.r.nextInt(SIZE - 36 - cd);
            if (!k.free(x, z, cw, cd, 2)) {
                continue;
            }
            k.container(x, z, cw, cd, cols[k.r.nextInt(cols.length)], alongX, k.r.nextInt(3) == 0);
            n++;
        }
        // gantry cranes
        for (int i = 0; i < 2; i++) {
            int gx = ox + 20 + i * 70, gz = oz + 56;
            for (int zz : new int[] {gz, gz + 14}) {
                k.fill(gx, y, zz, gx, y + 16, zz, Material.IRON_BARS);
                k.fill(gx + 20, y, zz, gx + 20, y + 16, zz, Material.IRON_BARS);
            }
            k.fill(gx, y + 17, gz, gx + 20, y + 17, gz, Material.ORANGE_CONCRETE);
            k.fill(gx, y + 17, gz + 14, gx + 20, y + 17, gz + 14, Material.ORANGE_CONCRETE);
            k.fill(gx + 8, y + 17, gz + 1, gx + 8, y + 17, gz + 13, Material.IRON_BLOCK);
            k.fill(gx + 8, y + 10, gz + 7, gx + 8, y + 16, gz + 7, Material.IRON_CHAIN);
            k.fill(gx + 7, y + 8, gz + 6, gx + 9, y + 9, gz + 8, Material.ORANGE_CONCRETE);
            k.reserve(gx - 1, gz - 1, 23, 17);
        }
        k.scatterProps(80, new Material[] {Material.BARREL, Material.IRON_BLOCK, Material.ORANGE_CONCRETE, Material.GRAY_CONCRETE,
            Material.OAK_PLANKS, Material.YELLOW_CONCRETE});
        props(k, Material.IRON_BLOCK, Material.ORANGE_CONCRETE, Material.GRAY_CONCRETE, Material.BARREL, Material.OAK_PLANKS,
                Material.YELLOW_CONCRETE, Material.WHITE_CONCRETE, Material.BLUE_CONCRETE, Material.RED_CONCRETE, Material.SMOOTH_STONE);
        return k;
    }

    // ------------------------------------------------------------------ suburb
    static MapKit suburb(World w, int ox, int oz, boolean dry) {
        MapKit k = new MapKit(w, ox, oz, SIZE, 55);
        k.dry = dry;
        int y = k.oy;
        k.terrain(Material.DIRT, Material.GRASS_BLOCK);
        int[] rowsZ = {oz + 36, oz + 80, oz + 124};
        for (int rz : rowsZ) {
            k.road(ox + 3, rz, ox + SIZE - 4, rz + 6, Material.BLACK_CONCRETE);
            for (int x = ox + 5; x < ox + SIZE - 5; x += 4) {
                k.set(x, y - 1, rz + 3, Material.WHITE_CONCRETE);
            }
            k.fill(ox + 3, y - 1, rz - 1, ox + SIZE - 4, y - 1, rz - 1, Material.STONE);
            k.fill(ox + 3, y - 1, rz + 7, ox + SIZE - 4, y - 1, rz + 7, Material.STONE);
        }
        for (int cx = ox + 40; cx < ox + SIZE; cx += 50) {
            k.road(cx, oz + 3, cx + 4, oz + SIZE - 4, Material.BLACK_CONCRETE);
        }
        // park with pond and playground
        int px = ox + 100, pz = oz + 90;
        k.fill(px, y - 1, pz, px + 45, y - 1, pz + 30, Material.MOSS_BLOCK);
        k.reserve(px - 1, pz - 1, 48, 33);
        k.pond(px + 14, pz + 12, 8, 6, Material.SAND, Material.WATER);
        k.playground(px + 30, pz + 6);
        k.pool(ox + 12, oz + 94, 18, 10);
        // parked cars
        Material[] cars = {Material.RED_CONCRETE, Material.BLUE_CONCRETE, Material.WHITE_CONCRETE, Material.YELLOW_CONCRETE, Material.LIME_CONCRETE};
        for (int i = 0; i < 24; i++) {
            int rz = rowsZ[i % 3];
            int x = ox + 8 + k.r.nextInt(SIZE - 24);
            k.car(x, rz + (k.r.nextBoolean() ? 1 : 4), cars[k.r.nextInt(cars.length)]);
        }
        Style white = new Style(Material.WHITE_CONCRETE, Material.OAK_LOG, Material.OAK_PLANKS, Material.BRICK_STAIRS,
                Material.BRICK_SLAB, Material.GLASS_PANE, false);
        Style blue = new Style(Material.LIGHT_BLUE_TERRACOTTA, Material.WHITE_CONCRETE, Material.SPRUCE_PLANKS, Material.DARK_OAK_STAIRS,
                Material.DARK_OAK_SLAB, Material.GLASS_PANE, false);
        Style tan = new Style(Material.SMOOTH_SANDSTONE, Material.STRIPPED_BIRCH_LOG, Material.BIRCH_PLANKS, Material.STONE_BRICK_STAIRS,
                Material.STONE_BRICK_SLAB, Material.GLASS_PANE, false);
        Style red = new Style(Material.BRICKS, Material.STONE_BRICKS, Material.OAK_PLANKS, Material.COBBLESTONE_STAIRS,
                Material.COBBLESTONE_SLAB, Material.GLASS_PANE, false);
        // houses lined along each street, facing it
        for (int ri = 0; ri < rowsZ.length; ri++) {
            int rz = rowsZ[ri];
            for (int side = 0; side < 2; side++) {
                for (int x = ox + 8; x < ox + SIZE - 22; x += 15 + k.r.nextInt(4)) {
                    int bw = 9 + k.r.nextInt(3), bd = 9 + k.r.nextInt(2);
                    int z = side == 0 ? rz - 3 - bd - 6 : rz + 7 + 6;
                    if (!k.free(x, z, bw, bd, 1)) {
                        continue;
                    }
                    Style s = new Style[] {white, blue, tan, red}[k.r.nextInt(4)];
                    k.house(x, z, bw, bd, 1 + k.r.nextInt(2), s, side == 0 ? 0 : 1);
                    k.fence(x - 2, z - 2, bw + 4, bd + 4, side == 0 ? 0 : 1);
                }
            }
        }
        k.scatterTrees(60, 0);
        k.scatterFlowers(300, new Material[] {Material.DANDELION, Material.POPPY, Material.AZURE_BLUET, Material.SHORT_GRASS}, Material.GRASS_BLOCK);
        k.scatterProps(60, new Material[] {Material.OAK_LOG, Material.HAY_BLOCK, Material.BARREL});
        props(k, Material.WHITE_CONCRETE, Material.BRICKS, Material.OAK_PLANKS, Material.LIGHT_BLUE_TERRACOTTA, Material.BIRCH_PLANKS,
                Material.BLACK_CONCRETE, Material.MOSS_BLOCK, Material.OAK_LOG, Material.STONE_BRICKS, Material.BARREL);
        return k;
    }
}
