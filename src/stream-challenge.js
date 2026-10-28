'use strict';
// A timed challenge on stream ("Beat Minecraft in 2 hours"): a title, a clock and a list of goals ticked off live from
// the control page. Pure functions over a plain object, so serve.js can keep it in state.json and tests can run it.

const MAX_GOALS = 12;
const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

const DEFAULT = {
  title: 'Beat Minecraft in 2 hours',
  minutes: 120,
  goals: ['Wooden tools', 'Iron armor', 'Diamonds', 'Nether portal', 'Blaze rods', 'Ender pearls', 'Find the stronghold', 'Kill the dragon'],
};

function create(input = DEFAULT) {
  const goals = (Array.isArray(input.goals) ? input.goals : []).map((g) => clean(typeof g === 'string' ? g : g && g.text, 40)).filter(Boolean).slice(0, MAX_GOALS);
  const minutes = Number(input.minutes);
  return {
    show: input.show !== false,
    title: clean(input.title, 50) || DEFAULT.title,
    minutes: Number.isFinite(minutes) && minutes >= 0 && minutes <= 600 ? Math.round(minutes) : DEFAULT.minutes,
    goals: goals.map((text) => ({ text, doneAt: 0 })),
    startedAt: 0, // when the clock started (ms); 0 = not started
    pausedAt: 0, // when it was paused; 0 = running (or not started)
    pausedMs: 0, // time spent paused before pausedAt
    finishedAt: 0, // elapsed ms when the last goal was ticked
  };
}

/** Milliseconds on the clock so far. */
function elapsed(c, now = Date.now()) {
  if (!c.startedAt) return 0;
  if (c.finishedAt) return c.finishedAt;
  return Math.max(0, (c.pausedAt || now) - c.startedAt - c.pausedMs);
}

/** A valid challenge from whatever was saved (state.json may be old or hand-edited). */
function restore(saved) {
  if (!saved || typeof saved !== 'object' || !Array.isArray(saved.goals)) return create();
  const c = create({ ...saved, goals: saved.goals.map((g) => (typeof g === 'string' ? g : g && g.text)) });
  saved.goals.forEach((g, i) => { if (c.goals[i] && g && Number(g.doneAt) > 0) c.goals[i].doneAt = Number(g.doneAt); });
  for (const k of ['startedAt', 'pausedAt', 'pausedMs', 'finishedAt']) c[k] = Math.max(0, Number(saved[k]) || 0);
  return c;
}

/** Applies one action from the control page and returns the new challenge (throws on a bad action). */
function apply(c, b, now = Date.now()) {
  const next = { ...c, goals: c.goals.map((g) => ({ ...g })) };
  switch (b && b.do) {
    case 'set': {
      const fresh = create({ title: b.title, minutes: b.minutes, goals: b.goals, show: c.show });
      if (!fresh.goals.length) throw new Error('Add at least one goal');
      return fresh;
    }
    case 'start':
      if (!next.startedAt) next.startedAt = now;
      else if (next.pausedAt) {
        next.pausedMs += now - next.pausedAt;
        next.pausedAt = 0;
      }
      return next;
    case 'pause':
      if (next.startedAt && !next.pausedAt && !next.finishedAt) next.pausedAt = now;
      return next;
    case 'reset':
      return { ...create({ title: c.title, minutes: c.minutes, goals: c.goals, show: c.show }) };
    case 'toggle': {
      const g = next.goals[Number(b.i)];
      if (!g) throw new Error('No such goal');
      if (!next.startedAt) next.startedAt = now; // ticking the first goal starts the clock
      g.doneAt = g.doneAt ? 0 : Math.max(1, elapsed(next, now));
      const all = next.goals.every((x) => x.doneAt);
      next.finishedAt = all ? Math.max(...next.goals.map((x) => x.doneAt)) : 0;
      if (!all && c.finishedAt && !next.pausedAt) {
        // Un-ticked after finishing: the clock carries on from where it stopped.
        next.pausedMs = now - next.startedAt - c.finishedAt;
      }
      return next;
    }
    case 'show':
      next.show = !!b.on;
      return next;
    default:
      throw new Error('Unknown action');
  }
}

/** What the overlay and the control page need, with the clock worked out on the server. */
function view(c, now = Date.now()) {
  const ms = elapsed(c, now);
  const limit = c.minutes * 60000;
  return {
    ...c,
    elapsed: ms,
    done: c.goals.filter((g) => g.doneAt).length,
    running: !!c.startedAt && !c.pausedAt && !c.finishedAt && (!limit || ms < limit),
    timeUp: !!limit && !c.finishedAt && ms >= limit,
    now,
  };
}

module.exports = { create, restore, apply, view, elapsed, DEFAULT, MAX_GOALS };
