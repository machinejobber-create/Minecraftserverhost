'use strict';

/**
 * Minecraft names, both editions, in one place.
 *
 * Java and Bedrock disagree about what a name even is, and the difference is not cosmetic:
 *
 *   Java      CodingJeff      letters, numbers and _ only, 3-16. Owned by a Mojang account.
 *   Bedrock   Coding Jeff     an Xbox gamertag. CAN CONTAIN SPACES, which is the whole problem.
 *
 * A gamertag with a space in it cannot be sent to a server as-is - `whitelist add Coding Jeff`
 * reads as two arguments and whitelists somebody called "Coding". Geyser/Floodgate already solved
 * this: a Bedrock player arrives on the Java side under a derived name, spaces turned into
 * underscores and a prefix on the front, and that derived name is what every server command has to
 * use. So we keep both - the gamertag to show people, the Floodgate name to send to servers.
 */

/** Java usernames: what Mojang allows, and nothing else. */
const JAVA_RE = /^[A-Za-z0-9_]{3,16}$/;

/**
 * Xbox gamertags: letters, numbers and single spaces, 3-16, never starting or ending with a space
 * and never two spaces together. Deliberately a little looser than Xbox itself, because the cost of
 * refusing a real gamertag is somebody who cannot use the site, and the cost of accepting a fake
 * one is a head that does not load.
 *
 * Written as two plain tests rather than one regex with lookbehind, so the identical rule can be
 * copied into the browser without worrying which Safari first supported it.
 */
const GAMERTAG_RE = /^[A-Za-z0-9 ]{3,16}$/;
const BAD_SPACES = /^ | $|  /;

/** Floodgate puts this on the front of every Bedrock player's Java-side name. Geyser's own default. */
const FLOODGATE_PREFIX = '.';

/** Java names are a strict subset of gamertags, so ask this first. */
const isJavaName = (n) => JAVA_RE.test(String(n || ''));
const isGamertag = (n) => GAMERTAG_RE.test(String(n || '')) && !BAD_SPACES.test(String(n || ''));

/** Either edition. Used wherever a name is accepted but the edition does not matter yet. */
const isMcName = (n) => isJavaName(n) || isGamertag(n);

/**
 * The name a Bedrock player actually appears under on a Java server: prefix, spaces as underscores,
 * cut to Minecraft's 16-character limit *including* the prefix - which is Floodgate's own rule, not
 * ours, so a long gamertag is shortened the same way here as it is in game.
 */
function floodgateName(gamertag, prefix = FLOODGATE_PREFIX) {
  return (prefix + String(gamertag || '').trim().replace(/ /g, '_')).slice(0, 16);
}

/**
 * The name to put in a server command for this account. Java names go through untouched; a Bedrock
 * gamertag becomes its Floodgate name. Returns '' for anything that is not a usable name, so a
 * caller can never accidentally build a command out of a half-valid string.
 */
function serverName(name, edition) {
  const n = String(name || '').trim();
  if (edition === 'bedrock') return isGamertag(n) ? floodgateName(n) : '';
  if (isJavaName(n)) return n;
  // No edition recorded (an account from before we asked): a space can only mean Bedrock.
  return isGamertag(n) ? floodgateName(n) : '';
}

/** 'java' | 'bedrock' | null, from the shape of the name alone. A space is the only firm signal. */
function editionOf(name) {
  const n = String(name || '').trim();
  if (isJavaName(n)) return 'java';
  return isGamertag(n) ? 'bedrock' : null;
}

module.exports = {
  JAVA_RE, GAMERTAG_RE, BAD_SPACES, FLOODGATE_PREFIX,
  isJavaName, isGamertag, isMcName, floodgateName, serverName, editionOf,
};
