'use strict';
const { ChannelType, EmbedBuilder } = require('discord.js');
const { BRAND, SITE } = require('./config');

const count = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid count');
  return value.toLocaleString('en-US');
};

/** Fetch only public site data. A failed source must not turn into a plausible-looking zero. */
async function statsMessage(guild, {
  siteUrl = process.env.TREEHOST_PUBLIC_URL || SITE, fetchImpl = fetch, timeoutMs = 5000,
} = {}) {
  const json = async (route) => {
    const response = await fetchImpl(new URL(route, siteUrl), {
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error('Site data unavailable');
    return response.json();
  };
  const results = await Promise.allSettled([
    // guild.fetch() requests Discord's approximate count without the privileged members intent.
    guild.fetch().then((fresh) => count(fresh.approximateMemberCount)),
    guild.channels.fetch().then((channels) => count([...channels.values()].filter((channel) =>
      channel && channel.type === ChannelType.GuildText && /^ticket:\d+$/.test(channel.topic || '')).length)),
    json('/api/public/servers').then((data) => {
      if (!Array.isArray(data.servers) || data.servers.some((s) => !s || typeof s.online !== 'boolean')) {
        throw new Error('Invalid server listing');
      }
      return count(data.servers.filter((s) => s.online && !s.demo).length);
    }),
    json('/api/donations').then((data) => {
      count(data.raisedCents);
      count(data.targetCents);
      if (typeof data.currency !== 'string' || !/^[a-z]{3}$/i.test(data.currency)) {
        throw new Error('Invalid fund currency');
      }
      const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: data.currency.toUpperCase() });
      const raised = money.format(data.raisedCents / 100);
      return data.targetCents ? `${raised} of ${money.format(data.targetCents / 100)}` : `${raised} raised`;
    }),
  ]);
  const names = ['Members (approx.)', 'Open tickets', 'Public servers online', 'Launch fund'];
  const embed = new EmbedBuilder().setColor(BRAND).setTitle('Tree Host stats')
    .setDescription('Game servers shown here are publicly listed. The simulated demo is excluded.')
    .addFields(results.map((result, i) => ({
      name: names[i], value: result.status === 'fulfilled' ? result.value : 'Unavailable', inline: true,
    })))
    .setFooter({ text: results.some((result) => result.status === 'rejected')
      ? 'Some numbers are unavailable. Try /stats again shortly.' : 'Tree Host · counts checked on request' })
    .setTimestamp();
  return { embeds: [embed], allowedMentions: { parse: [] } };
}

module.exports = { statsMessage };
