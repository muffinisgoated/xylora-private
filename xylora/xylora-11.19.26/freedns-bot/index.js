import 'dotenv/config';
import {
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  REST,
  Routes,
  SlashCommandBuilder,
} from 'discord.js';
import { ApiError, createClient } from './lib/lllogan.js';
import { ensureTlds } from './lib/domains.js';
import { resolveFilter } from './lib/filters.js';
import { runCheck } from './lib/checker.js';
import { buildReport } from './lib/report.js';
import { generateSubdomains, getSeeds } from './lib/generate.js';
import { getPublicRegistryDomains } from './lib/freedns.js';

const splitList = (value) =>
  String(value ?? '')
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const CONFIG = {
  token: process.env.DISCORD_TOKEN?.trim() ?? '',
  guildId: process.env.GUILD_ID?.trim() ?? '',
  apiKey: process.env.LLLOGAN_API_KEY?.trim() ?? '',
  baseUrl: process.env.LLLOGAN_BASE_URL?.trim() || 'https://lllogan.com/api/public/v1',
  domainFile: process.env.DOMAIN_FILE?.trim() || 'domains.txt',
  sourceFile: process.env.SOURCE_FILE?.trim() || 'sources.txt',
  sources: process.env.SOURCES?.trim() ?? '',
  maxDomains: Math.max(1, toInt(process.env.MAX_DOMAINS, 2000)),
  chunkSize: Math.min(50, Math.max(1, toInt(process.env.CHUNK_SIZE, 50))),
  requestDelayMs: Math.max(0, toInt(process.env.REQUEST_DELAY_MS, 300)),
  forwardDiscordId: (process.env.FORWARD_DISCORD_ID ?? 'true').toLowerCase() !== 'false',
  cooldownSeconds: Math.max(0, toInt(process.env.COOLDOWN_SECONDS, 15)),
  defaultSource: process.env.DEFAULT_SOURCE?.trim() || 'all',
  autoCount: Math.max(1, toInt(process.env.AUTO_COUNT, 150)),
  autoSeeds: process.env.AUTO_SEEDS?.trim() ?? '',
  freednsCacheHours: Math.max(1, toInt(process.env.FREEDNS_CACHE_HOURS, 24)),
  freednsMaxPages: Math.max(0, toInt(process.env.FREEDNS_MAX_PAGES, 0)),
  freednsPageDelayMs: Math.max(250, toInt(process.env.FREEDNS_PAGE_DELAY_MS, 800)),
  freednsTargetParents: Math.max(1, toInt(process.env.FREEDNS_TARGET_PARENTS, 20)),
  lightspeedLimit: Math.max(1, toInt(process.env.LIGHTSPEED_CHECK_LIMIT, 10000)),
  allowedRoleIds: splitList(process.env.ALLOWED_ROLE_IDS),
  allowedUserIds: splitList(process.env.ALLOWED_USER_IDS),
  ephemeral: (process.env.EPHEMERAL ?? 'false').toLowerCase() === 'true',
  resultsDir: process.env.RESULTS_DIR?.trim() || 'results',
};

if (!CONFIG.token) {
  console.error('Missing DISCORD_TOKEN. Add it to .env and restart.');
  process.exit(1);
}
if (!CONFIG.apiKey) {
  console.error('Missing LLLOGAN_API_KEY. Add it to .env and restart.');
  process.exit(1);
}

const api = createClient({
  apiKey: CONFIG.apiKey,
  baseUrl: CONFIG.baseUrl,
  forwardDiscordId: CONFIG.forwardDiscordId,
});

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const cooldowns = new Map();

const commands = [
  new SlashCommandBuilder()
    .setName('scrape')
    .setDescription('Scrape URLs/domains and return the ones unblocked by a filter')
    .addStringOption((option) =>
      option
        .setName('filter')
        .setDescription('Blocker/filter to check (e.g. lightspeed)')
        .setRequired(true)
        .setAutocomplete(true),
    ),
  new SlashCommandBuilder()
    .setName('filters')
    .setDescription('List every blocker/filter available'),
].map((command) => command.toJSON());

function isAllowed(interaction) {
  const hasUsers = CONFIG.allowedUserIds.length > 0;
  const hasRoles = CONFIG.allowedRoleIds.length > 0;
  if (!hasUsers && !hasRoles) return true;
  if (hasUsers && CONFIG.allowedUserIds.includes(interaction.user.id)) return true;
  if (!hasRoles) return false;

  const roles = interaction.member?.roles;
  const roleIds = roles?.cache ? [...roles.cache.keys()] : Array.isArray(roles) ? roles : [];
  return roleIds.some((id) => CONFIG.allowedRoleIds.includes(id));
}

function cooldownRemaining(userId) {
  const expiresAt = cooldowns.get(userId) ?? 0;
  const remaining = expiresAt - Date.now();
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}

async function handleAutocomplete(interaction) {
  const focused = interaction.options.getFocused(true);
  if (focused.name !== 'filter') {
    await interaction.respond([]);
    return;
  }

  try {
    const filters = await api.getFilters();
    const query = String(focused.value ?? '').toLowerCase();
    const matches = filters
      .filter(
        (entry) =>
          !query ||
          entry.id.toLowerCase().includes(query) ||
          entry.name.toLowerCase().includes(query),
      )
      .slice(0, 25)
      .map((entry) => ({
        name: `${entry.name} (${entry.id})`.slice(0, 100),
        value: entry.id.slice(0, 100),
      }));
    await interaction.respond(matches);
  } catch (err) {
    console.error('autocomplete failed:', err.message);
    await interaction.respond([]).catch(() => {});
  }
}

async function listFilters(interaction) {
  const filters = await api.getFilters(true);
  const lines = filters.map((entry) => `\`${entry.id}\` — ${entry.name} (${entry.kind ?? 'n/a'})`);

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('Available blockers')
    .setDescription(lines.join('\n').slice(0, 4000))
    .setFooter({ text: `${filters.length} filters` });

  await interaction.editReply({ embeds: [embed] });
}

async function scrape(interaction) {
  const startedAt = Date.now();
  const blockerInput = interaction.options.getString('filter', true);
  const filters = await api.getFilters();
  const { filter, matches } = resolveFilter(filters, blockerInput);

  if (!filter) {
    const suggestion = matches
      .slice(0, 10)
      .map((entry) => `\`${entry.id}\` (${entry.name})`)
      .join(', ');
    await interaction.editReply({
      content: suggestion
        ? `Unknown blocker \`${blockerInput}\`. Did you mean: ${suggestion}?`
        : `Unknown blocker \`${blockerInput}\`. Use \`/filters\` to see all options.`,
    });
    return;
  }

  const isLightspeed = filter.id === 'lightspeed';

  await interaction.editReply({
    content: isLightspeed
      ? 'Scraping public + private domains from FreeDNS (all registry pages)...'
      : 'Scraping public domains from FreeDNS (all registry pages)...',
  });

  let lastStatusEdit = 0;
  const seeds = CONFIG.autoSeeds
    ? getSeeds(CONFIG.autoSeeds)
    : await getPublicRegistryDomains({
        cacheHours: CONFIG.freednsCacheHours,
        maxPages: CONFIG.freednsMaxPages,
        pageDelayMs: CONFIG.freednsPageDelayMs,
        includePrivate: isLightspeed,
        log: (message) => console.log(`[freedns] ${message}`),
        onProgress: async ({ page, totalPages, totalPublic, totalPrivate, complete }) => {
          if (!complete && Date.now() - lastStatusEdit < 2500) return;
          lastStatusEdit = Date.now();
          const progress = totalPages ? `page ${page}/${totalPages}` : `page ${page}`;
          const counts = isLightspeed
            ? `${(totalPublic + totalPrivate).toLocaleString()} domains (${totalPublic.toLocaleString()} public, ${totalPrivate.toLocaleString()} private)`
            : `${totalPublic.toLocaleString()} public domains`;
          await interaction
            .editReply({
              content: `Scraping FreeDNS registry... ${progress} (${counts})`,
            })
            .catch(() => {});
        },
      });

  const seedLimit = isLightspeed
    ? Math.max(CONFIG.maxDomains, CONFIG.lightspeedLimit)
    : CONFIG.maxDomains;
  const seedsToCheck = seeds.slice(0, seedLimit);
  const seedNote =
    seeds.length > seedsToCheck.length
      ? ` (first ${seedsToCheck.length.toLocaleString()} of ${seeds.length.toLocaleString()})`
      : '';
  const seedDelayMs =
    seedsToCheck.length > 5000
      ? Math.max(CONFIG.requestDelayMs, 900)
      : CONFIG.requestDelayMs;

  await interaction.editReply({
    content: `Checking **${seedsToCheck.length.toLocaleString()}** FreeDNS domains${seedNote} against **${filter.name}**...`,
  });

  const seedResult = await runCheck({
    api,
    filterId: filter.id,
    domains: seedsToCheck,
    chunkSize: CONFIG.chunkSize,
    delayMs: seedDelayMs,
    discordId: interaction.user.id,
    stopWhen: ({ unblocked }) => unblocked >= CONFIG.freednsTargetParents,
    onRetry: async (waitMs) => {
      await interaction
        .editReply({ content: `Rate limited. Waiting ${Math.ceil(waitMs / 1000)}s...` })
        .catch(() => {});
    },
    onProgress: async ({ done, total, unblocked }) => {
      await interaction
        .editReply({
          content: `Checking FreeDNS domains... ${done.toLocaleString()}/${total.toLocaleString()} (${unblocked} allowed)`,
        })
        .catch(() => {});
    },
  });

  if (!seedResult.unblocked.length) {
    await interaction.editReply({
      content: `No FreeDNS domains are unblocked on **${filter.name}** after checking ${seedResult.checkedCount.toLocaleString()} domains. Try a different filter.`,
    });
    return;
  }

  const domains = generateSubdomains(seedResult.unblocked, CONFIG.autoCount);
  const sourceLabel = `FreeDNS (${seedResult.unblocked.length} allowed parents)`;
  console.log(
    `[freedns] FreeDNS parents: ${seedResult.unblocked.length}/${seedResult.checkedCount} allowed`,
  );

  await interaction.editReply({
    content: `Scraped **${domains.length}** random URLs. Checking against **${filter.name}**...`,
  });

  const { unblocked, blocked, other, rejected } = await runCheck({
    api,
    filterId: filter.id,
    domains,
    chunkSize: CONFIG.chunkSize,
    delayMs: CONFIG.requestDelayMs,
    discordId: interaction.user.id,
    onRetry: async (waitMs) => {
      await interaction
        .editReply({ content: `Rate limited. Waiting ${Math.ceil(waitMs / 1000)}s...` })
        .catch(() => {});
    },
    onProgress: async ({ done, total }) => {
      await interaction
        .editReply({ content: `Checking **${filter.name}**... ${done}/${total}` })
        .catch(() => {});
    },
  });

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  const { embed, files } = await buildReport({
    filter,
    checkedCount: domains.length,
    unblocked,
    blocked,
    other,
    rejected,
    totalFound: domains.length,
    source: sourceLabel,
    elapsedSeconds: elapsed,
    resultsDir: CONFIG.resultsDir,
  });

  await interaction.editReply({ content: '', embeds: [embed], files });
  console.log(
    `[freedns] ${interaction.user.tag} checked ${domains.length} domains on ${filter.id}: ${unblocked.length} unblocked`,
  );
}

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isAutocomplete()) {
    await handleAutocomplete(interaction);
    return;
  }

  if (!interaction.isChatInputCommand()) return;
  const commandName = interaction.commandName;
  if (commandName !== 'scrape' && commandName !== 'filters') return;

  const flags = CONFIG.ephemeral ? MessageFlags.Ephemeral : undefined;

  if (!isAllowed(interaction)) {
    await interaction.reply({
      content: 'You are not allowed to use this command.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (commandName === 'scrape') {
    const remaining = cooldownRemaining(interaction.user.id);
    if (remaining > 0) {
      await interaction.reply({
        content: `Cooldown: try again in ${remaining}s.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  await interaction.deferReply(flags ? { flags } : {});

  try {
    if (commandName === 'scrape') {
      if (CONFIG.cooldownSeconds > 0) {
        cooldowns.set(interaction.user.id, Date.now() + CONFIG.cooldownSeconds * 1000);
      }
      await scrape(interaction);
    } else {
      await listFilters(interaction);
    }
  } catch (err) {
    console.error('[freedns] command failed:', err);
    let message = err.message ?? 'Unknown error';
    if (err instanceof ApiError) {
      if (err.status === 401) message = 'LLLogan rejected the API key (401).';
      else if (err.status === 403) message = 'LLLogan account is not approved yet (403).';
      else if (err.status === 429) message = 'LLLogan rate limit hit. Try again shortly.';
    }
    await interaction.editReply({ content: `Error: ${message}` }).catch(() => {});
  }
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`[freedns] logged in as ${readyClient.user.tag}`);

  const rest = new REST({ version: '10' }).setToken(CONFIG.token);

  try {
    if (CONFIG.guildId) {
      await rest.put(Routes.applicationGuildCommands(readyClient.user.id, CONFIG.guildId), {
        body: commands,
      });
      console.log(`[freedns] registered guild commands in ${CONFIG.guildId}`);
    }

    await rest.put(Routes.applicationCommands(readyClient.user.id), { body: commands });
    console.log('[freedns] registered global commands');
  } catch (err) {
    console.error('[freedns] command registration failed:', err);
  }
});

client.on(Events.Error, (err) => console.error('[freedns] client error:', err));
process.on('unhandledRejection', (err) => console.error('[freedns] unhandled rejection:', err));

await ensureTlds((message) => console.log(`[freedns] ${message}`));

client.login(CONFIG.token);
