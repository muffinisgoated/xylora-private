import fs from 'node:fs/promises';
import path from 'node:path';
import { AttachmentBuilder, EmbedBuilder } from 'discord.js';

export function formatSample(domains, maxLines = 20) {
  const lines = [];
  for (const domain of domains.slice(0, maxLines)) {
    if ([...lines, domain].join('\n').length > 1000) break;
    lines.push(domain);
  }
  if (domains.length > lines.length) lines.push(`...and ${domains.length - lines.length} more`);
  return lines.join('\n');
}

export function timestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

export async function buildReport({
  filter,
  checkedCount,
  unblocked,
  blocked,
  other,
  rejected,
  totalFound,
  source,
  elapsedSeconds,
  resultsDir = 'results',
}) {
  const embed = new EmbedBuilder()
    .setColor(unblocked.length ? 0x57f287 : 0xed4245)
    .setTitle(`Freedns • ${filter.name}`)
    .setDescription(
      unblocked.length
        ? `Found **${unblocked.length}** unblocked domain${unblocked.length === 1 ? '' : 's'}.`
        : 'No unblocked domains found.',
    )
    .addFields(
      { name: 'Checked', value: String(checkedCount), inline: true },
      { name: 'Unblocked', value: String(unblocked.length), inline: true },
      { name: 'Blocked', value: String(blocked.length), inline: true },
      { name: 'Other/unknown', value: String(other.length + rejected.length), inline: true },
      { name: 'Time', value: `${elapsedSeconds}s`, inline: true },
      {
        name: 'Source',
        value: `${source}${totalFound > checkedCount ? ` (capped from ${totalFound})` : ''}`,
        inline: true,
      },
    )
    .setFooter({ text: 'LLLogan API' })
    .setTimestamp();

  if (unblocked.length) {
    embed.addFields({
      name: 'Unblocked (sample)',
      value: `\`\`\`\n${formatSample(unblocked)}\n\`\`\``,
    });
  }

  const files = [];
  let fileName = null;
  let content = null;

  if (unblocked.length) {
    fileName = `${filter.id}-unblocked-${timestamp()}.txt`;
    content = `${unblocked.join('\n')}\n`;
    await fs.mkdir(path.resolve(resultsDir), { recursive: true });
    await fs.writeFile(path.resolve(resultsDir, fileName), content, 'utf8');
    files.push(new AttachmentBuilder(Buffer.from(content, 'utf8'), { name: fileName }));
  }

  return { embed, files, fileName, content };
}
