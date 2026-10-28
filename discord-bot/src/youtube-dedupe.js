'use strict';

/** Extracts an 11-character YouTube video ID from a URL or message text. */
function videoIdFromText(value) {
  const text = String(value || '');
  const match = /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i.exec(text);
  return match ? match[1] : null;
}

/** IDs already announced in a collection of Discord messages. */
function announcedVideoIds(messages) {
  const ids = new Set();
  for (const message of messages || []) {
    const candidates = [message && message.content];
    for (const embed of (message && message.embeds) || []) {
      candidates.push(embed.url, embed.description, embed.title);
    }
    for (const componentRow of (message && message.components) || []) {
      for (const component of componentRow.components || []) candidates.push(component.url, component.label);
    }
    for (const value of candidates) {
      const id = videoIdFromText(value);
      if (id) ids.add(id);
    }
  }
  return ids;
}

module.exports = { videoIdFromText, announcedVideoIds };
