'use strict';
// Query in-memory accounts before enriching rows. Plans and server counts are grouped once, never once per user.
const PAGE_SIZE = 25;
const accountStatus = (u) => !u.restriction ? 'active' : ['suspended', 'banned'].includes(u.restriction.type) ? u.restriction.type : 'restricted';
function queryPeople({ users, subscriptions = [], instances = [], customerRoles, creatorRoles }, params) {
  const get = key => String(params.get(key) || '');
  const q = get('q').trim().toLowerCase().slice(0, 200);
  const plans = new Map(), servers = new Map();
  for (const s of subscriptions) {
    if (!['active', 'past_due'].includes(s.status)) continue;
    if (!plans.has(s.userId)) plans.set(s.userId, []);
    plans.get(s.userId).push(s);
  }
  for (const inst of instances) {
    if (!inst.isCustomer) continue;
    servers.set(inst.cfg.owner, (servers.get(inst.cfg.owner) || 0) + 1);
  }
  const summary = { total: users.length, active: 0, suspended: 0, banned: 0, restricted: 0 };
  const groups = { all: users.length, customers: 0, staff: 0, youtubers: 0, unverified: 0 };
  for (const u of users) {
    summary[accountStatus(u)]++;
    groups[customerRoles.includes(u.role) ? 'customers' : 'staff']++;
    if (creatorRoles.includes(u.role)) groups.youtubers++;
    if (u.email && u.firebaseUid && u.emailVerified !== true) groups.unverified++;
  }
  const group = get('group'), role = get('role'), status = get('status');
  const selected = users.filter(u => {
    if (role && role !== 'all' && u.role !== role) return false;
    if (status && status !== 'all' && accountStatus(u) !== status) return false;
    if (group === 'customers' && !customerRoles.includes(u.role)) return false;
    if (group === 'staff' && customerRoles.includes(u.role)) return false;
    if (group === 'youtubers' && !creatorRoles.includes(u.role)) return false;
    if (group === 'unverified' && !(u.email && u.firebaseUid && u.emailVerified !== true)) return false;
    return !q || [u.username, u.email, u.id, u.creatorCode].some(v => String(v || '').toLowerCase().includes(q));
  });
  const sort = ['username', 'email', 'role', 'createdAt', 'lastLogin', 'servers'].includes(get('sort')) ? get('sort') : 'createdAt';
  const direction = get('direction') === 'asc' ? 1 : -1;
  const value = u => sort === 'servers' ? servers.get(u.id) || 0 : ['username', 'email', 'role'].includes(sort) ? String(u[sort] || '').toLowerCase() : Number(u[sort]) || 0;
  selected.sort((a, b) => {
    const av = value(a), bv = value(b);
    return (av < bv ? -1 : av > bv ? 1 : 0) * direction ||
      String(a.username).toLowerCase().localeCompare(String(b.username).toLowerCase()) || String(a.id).localeCompare(String(b.id));
  });
  const pages = Math.max(1, Math.ceil(selected.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(get('page'))) || 1));
  return { selected, users: selected.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page, pages,
    pageSize: PAGE_SIZE, total: selected.length, summary, groups, plans, servers };
}
function peopleCsv(result, roleLabel) {
  // A quoted CSV cell can still be a spreadsheet formula. Export account text as literal text.
  const cell = v => {
    let s = String(v ?? '');
    if (/^[\s]*[=+\-@]|^[\t\r\n]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const date = v => v && Number.isFinite(Number(v)) ? new Date(Number(v)).toISOString() : '';
  const rows = [['Username', 'Email', 'Email verified', 'Role', 'Status', 'Plans', 'Servers', 'Creator code', '2FA', 'Joined', 'Last seen']];
  for (const u of result.selected) rows.push([u.username, u.email, u.email ? (!u.firebaseUid || u.emailVerified === true ? 'yes' : 'no') : '',
    roleLabel(u.role), accountStatus(u), (result.plans.get(u.id) || []).map(s => s.planName).join('; '), result.servers.get(u.id) || 0,
    u.creatorCode, u.mfa && u.mfa.on ? 'yes' : 'no', date(u.createdAt), date(u.lastLogin)]);
  return rows.map(row => row.map(cell).join(',')).join('\r\n');
}
module.exports = { queryPeople, peopleCsv, accountStatus, PAGE_SIZE };
